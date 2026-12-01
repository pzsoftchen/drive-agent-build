import { afterEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { runCli } from '../../src/cli.ts';
import { evaluateSuite } from '../../src/eval/eval-suite.ts';
import {
  RUN_EVENTS_LIMIT_BYTES,
  RUN_OUTPUT_LIMIT_BYTES,
  recordTaskRun,
} from '../../src/eval/run-record.ts';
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

async function commit(root: string, message: string): Promise<void> {
  await git(root, 'add', '-A');
  await git(root, 'commit', '-m', message);
}

function suite(options: {
  id?: string;
  base?: string;
  harness?: { command?: string; entrypoint?: string | null };
  setup?: Array<{ name: string; command: string }>;
  verify?: Array<{ name: string; command: string; depth: 'automated' | 'manual' | 'review' }>;
  protected?: string[];
} = {}): string {
  const harness = options.harness ?? {};
  const entrypoint = harness.entrypoint === null
    ? undefined
    : harness.entrypoint ?? 'evals/harness/fake.mjs';
  const verify = options.verify ?? [{
    name: 'focused tests',
    command: 'node verify.mjs',
    depth: 'automated',
  }];
  return JSON.stringify({
    version: 1,
    id: options.id ?? 'reference',
    harness: {
      command: harness.command ?? 'node evals/harness/fake.mjs',
      ...(entrypoint === undefined ? {} : { entrypoint }),
    },
    tasks: [{
      id: 'add-command',
      title: 'Add a command',
      prompt: 'evals/tasks/add-command.md',
      base: options.base ?? 'main',
      setup: options.setup ?? [],
      featureMap: [{
        feature: 'command parsing',
        userPath: 'dab run --record',
        paths: ['src/**'],
        verify: [verify[0]?.name ?? 'focused tests'],
        evidence: ['tests'],
      }],
      scope: {
        allowed: ['src/**'],
        protected: options.protected ?? ['test/**'],
      },
      verify,
      timeoutMs: 10_000,
    }],
  });
}

function defaultHarness(): string {
  return `
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
const events = process.env.DAB_EVENTS_FILE;
const at = '2026-11-30T00:00:00.000Z';
const common = { schemaVersion: 1, runId: process.env.DAB_RUN_ID, taskId: process.env.DAB_TASK_ID, at };
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_start', attemptId: 'a1', index: 0, model: 'fake', harness: 'fake' }) + '\\n');
appendFileSync(events, JSON.stringify({ ...common, event: 'budget', attemptId: 'a1', phase: 'generation', durationMs: 100, tokens: 10 }) + '\\n');
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_end', attemptId: 'a1', status: 'passed' }) + '\\n');
mkdirSync('src', { recursive: true });
writeFileSync('src/app.ts', 'export const app = 1;\\n');
`;
}

function defaultVerify(): string {
  return `
import { readFileSync } from 'node:fs';
const value = readFileSync('test/protected.txt', 'utf8').trim();
if (value !== 'base') {
  console.error('unexpected protected fixture');
  process.exit(1);
}
`;
}

async function fixture(options: {
  suite?: string;
  harness?: string;
  verify?: string;
} = {}): Promise<string> {
  const root = await tempDir();
  await git(root, 'init', '-b', 'main');
  await git(root, 'config', 'user.name', 'DAB Test');
  await git(root, 'config', 'user.email', 'dab-test@example.com');
  await git(root, 'config', 'commit.gpgsign', 'false');
  await write(root, '.gitignore', '.dab/\nnode_modules/\n');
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
  await write(root, 'test/protected.txt', 'base\n');
  await write(root, 'pnpm-lock.yaml', 'lockfileVersion: "9.0"\n');
  await write(root, 'evals/suites/reference.yaml', options.suite ?? suite());
  await write(root, 'evals/tasks/add-command.md', '# Add a command\n');
  await write(root, 'evals/harness/fake.mjs', options.harness ?? defaultHarness());
  await write(root, 'verify.mjs', options.verify ?? defaultVerify());
  await commit(root, 'base');
  return root;
}

async function runCliAt(root: string): Promise<number> {
  return runCli(['run', '--record', '--suite', 'reference', '--task', 'add-command'], {
    cwd: root,
    stdout: () => undefined,
    stderr: () => undefined,
    env: {},
  });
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
    expect(run.features[0]).toMatchObject({
      feature: 'command parsing',
      userPath: 'dab run --record',
      evidence: ['tests'],
      coverage: 'covered',
    });
    const runJson = JSON.parse(await readFile(join(run.runDir, 'run.json'), 'utf8')) as {
      version: number;
      status: string;
      features: Array<{ userPath: string }>;
      environment: Record<string, string>;
    };
    expect(runJson.version).toBe(2);
    expect(runJson.status).toBe('recorded');
    expect(runJson.features[0]?.userPath).toBe('dab run --record');
    expect(run.environment.verifyCheckpointTree).toMatch(/^[a-f0-9]{40,64}$/);
    expect(runJson.environment.verifyCheckpointTree).toBe(run.environment.verifyCheckpointTree);
    const evaluated = await evaluateSuite({ root, suiteId: 'reference' });
    expect(evaluated.report.tasks[0]?.features?.[0]?.userPath).toBe('dab run --record');
  });

  it('records harness hash, lockfile hash and tool versions', async () => {
    const root = await fixture();

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.environment['harnessCommandHash']).toMatch(/^[a-f0-9]{64}$/);
    expect(run.environment['lockfile:pnpm-lock.yaml']).toMatch(/^[a-f0-9]{64}$/);
    expect(run.environment['tool:git']).toBeTruthy();
    expect(run.environment['tool:node']).toBeTruthy();
  });

  it('reports covered, partial, missing, and unknown feature coverage', async () => {
    const root = await fixture({
      suite: suite({
        verify: [
          { name: 'focused tests', command: 'node verify.mjs', depth: 'automated' },
          { name: 'failing tests', command: 'node fail.mjs', depth: 'automated' },
          { name: 'manual review', command: 'node manual.mjs', depth: 'manual' },
        ],
      }),
    });
    const suitePath = join(root, 'evals/suites/reference.yaml');
    const suiteJson = JSON.parse(await readFile(suitePath, 'utf8')) as {
      tasks: Array<{ featureMap: unknown[] }>;
    };
    suiteJson.tasks[0]!.featureMap = [
      {
        feature: 'covered feature',
        userPath: 'dab run --record',
        paths: ['src/**'],
        verify: ['focused tests'],
        evidence: ['tests'],
      },
      {
        feature: 'partial feature',
        userPath: 'dab run --record',
        paths: ['src/**'],
        verify: ['failing tests'],
        evidence: ['tests'],
      },
      {
        feature: 'missing feature',
        userPath: 'dab docs',
        paths: ['docs/**'],
        verify: ['focused tests'],
        evidence: ['docs'],
      },
      {
        feature: 'unknown feature',
        userPath: 'manual review',
        paths: ['src/**'],
        verify: ['manual review'],
        evidence: ['review'],
      },
    ];
    await write(root, 'evals/suites/reference.yaml', JSON.stringify(suiteJson));
    await write(root, 'fail.mjs', 'process.exit(1);\n');
    await write(root, 'manual.mjs', 'process.exit(0);\n');
    await commit(root, 'feature coverage fixture');

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('failed');
    expect(run.featureCoverage).toEqual({
      'covered feature': 'covered',
      'partial feature': 'partial',
      'missing feature': 'missing',
      'unknown feature': 'unknown',
    });
    expect(run.features.map((feature) => feature.coverage)).toEqual([
      'covered',
      'partial',
      'missing',
      'unknown',
    ]);
  });

  it('marks an empty protected scope as unknown and incomplete', async () => {
    const root = await fixture({
      suite: suite({ protected: [] }),
    });

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('incomplete');
    expect(run.verificationStatus).toBe('unknown');
  });

  it('records committed and staged changes, not only the working-tree diff', async () => {
    const root = await fixture({
      harness: `
import { appendFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const events = process.env.DAB_EVENTS_FILE;
const at = '2026-11-30T00:00:00.000Z';
const common = { schemaVersion: 1, runId: process.env.DAB_RUN_ID, taskId: process.env.DAB_TASK_ID, at };
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_start', attemptId: 'a1', index: 0, model: 'fake', harness: 'fake' }) + '\\n');
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_end', attemptId: 'a1', status: 'passed' }) + '\\n');
writeFileSync('src/committed.ts', 'export const committed = 1;\\n');
writeFileSync('outside.ts', 'export const outside = 1;\\n');
execFileSync('git', ['add', 'src/committed.ts', 'outside.ts']);
execFileSync('git', ['commit', '-m', 'task commit']);
`,
    });

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('recorded');
    expect(run.featureCoverage['command parsing']).toBe('covered');
    expect(run.scopeViolations).toContainEqual(expect.objectContaining({ path: 'outside.ts' }));
    expect(await readFile(join(run.runDir, 'diff.patch'), 'utf8')).toContain('src/committed.ts');
    expect(await readFile(join(run.runDir, 'diff.patch'), 'utf8')).toContain('outside.ts');
  });

  it('does not treat allowed task changes as verification setup changes', async () => {
    const root = await fixture({
      harness: `
import { appendFileSync, writeFileSync } from 'node:fs';
const events = process.env.DAB_EVENTS_FILE;
const at = '2026-11-30T00:00:00.000Z';
const common = { schemaVersion: 1, runId: process.env.DAB_RUN_ID, taskId: process.env.DAB_TASK_ID, at };
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_start', attemptId: 'a1', index: 0, model: 'fake', harness: 'fake' }) + '\\n');
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_end', attemptId: 'a1', status: 'passed' }) + '\\n');
writeFileSync('src/base.ts', 'export const base = 2;\\n');
`,
    });

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('recorded');
    expect(run.featureCoverage['command parsing']).toBe('covered');
  });

  it('runs verify setup after applying allowed task changes', async () => {
    const root = await fixture({
      suite: suite({
        setup: [{ name: 'order setup', command: 'node setup-order.mjs' }],
        verify: [{ name: 'focused tests', command: 'node verify-order.mjs', depth: 'automated' }],
      }),
    });
    await write(root, 'setup-order.mjs', `
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
if (existsSync('src/app.ts')) {
  mkdirSync('node_modules', { recursive: true });
  writeFileSync('node_modules/setup-marker', 'ok');
}
`);
    await write(root, 'verify-order.mjs', `
import { existsSync } from 'node:fs';
if (!existsSync('node_modules/setup-marker')) process.exit(1);
`);
    await commit(root, 'setup order fixture');

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('recorded');
    expect(run.verificationStatus).toBe('passed');
  });

  it('detects verify setup changes that stage or commit files', async () => {
    const root = await fixture({
      suite: suite({
        setup: [{ name: 'verify setup commit', command: 'node setup-verify-commit.mjs' }],
      }),
    });
    await write(root, 'setup-verify-commit.mjs', `
import { existsSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
if (existsSync('src/app.ts')) {
  writeFileSync('setup-verify.txt', 'from verify setup');
  execFileSync('git', ['add', 'setup-verify.txt']);
  execFileSync('git', ['commit', '-m', 'verify setup commit']);
}
`);
    await commit(root, 'verify setup commit fixture');

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('incomplete');
    expect(run.setupChanges).toContain('setup-verify.txt');
    const runJson = JSON.parse(await readFile(join(run.runDir, 'run.json'), 'utf8')) as {
      setupChanges: string[];
      diagnostics: Array<{ code: string }>;
    };
    expect(runJson.setupChanges).toContain('setup-verify.txt');
    expect(runJson.diagnostics).toContainEqual(expect.objectContaining({
      code: 'eval.verify-setup-changed-files',
      message: expect.stringContaining('unignored untracked'),
    }));
    const setupLog = await readFile(
      join(run.runDir, 'verification', 'setup.log'),
      'utf8',
    );
    expect(setupLog).toContain('setup-verify-commit.mjs');
    const evaluated = await evaluateSuite({ root, suiteId: 'reference' });
    expect(evaluated.report.tasks[0]?.summary?.setupChanges).toContain('setup-verify.txt');
    expect(evaluated.report.tasks[0]?.diagnostics).toContainEqual(expect.objectContaining({
      code: 'eval.verify-setup-changed-files',
    }));
  });

  it('detects task setup changes that exist only in the index', async () => {
    const root = await fixture({
      suite: suite({
        setup: [{ name: 'index-only task setup', command: 'node setup-task-index.mjs' }],
      }),
    });
    await write(root, 'setup-task-index.mjs', `
import { unlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
writeFileSync('task-index-only.txt', 'from task setup');
execFileSync('git', ['add', 'task-index-only.txt']);
unlinkSync('task-index-only.txt');
`);
    await commit(root, 'task index-only setup fixture');

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('incomplete');
    expect(run.setupChanges).toContain('task-index-only.txt');
  });

  it('detects verify setup changes that exist only in the index', async () => {
    const root = await fixture({
      suite: suite({
        setup: [{ name: 'index-only verify setup', command: 'node setup-verify-index.mjs' }],
      }),
    });
    await write(root, 'setup-verify-index.mjs', `
import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
if (existsSync('src/app.ts')) {
  writeFileSync('verify-index-only.txt', 'from verify setup');
  execFileSync('git', ['add', 'verify-index-only.txt']);
  unlinkSync('verify-index-only.txt');
}
`);
    await commit(root, 'verify index-only setup fixture');

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('incomplete');
    expect(run.setupChanges).toContain('verify-index-only.txt');
  });

  it('treats untracked setup output as setup changes, not agent changes', async () => {
    const root = await fixture({
      suite: suite({
        setup: [{ name: 'untracked setup', command: 'node setup-untracked.mjs' }],
      }),
    });
    await write(root, 'setup-untracked.mjs', "import { writeFileSync } from 'node:fs';\nwriteFileSync('setup-output.txt', 'from setup');\n");
    await commit(root, 'untracked setup fixture');

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('incomplete');
    expect(run.setupChanges).toContain('setup-output.txt');
    expect(run.diagnostics).toContainEqual(expect.objectContaining({
      code: 'eval.setup-changed-files',
      message: expect.stringContaining('untracked'),
    }));
    const runJson = JSON.parse(await readFile(join(run.runDir, 'run.json'), 'utf8')) as {
      setupChanges: string[];
    };
    expect(runJson.setupChanges).toContain('setup-output.txt');
    const evaluated = await evaluateSuite({ root, suiteId: 'reference' });
    expect(evaluated.report.tasks[0]?.setupChanges).toContain('setup-output.txt');
    expect(evaluated.report.tasks[0]?.incompleteReasons).toContain(
      'setup changed tracked or unignored untracked files',
    );
  });

  it('bounds captured harness logs', async () => {
    const root = await fixture({
      harness: `${defaultHarness()}
process.stdout.write('x'.repeat(${RUN_OUTPUT_LIMIT_BYTES + 1000}));
`,
    });

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    const stdout = await readFile(join(run.runDir, 'stdout.log'), 'utf8');
    expect(stdout).toContain('output truncated');
    expect(Buffer.byteLength(stdout)).toBeLessThan(RUN_OUTPUT_LIMIT_BYTES + 200);
  });

  it('reports an oversized event stream as validation failure', async () => {
    const root = await fixture({
      harness: `
import { appendFileSync } from 'node:fs';
appendFileSync(process.env.DAB_EVENTS_FILE, 'x'.repeat(${RUN_EVENTS_LIMIT_BYTES + 1}));
`,
    });

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('incomplete');
    expect(run.validationFailed).toBe(true);
    expect(run.diagnostics).toContainEqual(expect.objectContaining({
      code: 'eval.events-too-large',
    }));
  });

  it('reports unreadable events as validation failure', async () => {
    const root = await fixture({
      harness: `
import { mkdirSync, rmSync } from 'node:fs';
const events = process.env.DAB_EVENTS_FILE;
rmSync(events, { force: true });
mkdirSync(events);
`,
    });

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('incomplete');
    expect(run.validationFailed).toBe(true);
    expect(run.diagnostics).toContainEqual(expect.objectContaining({
      code: 'eval.events-unreadable',
    }));
  });

  it('records untracked changes and scope violations', async () => {
    const root = await fixture({
      harness: `
import { appendFileSync, writeFileSync } from 'node:fs';
const events = process.env.DAB_EVENTS_FILE;
const at = '2026-11-30T00:00:00.000Z';
const common = { schemaVersion: 1, runId: process.env.DAB_RUN_ID, taskId: process.env.DAB_TASK_ID, at };
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_start', attemptId: 'a1', index: 0, model: 'fake', harness: 'fake' }) + '\\n');
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_end', attemptId: 'a1', status: 'passed' }) + '\\n');
writeFileSync('src/new.ts', 'export const value = 1;\\n');
writeFileSync('outside.ts', 'export const outside = 1;\\n');
`,
    });

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('recorded');
    const patch = await readFile(join(run.runDir, 'diff.patch'), 'utf8');
    expect(patch).toContain('src/new.ts');
    expect(patch).toContain('new file mode');
    expect(patch).toContain('@@');
    expect(run.scopeViolations).toContainEqual(expect.objectContaining({
      path: 'outside.ts',
      source: 'dab',
    }));
  });

  it('surfaces harness-reported scope violations in the run and eval report', async () => {
    const root = await fixture({
      harness: `${defaultHarness()}
appendFileSync(process.env.DAB_EVENTS_FILE, JSON.stringify({
  ...common,
  event: 'scope_violation',
  path: 'src/app.ts',
  reason: 'reported by harness',
}) + '\\n');
`,
    });

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('recorded');
    expect(run.scopeViolations).toContainEqual(expect.objectContaining({
      path: 'src/app.ts',
      source: 'harness',
      reason: 'reported by harness',
    }));
    expect(run.summary.scopeViolations).toBe(1);
    const runJson = JSON.parse(await readFile(join(run.runDir, 'run.json'), 'utf8')) as {
      scopeViolations: Array<{ path: string; source: string }>;
    };
    expect(runJson.scopeViolations).toContainEqual(expect.objectContaining({
      path: 'src/app.ts',
      source: 'harness',
    }));
    const evaluated = await evaluateSuite({ root, suiteId: 'reference' });
    expect(evaluated.report.tasks[0]?.status).toBe('incomplete');
    expect(evaluated.report.tasks[0]?.scopeViolations).toContainEqual(expect.objectContaining({
      path: 'src/app.ts',
      source: 'harness',
    }));
    expect(evaluated.report.tasks[0]?.incompleteReasons).toContain('scope violations remain');
  });

  it('marks a protected test change as untrusted and incomplete', async () => {
    const root = await fixture({
      harness: `
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
const events = process.env.DAB_EVENTS_FILE;
const at = '2026-11-30T00:00:00.000Z';
const common = { schemaVersion: 1, runId: process.env.DAB_RUN_ID, taskId: process.env.DAB_TASK_ID, at };
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_start', attemptId: 'a1', index: 0, model: 'fake', harness: 'fake' }) + '\\n');
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_end', attemptId: 'a1', status: 'passed' }) + '\\n');
mkdirSync('test', { recursive: true });
writeFileSync('test/app.test.ts', 'weakened\\n');
`,
    });

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('incomplete');
    expect(run.verificationStatus).toBe('untrusted');
    expect(run.protectedChanges).toEqual(['test/app.test.ts']);
  });

  it('detects a protected file renamed outside its protected path', async () => {
    const root = await fixture({
      suite: suite({ protected: ['test/**', 'verify.mjs'] }),
      harness: `
import { appendFileSync, renameSync } from 'node:fs';
const events = process.env.DAB_EVENTS_FILE;
const at = '2026-11-30T00:00:00.000Z';
const common = { schemaVersion: 1, runId: process.env.DAB_RUN_ID, taskId: process.env.DAB_TASK_ID, at };
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_start', attemptId: 'a1', index: 0, model: 'fake', harness: 'fake' }) + '\\n');
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_end', attemptId: 'a1', status: 'passed' }) + '\\n');
renameSync('verify.mjs', 'renamed-verify.mjs');
`,
    });

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('incomplete');
    expect(run.verificationStatus).toBe('untrusted');
    expect(run.protectedChanges).toContain('verify.mjs');
  });

  it('runs verify in a clean worktree with protected files from base', async () => {
    const root = await fixture({
      harness: `
import { appendFileSync, writeFileSync } from 'node:fs';
const events = process.env.DAB_EVENTS_FILE;
const at = '2026-11-30T00:00:00.000Z';
const common = { schemaVersion: 1, runId: process.env.DAB_RUN_ID, taskId: process.env.DAB_TASK_ID, at };
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_start', attemptId: 'a1', index: 0, model: 'fake', harness: 'fake' }) + '\\n');
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_end', attemptId: 'a1', status: 'passed' }) + '\\n');
writeFileSync('test/protected.txt', 'agent\\n');
writeFileSync('src/app.ts', 'export const app = 1;\\n');
`,
    });

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('incomplete');
    expect(run.verificationStatus).toBe('untrusted');
    const logs = (await readdir(join(run.runDir, 'verification')))
      .filter((name) => name !== 'setup.log');
    expect(logs).toHaveLength(1);
    const log = await readFile(join(run.runDir, 'verification', logs[0]!), 'utf8');
    expect(log).not.toContain('unexpected protected fixture');
  });

  it('uses the suite and prompt from the task base, not the current working tree', async () => {
    const root = await fixture();
    await write(root, 'evals/tasks/add-command.md', '# Current prompt\n');
    await write(root, 'evals/suites/reference.yaml', suite({
      verify: [{ name: 'focused tests', command: 'node current-fail.mjs', depth: 'automated' }],
    }));
    await write(root, 'current-fail.mjs', 'process.exit(1);\n');

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('recorded');
    expect(await readFile(join(run.runDir, 'task.md'), 'utf8')).toBe('# Add a command\n');
    const log = await readFile(
      join(run.runDir, 'verification', (await readdir(join(run.runDir, 'verification')))[0]!),
      'utf8',
    );
    expect(log).not.toContain('current-fail');
  });

  it('writes run.json before setup, so setup failures are evaluable', async () => {
    const root = await fixture();
    await write(root, 'setup-fail.mjs', 'process.exit(1);\n');
    await write(root, 'evals/suites/reference.yaml', suite({
      setup: [{ name: 'failing setup', command: 'node setup-fail.mjs' }],
    }));
    await commit(root, 'setup failure case');

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('incomplete');
    const runJson = JSON.parse(await readFile(join(run.runDir, 'run.json'), 'utf8')) as {
      status: string;
      summary: { featureCoverage: Record<string, string> };
      featureCoverage: Record<string, string>;
      features: Array<{ coverage: string }>;
    };
    expect(runJson.status).toBe('incomplete');
    expect(run.featureCoverage).toEqual(runJson.featureCoverage);
    expect(runJson.summary.featureCoverage).toEqual(runJson.featureCoverage);
    expect(runJson.features).toEqual([{ ...run.features[0], coverage: 'unknown' }]);
    const evaluated = await evaluateSuite({ root, suiteId: 'reference' });
    expect(evaluated.report.tasks[0]?.status).toBe('incomplete');
    expect(evaluated.report.tasks[0]?.latestRunId).toBe(run.runId);
  });

  it('records staged setup changes as incomplete with run.json', async () => {
    const root = await fixture();
    await write(root, 'setup-stage.mjs', `
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
writeFileSync('src/setup.ts', 'export const setup = 1;\\n');
execFileSync('git', ['add', 'src/setup.ts']);
`);
    await write(root, 'evals/suites/reference.yaml', suite({
      setup: [{ name: 'staged setup', command: 'node setup-stage.mjs' }],
    }));
    await commit(root, 'staged setup case');

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('incomplete');
    expect(run.setupChanges).toContain('src/setup.ts');
    const runJson = JSON.parse(await readFile(join(run.runDir, 'run.json'), 'utf8')) as {
      status: string;
    };
    expect(runJson.status).toBe('incomplete');
  });

  it('records harness evidence in the evidence inventory and eval report', async () => {
    const root = await fixture({
      harness: `
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
const events = process.env.DAB_EVENTS_FILE;
const at = '2026-11-30T00:00:00.000Z';
const common = { schemaVersion: 1, runId: process.env.DAB_RUN_ID, taskId: process.env.DAB_TASK_ID, at };
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_start', attemptId: 'a1', index: 0, model: 'fake', harness: 'fake' }) + '\\n');
appendFileSync(events, JSON.stringify({ ...common, event: 'evidence', kind: 'diff', path: 'src/app.ts', sha256: '${'a'.repeat(64)}', source: 'harness', trust: 'self-reported' }) + '\\n');
appendFileSync(events, JSON.stringify({ ...common, event: 'attempt_end', attemptId: 'a1', status: 'passed' }) + '\\n');
mkdirSync('src', { recursive: true });
writeFileSync('src/app.ts', 'export const app = 1;\\n');
`,
    });

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.summary.evidence).toContainEqual(expect.objectContaining({
      path: 'src/app.ts',
      source: 'harness',
      trust: 'self-reported',
    }));
    const evidenceJson = JSON.parse(
      await readFile(join(run.runDir, 'evidence.json'), 'utf8'),
    ) as Array<{ path: string; source: string }>;
    expect(evidenceJson).toContainEqual(expect.objectContaining({
      path: 'src/app.ts',
      source: 'harness',
    }));
    const evaluated = await evaluateSuite({ root, suiteId: 'reference' });
    expect(evaluated.report.tasks[0]?.evidence).toContainEqual(expect.objectContaining({
      path: 'src/app.ts',
      source: 'harness',
    }));
  });

  it('returns validation failure and exit 3 for invalid events', async () => {
    const root = await fixture({
      harness: `
import { appendFileSync } from 'node:fs';
const events = process.env.DAB_EVENTS_FILE;
const at = '2026-11-30T00:00:00.000Z';
const common = { schemaVersion: 1, runId: process.env.DAB_RUN_ID, taskId: process.env.DAB_TASK_ID, at };
appendFileSync(events, JSON.stringify({ ...common, event: 'unknown', attemptId: 'a1' }) + '\\n');
`,
    });

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('incomplete');
    expect(run.validationFailed).toBe(true);
    const runJson = JSON.parse(await readFile(join(run.runDir, 'run.json'), 'utf8')) as {
      status: string;
    };
    expect(runJson.status).toBe('incomplete');
    expect(await runCliAt(root)).toBe(3);
  });

  it('treats missing events as validation failure and exit 3', async () => {
    const root = await fixture({ harness: 'process.exit(0);\n' });

    const run = await recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    });

    expect(run.status).toBe('incomplete');
    expect(run.validationFailed).toBe(true);
    expect(await runCliAt(root)).toBe(3);
  });

  it('rejects a suite missing from base', async () => {
    const root = await fixture();
    await write(root, 'evals/suites/base-only.yaml', suite({ id: 'base-only' }));

    await expect(recordTaskRun({
      cwd: root,
      suiteId: 'base-only',
      taskId: 'add-command',
    })).rejects.toMatchObject({ code: 'run.task-not-at-base' });
  });

  it('rejects an unignored run directory', async () => {
    const root = await fixture();
    await write(root, '.gitignore', 'node_modules/\n');
    await commit(root, 'unignore run directory');

    await expect(recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    })).rejects.toMatchObject({ code: 'run.dab-not-ignored' });
  });

  it('rejects a missing base ref', async () => {
    const root = await fixture();
    await write(root, 'evals/suites/reference.yaml', suite({ base: 'missing-base' }));
    await commit(root, 'missing base');

    await expect(recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    })).rejects.toMatchObject({ code: 'eval.base-missing' });
  });

  it('rejects a harness entrypoint missing from base', async () => {
    const root = await fixture();
    await write(root, 'evals/suites/reference.yaml', suite({
      harness: {
        command: 'node evals/harness/fake.mjs',
        entrypoint: 'evals/harness/missing.mjs',
      },
    }));
    await commit(root, 'missing entrypoint');

    await expect(recordTaskRun({
      cwd: root,
      suiteId: 'reference',
      taskId: 'add-command',
    })).rejects.toMatchObject({ code: 'run.task-not-at-base' });
  });
});
