import { afterEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { recordTaskRun } from '../../src/eval/run-record.ts';
import { makeTempDir } from '../helpers/tmp.ts';

const exec = promisify(execFile);
const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await makeTempDir('dab-eval-run-');
  dirs.push(dir);
  return dir;
}

async function git(root: string, ...args: string[]): Promise<void> {
  await exec('git', args, { cwd: root });
}

async function write(root: string, relative: string, content: string): Promise<void> {
  const path = join(root, relative);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

function suite(): string {
  return JSON.stringify({
    version: 1,
    id: 'reference',
    harness: { command: 'node evals/harness/fake.mjs' },
    tasks: [{
      id: 'add-command',
      title: 'Add a command',
      prompt: 'evals/tasks/add-command.md',
      base: 'main',
      setup: [],
      featureMap: [{
        feature: 'command parsing',
        userPath: 'dab run --record',
        paths: ['src/**'],
        verify: ['focused tests'],
        evidence: ['tests'],
      }],
      scope: { allowed: ['src/**'], protected: ['test/**'] },
      verify: [{
        name: 'focused tests',
        command: 'node verify.mjs',
        depth: 'automated',
      }],
      timeoutMs: 10_000,
    }],
  });
}

async function fixture(): Promise<string> {
  const root = await tempDir();
  await git(root, 'init', '-b', 'main');
  await git(root, 'config', 'user.name', 'DAB Test');
  await git(root, 'config', 'user.email', 'dab-test@example.com');
  await git(root, 'config', 'commit.gpgsign', 'false');
  await write(root, '.gitignore', '.dab/\n');
  await write(root, 'dab.yaml', `version: 2
scope: project
project:
  id: eval-test
  name: Eval Test
profile: generic
docs:
  language: en
targets:
  - provider: claude-code
`);
  await write(root, 'src/base.ts', 'export const base = 1;\n');
  await write(root, 'evals/suites/reference.yaml', suite());
  await write(root, 'evals/tasks/add-command.md', '# Add a command\n');
  await write(root, 'evals/harness/fake.mjs', `
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
const events = process.env.DAB_EVENTS_FILE;
const at = '2026-11-30T00:00:00.000Z';
const common = { schemaVersion: 1, runId: process.env.DAB_RUN_ID, taskId: process.env.DAB_TASK_ID, at };
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_start', attemptId: 'a1', index: 0, model: 'fake', harness: 'fake' }) + '\\n');
appendFileSync(events, JSON.stringify({ ...common, event: 'budget', attemptId: 'a1', phase: 'generation', durationMs: 100, tokens: 10 }) + '\\n');
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_end', attemptId: 'a1', status: 'passed' }) + '\\n');
writeFileSync('src/app.ts', 'export const app = 1;\\n');
`);
  await write(root, 'verify.mjs', 'process.exit(0);\n');
  await git(root, 'add', '-A');
  await git(root, 'commit', '-m', 'base');
  return root;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('recordTaskRun', () => {
  it('records an isolated task run and leaves the project worktree unchanged', async () => {
    const root = await fixture();
    const before = await readFile(join(root, 'src/base.ts'), 'utf8');

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('recorded');
    expect(await readFile(join(root, 'src/base.ts'), 'utf8')).toBe(before);
    expect(await readFile(join(root, 'src/app.ts'), 'utf8').catch(() => null)).toBeNull();
    expect(run.summary.attempts).toBe(1);
    expect(run.summary.verificationStatus).toBe('passed');
    expect(run.featureCoverage['command parsing']).toBe('covered');
    const runJson = JSON.parse(await readFile(join(run.runDir, 'run.json'), 'utf8')) as {
      status: string;
    };
    expect(runJson.status).toBe('recorded');
  });

  it('records untracked changes and scope violations', async () => {
    const root = await fixture();
    await write(root, 'evals/harness/fake.mjs', `
import { appendFileSync, writeFileSync } from 'node:fs';
const events = process.env.DAB_EVENTS_FILE;
const at = '2026-11-30T00:00:00.000Z';
const common = { schemaVersion: 1, runId: process.env.DAB_RUN_ID, taskId: process.env.DAB_TASK_ID, at };
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_start', attemptId: 'a1', index: 0, model: 'fake', harness: 'fake' }) + '\\n');
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_end', attemptId: 'a1', status: 'passed' }) + '\\n');
writeFileSync('src/new.ts', 'export const value = 1;\\n');
writeFileSync('outside.ts', 'export const outside = 1;\\n');
`);
    await git(root, 'add', '-A');
    await git(root, 'commit', '-m', 'harness update');

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('recorded');
    expect(await readFile(join(run.runDir, 'diff.patch'), 'utf8')).toContain('src/new.ts');
    expect(run.scopeViolations).toContainEqual(expect.objectContaining({
      path: 'outside.ts',
      source: 'dab',
    }));
  });

  it('marks a protected test change as untrusted and incomplete', async () => {
    const root = await fixture();
    await write(root, 'evals/harness/fake.mjs', `
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
const events = process.env.DAB_EVENTS_FILE;
const at = '2026-11-30T00:00:00.000Z';
const common = { schemaVersion: 1, runId: process.env.DAB_RUN_ID, taskId: process.env.DAB_TASK_ID, at };
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_start', attemptId: 'a1', index: 0, model: 'fake', harness: 'fake' }) + '\\n');
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_end', attemptId: 'a1', status: 'passed' }) + '\\n');
mkdirSync('test', { recursive: true });
writeFileSync('test/app.test.ts', 'weakened\\n');
`);
    await git(root, 'add', '-A');
    await git(root, 'commit', '-m', 'harness update');

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('incomplete');
    expect(run.verificationStatus).toBe('untrusted');
    expect(run.protectedChanges).toEqual(['test/app.test.ts']);
  });

  it('rejects a missing base, missing suite and unignored run directory', async () => {
    const root = await fixture();
    await write(root, '.gitignore', 'node_modules/\n');
    await git(root, 'add', '-A');
    await git(root, 'commit', '-m', 'unignore');

    await expect(recordTaskRun({
      cwd: root,
      suiteId: 'missing',
      taskId: 'add-command',
    })).rejects.toMatchObject({ code: 'eval.suite-missing' });
  });
});
