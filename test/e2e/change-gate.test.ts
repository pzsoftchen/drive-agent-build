import { execFile, spawn } from 'node:child_process';
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeProject } from '../../src/commands/init.ts';
import { normalizeProject } from '../../src/commands/normalize.ts';
import type { CommandRunner } from '../../src/core/command.ts';
import { DAB_VERSION } from '../../src/core/version.ts';
import { makeTempDir } from '../helpers/tmp.ts';

const exec = promisify(execFile);

const goodRunner: CommandRunner = async () => ({
  stdout: '2.1.325 (Claude Code)\n',
  stderr: '',
  exitCode: 0,
});

const TEST_COMMAND = 'node -e "process.exit(0)"';

function changeConfig(
  mode: 'advisory' | 'required',
  checks: string[] = ['tests'],
): string {
  return `version: 1
gates:
  source:
    mode: required
  code:
    commands:
      test:
        command: ${TEST_COMMAND}
        mode: required
  docs:
    mode: check
  change:
    mode: ${mode}
    checks: [${checks.join(', ')}]
    base: main
`;
}

const NO_CHANGE_CONFIG = `version: 1
gates:
  source:
    mode: required
  code:
    commands:
      test:
        command: ${TEST_COMMAND}
        mode: required
  docs:
    mode: check
`;

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

let root: string;
let fakeDab: string;

beforeEach(async () => {
  root = await makeTempDir('dab-change-e2e-');
  fakeDab = join(root, 'fake-dab.sh');
  await writeFile(fakeDab, `#!/bin/sh\nif [ "$1" = "--version" ]; then\n  echo "${DAB_VERSION}"\n  exit 0\nfi\nexit 0\n`);
  await chmod(fakeDab, 0o755);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function write(relative: string, content: string): Promise<void> {
  const absolute = join(root, relative);
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, content);
}

async function git(...args: string[]): Promise<void> {
  await exec('git', args, { cwd: root });
}

async function initProject(): Promise<void> {
  const result = await initializeProject({ cwd: root, runner: goodRunner });
  expect(result.ok).toBe(true);
}

async function normalize(): Promise<void> {
  const result = await normalizeProject({ cwd: root, runner: goodRunner });
  expect(result.ok).toBe(true);
}

async function commitAll(message: string): Promise<void> {
  await git('add', '-A');
  await git('commit', '-m', message);
}

function runRunner(env: Record<string, string> = {}): Promise<RunResult> {
  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    DAB_BIN: fakeDab,
    ...env,
  };
  if (env.DAB_CHANGE_BASE === undefined) {
    delete childEnv.DAB_CHANGE_BASE;
  }
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [join(root, 'scripts/dab-check.mjs')],
      { cwd: root, env: childEnv },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }));
  });
}

// The end-to-end cases run init, normalize and a spawned runner in a real git
// repository, so they need more than the global unit-test budget when loaded.
describe('change gate end to end', { timeout: 60_000 }, () => {
  it('covers advisory, pass, required, missing base and old snapshot states', async () => {
    await initProject();
    await write('.agents/gates.yaml', changeConfig('advisory'));
    await normalize();

    await git('init', '-b', 'main');
    await git('config', 'user.name', 'DAB Test');
    await git('config', 'user.email', 'dab-test@example.com');
    await git('config', 'commit.gpgsign', 'false');
    await commitAll('base');
    await git('checkout', '-b', 'feature');

    await write('src/app.ts', 'export const value = 1;\n');
    await commitAll('code only');

    const advisory = await runRunner();
    expect(advisory.code).toBe(0);
    expect(advisory.stdout).toContain('GATE change WARN');
    expect(advisory.stdout).toContain('missing tests changes for code changes');

    await write('.agents/gates.yaml', changeConfig('required'));
    await normalize();
    const required = await runRunner();
    expect(required.code).toBe(1);
    expect(required.stdout).toContain('GATE change FAIL');

    await write('.agents/gates.yaml', changeConfig('advisory'));
    await normalize();
    await write('test/app.test.ts', 'test("value", () => {});\n');
    await commitAll('add test');

    const passing = await runRunner();
    expect(passing.code).toBe(0);
    expect(passing.stdout).toContain('GATE change PASS');

    const missingBase = await runRunner({
      DAB_CHANGE_BASE: 'origin/does-not-exist',
    });
    expect(missingBase.code).toBe(2);
    expect(missingBase.stdout).toContain('GATE change CONFIG');

    // An old snapshot without a change section stays valid and reports SKIP.
    await write('.agents/gates.yaml', NO_CHANGE_CONFIG);
    await normalize();
    const oldSnapshot = await runRunner();
    expect(oldSnapshot.code).toBe(0);
    expect(oldSnapshot.stdout).toContain('GATE change SKIP');
    expect(oldSnapshot.stdout).toContain('change gate is not configured');
  });

  it('classifies nested code, tests and docs at any depth', async () => {
    await initProject();
    await write('.agents/gates.yaml', changeConfig('advisory', ['tests', 'docs']));
    await normalize();

    await git('init', '-b', 'main');
    await git('config', 'user.name', 'DAB Test');
    await git('config', 'user.email', 'dab-test@example.com');
    await git('config', 'commit.gpgsign', 'false');
    await commitAll('base');
    await git('checkout', '-b', 'feature');

    await write('packages/foo/src/index.ts', 'export const value = 1;\n');
    await write('packages/foo/test/setup.ts', 'setup();\n');
    await write('packages/foo/docs/guide.md', '# Guide\n');
    await write('packages/foo/dist/out.js', 'compiled\n');
    await commitAll('nested code with tests and docs');

    const result = await runRunner();
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE change PASS');
    expect(result.stdout).toContain('code changes include configured tests, docs changes');
  });

  it('treats nested generated-only changes as no code change', async () => {
    await initProject();
    await write('.agents/gates.yaml', changeConfig('advisory'));
    await normalize();

    await git('init', '-b', 'main');
    await git('config', 'user.name', 'DAB Test');
    await git('config', 'user.email', 'dab-test@example.com');
    await git('config', 'commit.gpgsign', 'false');
    await commitAll('base');
    await git('checkout', '-b', 'feature');

    await write('packages/foo/dist/out.js', 'compiled\n');
    await write('packages/foo/build/out.js', 'compiled\n');
    await write('apps/api/node_modules/pkg/index.js', 'dependency\n');
    await commitAll('nested generated only');

    const result = await runRunner();
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE change PASS');
    expect(result.stdout).toContain('no code changes');
  });
});
