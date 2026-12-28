import { spawn, execFile } from 'node:child_process';
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import {
  applyGateArtifacts,
  GATE_RUNNER_PATH,
  GATE_SNAPSHOT_PATH,
  planGateArtifacts,
} from '../../src/init/gate-artifacts.ts';
import type { ScanResult } from '../../src/init/scanner.ts';
import type {
  AuthoredGateChangeConfig,
  GateCommandConfig,
  GateCommandName,
  GateConfig,
} from '../../src/model/gates.ts';
import {
  CHANGE_GATE_FIXTURE_CASES,
  expectedChangeStatus,
} from '../helpers/change-gate-cases.ts';
import { makeTempDir, removeTempDir } from '../helpers/tmp.ts';

const exec = promisify(execFile);

const VERSION = '0.1.2';

let root: string;
let dabLog: string;

beforeEach(async () => {
  root = await makeTempDir('dab-gate-runner-');
  dabLog = join(root, 'dab.log');
  // Runner fixtures create these files while git is active; keep them out of
  // change collection without masking the untracked paths each test intends.
  await write('.gitignore', 'dab.log\nfake-dab.sh\n');
});

afterEach(async () => {
  await removeTempDir(root);
});

function emptyScan(): ScanResult {
  return {
    projectName: 'demo',
    projectId: 'demo',
    language: 'generic',
    packageManager: 'none',
    commands: {},
    stacks: [],
    sourceDirs: [],
    hasAgentsMd: false,
    hasClaudeSettings: false,
    existingAgents: [],
    diagnostics: [],
  };
}

function xcodeScan(): ScanResult {
  return {
    ...emptyScan(),
    language: 'swift',
    stacks: [{
      id: 'ios-xcode',
      language: 'swift',
      platform: 'ios',
      commands: {},
      evidence: ['App.xcodeproj'],
      diagnostics: [],
    }],
  };
}

function logCommand(name: string, exitCode = 0): string {
  const suffix = exitCode === 0 ? '' : `; exit ${exitCode}`;
  return `echo ${name} >> "$DAB_LOG"${suffix}`;
}

function config(
  commands: Partial<Record<GateCommandName, GateCommandConfig>>,
  docs: GateConfig['gates']['docs'] = { mode: 'check' },
  change?: AuthoredGateChangeConfig,
): GateConfig {
  const gates: GateConfig['gates'] = {
    source: { mode: 'required' },
    code: { commands },
    docs,
  };
  if (change !== undefined) {
    gates.change = change;
  }
  return { version: 1, gates };
}

async function write(relative: string, content: string, mode?: number): Promise<void> {
  const absolute = join(root, relative);
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, content, mode === undefined ? undefined : { mode });
  if (mode !== undefined) {
    await chmod(absolute, mode);
  }
}

async function install(gateConfig: GateConfig): Promise<void> {
  await write('.agents/gates.yaml', stringify(gateConfig, { lineWidth: 0 }));
  const planned = await planGateArtifacts({ root, scan: emptyScan(), version: VERSION });
  await applyGateArtifacts(root, planned, { dryRun: false });
}

async function installFromScan(scan: ScanResult): Promise<void> {
  const planned = await planGateArtifacts({ root, scan, version: VERSION });
  await applyGateArtifacts(root, planned, { dryRun: false });
}

async function fakeDab(exitCode = 0, version = VERSION): Promise<string> {
  const path = join(root, 'fake-dab.sh');
  await writeFile(
    path,
    `#!/bin/sh\nif [ "$1" = "--version" ]; then\n  echo "${version}"\n  exit 0\nfi\necho "source $@" >> "$DAB_LOG"\nexit ${exitCode}\n`,
  );
  await chmod(path, 0o755);
  return path;
}

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

function runRunner(
  args: string[] = [],
  env: Record<string, string> = {},
  preload?: string,
): Promise<RunResult> {
  return new Promise((resolve) => {
    const childEnv: NodeJS.ProcessEnv = { ...process.env, DAB_LOG: dabLog };
    // Keep ambient DAB_CHANGE_BASE out of every runner test; scenarios opt in.
    delete childEnv.DAB_CHANGE_BASE;
    Object.assign(childEnv, env);
    const child = spawn(
      process.execPath,
      [
        ...(preload === undefined ? [] : ['--require', preload]),
        join(root, GATE_RUNNER_PATH),
        ...args,
      ],
      {
        cwd: root,
        env: childEnv,
      },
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

async function logLines(): Promise<string[]> {
  try {
    return (await readFile(dabLog, 'utf8')).trim().split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

async function patchSnapshot(
  mutate: (snapshot: Record<string, unknown>) => void,
): Promise<void> {
  const snapshot = JSON.parse(await readFile(join(root, GATE_SNAPSHOT_PATH), 'utf8')) as
    Record<string, unknown>;
  mutate(snapshot);
  await write(GATE_SNAPSHOT_PATH, `${JSON.stringify(snapshot, null, 2)}\n`);
}

async function git(...args: string[]): Promise<void> {
  await exec('git', args, { cwd: root });
}

/**
 * Commit the current tree as `main`, then switch to a feature branch. Generated
 * gate artifacts are committed as part of the base so the runner can read the
 * snapshot while change collection only sees the fixture paths.
 */
async function initGitRepo(): Promise<void> {
  await git('init', '-b', 'main');
  await git('config', 'user.name', 'DAB Test');
  await git('config', 'user.email', 'dab-test@example.com');
  await git('config', 'commit.gpgsign', 'false');
  // Force quoting so the runner must use NUL parsing regardless of this setting.
  await git('config', 'core.quotePath', 'true');
  await git('add', '-A');
  await git('commit', '-m', 'base');
  await git('checkout', '-b', 'feature');
}

async function commitChanges(paths: string[]): Promise<void> {
  for (const path of paths) {
    await write(path, `changed ${path}\n`);
  }
  await git('add', '-A');
  await git('commit', '-m', 'feature');
}

async function installChange(
  change: AuthoredGateChangeConfig,
  commands: Partial<Record<GateCommandName, GateCommandConfig>> = {
    test: { command: logCommand('test'), mode: 'required' },
  },
  docs: GateConfig['gates']['docs'] = { mode: 'check' },
): Promise<void> {
  await install(config(commands, docs, change));
}

async function codeOnlyScenario(
  change: AuthoredGateChangeConfig,
): Promise<void> {
  await installChange(change);
  await initGitRepo();
  await commitChanges(['src/app.ts']);
}

function jsonChange(stdout: string): Record<string, unknown> {
  const payload = JSON.parse(stdout) as {
    gates: Array<Record<string, unknown>>;
  };
  const entry = payload.gates.find((item) => item.id === 'change');
  expect(entry).toBeDefined();
  return entry as Record<string, unknown>;
}

describe('generated gate runner', () => {
  it('reports CONFIG before running gates on an unsupported Node.js version', async () => {
    await install(config({ test: { command: logCommand('test'), mode: 'required' } }));
    const preload = join(root, 'old-node.cjs');
    await writeFile(
      preload,
      "Object.defineProperty(process.versions, 'node', { value: '20.0.0' });\n",
    );

    const dab = await fakeDab(0);
    const result = await runRunner([], { DAB_BIN: dab }, preload);

    expect(result.code).toBe(2);
    expect(result.stdout).toContain('GATE config.node CONFIG');
    expect(result.stdout).toContain('20.17.0');
    expect(result.stdout).toContain('20.0.0');
    expect(await logLines()).toEqual([]);
  });

  it('reports CONFIG when path.matchesGlob is unavailable on a newer Node.js version', async () => {
    await install(config({ test: { command: logCommand('test'), mode: 'required' } }));
    const preload = join(root, 'no-matches-glob.cjs');
    await writeFile(
      preload,
      [
        "Object.defineProperty(process.versions, 'node', { value: '22.4.0' });",
        "Object.defineProperty(require('node:path').posix, 'matchesGlob', { value: undefined });",
        '',
      ].join('\n'),
    );

    const dab = await fakeDab(0);
    const result = await runRunner([], { DAB_BIN: dab }, preload);

    expect(result.code).toBe(2);
    expect(result.stdout).toContain('GATE config.node CONFIG');
    expect(result.stdout).toContain('22.5.0');
    expect(result.stdout).toContain('path.matchesGlob unavailable on 22.4.0');
    expect(await logLines()).toEqual([]);
  });

  it('accepts the minimum Node.js version when path.matchesGlob exists', async () => {
    await install(config({ test: { command: logCommand('test'), mode: 'required' } }));
    const preload = join(root, 'min-node.cjs');
    await writeFile(
      preload,
      "Object.defineProperty(process.versions, 'node', { value: '20.17.0' });\n",
    );

    const dab = await fakeDab(0);
    const result = await runRunner([], { DAB_BIN: dab }, preload);

    expect(result.code).toBe(0);
    expect(result.stdout).not.toContain('GATE config.node');
    expect(await logLines()).toEqual(['source detect --strict', 'test']);
  });

  it('runs the source gate first and all code gates despite one failure', async () => {
    await install(config({
      test: { command: logCommand('test'), mode: 'required' },
      typecheck: { command: logCommand('typecheck', 1), mode: 'required' },
      lint: { command: logCommand('lint', 1), mode: 'advisory' },
      build: { command: logCommand('build'), mode: 'advisory' },
    }));
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(1);
    expect(await logLines()).toEqual([
      'source detect --strict',
      'test',
      'typecheck',
      'lint',
      'build',
    ]);
    expect(result.stdout).toContain('GATE source PASS');
    expect(result.stdout).toContain('GATE code.typecheck FAIL');
    expect(result.stdout).toContain('GATE code.lint WARN');
    expect(result.stdout).toContain('GATE code.build PASS');
  });

  it('runs every command in an array and keeps stable command names', async () => {
    await install(config({
      test: {
        command: [logCommand('first', 1), logCommand('second', 0)],
        mode: 'required',
      },
    }));
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(1);
    expect(result.stdout).toContain('GATE code.test[0] FAIL');
    expect(result.stdout).toContain('GATE code.test[1] PASS');
    expect((await logLines()).filter((line) => line !== 'source detect --strict'))
      .toEqual(['first', 'second']);
  });

  it('times out a command and skips the remaining array budget', async () => {
    await install(config({
      test: {
        command: ['sleep 5', logCommand('second')],
        mode: 'required',
        timeoutMs: 100,
      },
    }));
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(1);
    expect(result.stdout).toContain('GATE code.test[0] TIMEOUT');
    expect(result.stdout).toContain('GATE code.test[1] SKIP');
    expect(result.stdout).toContain('timeout budget exhausted');
    expect((await logLines()).filter((line) => line !== 'source detect --strict'))
      .toEqual([]);
  });

  it('hard-stops a command that ignores SIGTERM', async () => {
    await install(config({
      test: {
        command: 'node -e "process.on(\'SIGTERM\',()=>{}); setTimeout(()=>{},5000)"',
        mode: 'required',
        timeoutMs: 100,
      },
    }));
    const dab = await fakeDab(0);
    const started = Date.now();

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(1);
    expect(result.stdout).toContain('GATE code.test TIMEOUT');
    expect(Date.now() - started).toBeLessThan(1500);
  });

  it('fails with exit 1 when the required source gate fails', async () => {
    await install(config({ test: { command: logCommand('test'), mode: 'required' } }));
    const dab = await fakeDab(1);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(1);
    expect(result.stdout).toContain('GATE source FAIL');
    expect(await logLines()).toContain('test');
  });

  it('escalates advisory failures only under --strict', async () => {
    await install(config({
      test: { command: logCommand('test'), mode: 'required' },
      lint: { command: logCommand('lint', 1), mode: 'advisory' },
    }));
    const dab = await fakeDab(0);

    const relaxed = await runRunner([], { DAB_BIN: dab });
    expect(relaxed.code).toBe(0);
    expect(relaxed.stdout).toContain('GATE code.lint WARN');

    const strict = await runRunner(['--strict'], { DAB_BIN: dab });
    expect(strict.code).toBe(1);
  });

  it('reports CONFIG and exit 2 when the snapshot is missing, after running source', async () => {
    await install(config({ test: { command: logCommand('test'), mode: 'required' } }));
    await rm(join(root, GATE_SNAPSHOT_PATH));
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(2);
    expect(result.stdout).toContain('CONFIG');
    expect(await logLines()).toEqual(['source detect --strict']);
  });

  it('reports CONFIG and exit 2 when the snapshot hash does not match', async () => {
    await install(config({ test: { command: logCommand('test'), mode: 'required' } }));
    await patchSnapshot((snapshot) => {
      const gates = snapshot.gates as {
        code: { commands: { test: { command: string } } };
      };
      gates.code.commands.test.command = logCommand('tampered');
    });
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(2);
    expect(result.stdout).toContain('CONFIG');
    expect(await logLines()).toEqual(['source detect --strict']);
  });

  it('always runs the source gate even when the snapshot tries to disable it', async () => {
    await install(config({ test: { command: logCommand('test'), mode: 'required' } }));
    await patchSnapshot((snapshot) => {
      const gates = snapshot.gates as { source: { mode: string } };
      gates.source.mode = 'off';
    });
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(2);
    expect(result.stdout).toContain('CONFIG');
    expect(await logLines()).toEqual(['source detect --strict']);
  });

  it('reports CONFIG and exit 2 for an unresolved required command', async () => {
    await install(config({
      test: {
        command: null,
        mode: 'required',
        needs: 'Configure the Xcode scheme and destination in .agents/gates.yaml.',
      },
    }));
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(2);
    expect(result.stdout).toContain('GATE code.test CONFIG');
    expect(result.stdout).toContain('scheme');
    expect(await logLines()).toEqual(['source detect --strict']);
  });

  it('reports CONFIG for a generated Xcode needs-config project', async () => {
    await installFromScan(xcodeScan());
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(2);
    expect(result.stdout).toContain('CONFIG');
    expect(result.stdout).toContain('scheme');
  });

  it('skips commands whose mode is off without running them', async () => {
    await install(config({
      test: { command: logCommand('test'), mode: 'off' },
    }));
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE code.test SKIP');
    expect(await logLines()).toEqual(['source detect --strict']);
  });

  it('runs a configured docs command', async () => {
    await install(
      config({ test: { command: logCommand('test'), mode: 'required' } }, {
        mode: 'required',
        command: logCommand('docs'),
      }),
    );
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(await logLines()).toEqual(['source detect --strict', 'test', 'docs']);
    expect(result.stdout).toContain('GATE docs PASS');
  });

  it('reports a missing docs command as SKIP, not a failure', async () => {
    await install(config({ test: { command: logCommand('test'), mode: 'required' } }));
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE docs SKIP');
  });

  it('outputs the design JSON contract with lowercase statuses', async () => {
    await install(config({
      test: { command: logCommand('test'), mode: 'required' },
      typecheck: { command: logCommand('typecheck', 1), mode: 'required' },
      lint: { command: logCommand('lint', 1), mode: 'advisory' },
    }));
    const dab = await fakeDab(0);

    const result = await runRunner(['--json'], { DAB_BIN: dab });

    expect(result.code).toBe(1);
    const payload = JSON.parse(result.stdout) as {
      schemaVersion: number;
      status: string;
      ok: boolean;
      gates: Array<{
        id: string;
        status: string;
        required: boolean;
        mode: string | null;
        enforced: boolean;
        command: string | null;
        exitCode: number | null;
        durationMs: number;
      }>;
    };

    expect(payload.schemaVersion).toBe(1);
    expect(payload.ok).toBe(false);
    expect(Object.keys(payload).sort()).toEqual(['gates', 'ok', 'schemaVersion', 'status']);
    expect(payload.status).toBe('fail');
    expect(payload.gates[0]).toMatchObject({
      id: 'source',
      status: 'pass',
      required: true,
      exitCode: 0,
    });
    expect(payload.gates[0]?.command).toContain('detect --strict');
    expect(payload.gates.find((item) => item.id === 'code.test')).toEqual({
      id: 'code.test',
      status: 'pass',
      required: true,
      mode: 'required',
      enforced: true,
      command: logCommand('test'),
      exitCode: 0,
      durationMs: expect.any(Number),
      warnings: [],
    });
    expect(payload.gates.find((item) => item.id === 'code.typecheck')).toMatchObject({
      status: 'fail',
      required: true,
      exitCode: 1,
    });
    expect(payload.gates.find((item) => item.id === 'code.lint')).toMatchObject({
      status: 'warn',
      required: false,
      exitCode: 1,
    });
    expect(payload.gates.find((item) => item.id === 'docs')).toEqual({
      id: 'docs',
      status: 'skip',
      required: false,
      mode: 'check',
      enforced: false,
      command: null,
      exitCode: null,
      durationMs: expect.any(Number),
      warnings: [],
    });
    for (const item of payload.gates) {
      expect(typeof item.durationMs).toBe('number');
      expect(item.status).toBe(item.status.toLowerCase());
    }
  });

  it('reports pass-with-warnings without making advisory warnings a failure', async () => {
    await install(config({
      lint: { command: logCommand('lint', 1), mode: 'advisory' },
    }));
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE RESULT PASS (warnings) exit 0');
    expect(result.stdout).toContain('GATE code.lint WARN');

    const strict = await runRunner(['--strict'], { DAB_BIN: dab });
    expect(strict.code).toBe(1);
    expect(strict.stdout).toContain('GATE RESULT FAIL exit 1');

    const json = await runRunner(['--json'], { DAB_BIN: dab });
    const payload = JSON.parse(json.stdout) as {
      status: string;
      gates: Array<{ id: string; mode: string; enforced: boolean; warnings: unknown[] }>;
    };
    expect(payload.status).toBe('pass-with-warnings');
    expect(payload.gates.find((item) => item.id === 'code.lint')).toMatchObject({
      mode: 'advisory',
      enforced: false,
      warnings: [expect.objectContaining({ gate: 'code', mode: 'advisory' })],
    });
  });

  it('exits 2 for an unresolved advisory command as well', async () => {
    await install(config({
      test: { command: logCommand('test'), mode: 'required' },
      lint: { command: null, mode: 'advisory' },
    }));
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(2);
    expect(result.stdout).toContain('GATE code.lint CONFIG');
    expect(await logLines()).toEqual(['source detect --strict', 'test']);
  });

  it('skips a required docs gate that has no command', async () => {
    await install(
      config(
        { test: { command: logCommand('test'), mode: 'required' } },
        { mode: 'required' },
      ),
    );
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE docs SKIP');
    expect(await logLines()).toEqual(['source detect --strict', 'test']);
  });

  it('rejects unknown flags with exit 2', async () => {
    await install(config({ test: { command: logCommand('test'), mode: 'required' } }));
    const dab = await fakeDab(0);

    const result = await runRunner(['--bogus'], { DAB_BIN: dab });

    expect(result.code).toBe(2);
  });

  it('reports source CONFIG and exit 2 when the pinned DAB cannot be resolved', async () => {
    await install(config({ test: { command: logCommand('test'), mode: 'required' } }));
    const emptyBin = join(root, 'empty-bin');
    await mkdir(emptyBin, { recursive: true });

    const result = await runRunner([], { DAB_BIN: '', PATH: emptyBin });

    expect(result.code).toBe(2);
    expect(result.stdout).toContain('GATE source CONFIG');
  });

  it('runs source detect even when DAB_BIN reports a different version', async () => {
    await install(config({ test: { command: logCommand('test'), mode: 'required' } }));
    const dab = await fakeDab(0, '9.9.9');

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE source PASS');
    expect(await logLines()).toEqual(['source detect --strict', 'test']);
  });

  it('reports CONFIG when DAB_BIN has no readable version', async () => {
    await install(config({ test: { command: logCommand('test'), mode: 'required' } }));
    const dab = await fakeDab(0, '');

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(2);
    expect(result.stdout).toContain('GATE source CONFIG');
    expect(result.stdout).toContain('version cannot be read');
  });

  it('does not fall back to a project-local dab when DAB_BIN is set', async () => {
    await install(config({}));
    await write('node_modules/.bin/dab', '#!/bin/sh\nexit 0\n', 0o755);
    const dab = await fakeDab(0, '9.9.9');

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE source PASS');
    expect(await logLines()).toContain('source detect --strict');
  });

  it('prefers a project-local node_modules/.bin/dab over npx', async () => {
    await install(config({}));
    const local = 'node_modules/.bin/dab';
    await write(local, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo 0.1.2; exit 0; fi\nexit 0\n', 0o755);
    const emptyBin = join(root, 'empty-bin');
    await mkdir(emptyBin, { recursive: true });

    const result = await runRunner([], { DAB_BIN: '', PATH: emptyBin });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE source PASS');
  });

  it('does not use a bare dab from PATH', async () => {
    await install(config({ test: { command: logCommand('test'), mode: 'required' } }));
    const bin = join(root, 'path-bin');
    await mkdir(bin, { recursive: true });
    await write('path-bin/dab', '#!/bin/sh\necho 0.1.2\nexit 0\n', 0o755);

    const result = await runRunner([], { DAB_BIN: '', PATH: bin });

    expect(result.code).toBe(2);
    expect(result.stdout).toContain('GATE source CONFIG');
  });

  it('uses fixed-version npx when no local DAB exists', async () => {
    await install(config({}));
    const bin = join(root, 'fake-npx-bin');
    await mkdir(bin, { recursive: true });
    await write('fake-npx-bin/npx', `#!/bin/sh
case "$*" in
  *--version*) echo 0.1.2; exit 0;;
esac
echo "source $@" >> "$DAB_LOG"
exit 0
`, 0o755);

    const result = await runRunner([], { DAB_BIN: '', PATH: bin });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE source PASS');
    expect(await logLines()).toContain('source --yes @saydone/dab@0.1.2 detect --strict');
  });

  it('rejects a non-semver snapshot version', async () => {
    await install(config({}));
    await patchSnapshot((snapshot) => {
      (snapshot.generated as Record<string, unknown>).dabVersion = '0.1.2; touch /tmp/dab-pwn';
    });
    const bin = join(root, 'empty-bin');
    await mkdir(bin, { recursive: true });

    const result = await runRunner([], { DAB_BIN: '', PATH: bin });

    expect(result.code).toBe(2);
    expect(result.stdout).toContain('GATE config.snapshot CONFIG');
  });
});

// Every case initializes a git repository and commits real paths, so it is
// I/O-bound rather than CPU-bound. Give the suite a CI-safe timeout instead of
// relying on the global 10s budget that fits the pure unit suites.
describe('generated gate runner change gate', { timeout: 60_000 }, () => {
  for (const fixture of CHANGE_GATE_FIXTURE_CASES) {
    it(`matches shared classification for ${fixture.name}`, async () => {
      await installChange(fixture.change);
      await initGitRepo();
      await commitChanges(fixture.changed);
      const dab = await fakeDab(0);

      const result = await runRunner(['--json'], { DAB_BIN: dab });

      expect(result.code).toBe(0);
      expect(jsonChange(result.stdout)).toMatchObject({
        id: 'change',
        status: expectedChangeStatus(fixture).toLowerCase(),
        required: fixture.change.mode === 'required',
        command: 'git diff',
        exitCode: 0,
      });
    });
  }

  it('warns for code-only changes and runs change after source, code and docs', async () => {
    await codeOnlyScenario({ mode: 'advisory', base: 'main' });
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE change WARN');
    expect(result.stdout).toContain('missing tests, docs changes for code changes');
    const source = result.stdout.indexOf('GATE source PASS');
    const code = result.stdout.indexOf('GATE code.test PASS');
    const docs = result.stdout.indexOf('GATE docs SKIP');
    const change = result.stdout.indexOf('GATE change WARN');
    expect(source).toBeGreaterThanOrEqual(0);
    expect(code).toBeGreaterThan(source);
    expect(docs).toBeGreaterThan(code);
    expect(change).toBeGreaterThan(docs);
  });

  it('passes when code changes include configured tests and docs', async () => {
    await installChange({ mode: 'advisory', base: 'main' });
    await initGitRepo();
    await commitChanges(['src/app.ts', 'test/app.test.ts', 'docs/app.md']);
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE change PASS');
    expect(result.stdout).toContain('code changes include configured tests, docs changes');
  });

  it('passes code and tests when only tests are checked', async () => {
    await installChange({ mode: 'advisory', base: 'main', checks: ['tests'] });
    await initGitRepo();
    await commitChanges(['src/app.ts', 'test/app.test.ts']);
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE change PASS');
  });

  it('warns for code and docs when tests are the only check', async () => {
    await installChange({ mode: 'advisory', base: 'main', checks: ['tests'] });
    await initGitRepo();
    await commitChanges(['src/app.ts', 'docs/app.md']);
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE change WARN');
    expect(result.stdout).toContain('missing tests changes for code changes');
  });

  it('passes code and docs when only docs are checked', async () => {
    await installChange({ mode: 'advisory', base: 'main', checks: ['docs'] });
    await initGitRepo();
    await commitChanges(['src/app.ts', 'docs/app.md']);
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE change PASS');
  });

  it('fails required change when configured checks are missing', async () => {
    await codeOnlyScenario({ mode: 'required', base: 'main' });
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(1);
    expect(result.stdout).toContain('GATE change FAIL');
    expect(result.stdout).toContain('missing tests, docs changes for code changes');
    const changeLine = result.stdout
      .split('\n')
      .find((line) => line.startsWith('GATE change FAIL'));
    expect(changeLine).toBeDefined();
    expect(changeLine).not.toContain(' exit ');

    const json = await runRunner(['--json'], { DAB_BIN: dab });
    expect(jsonChange(json.stdout)).toMatchObject({
      status: 'fail',
      required: true,
    });
  });

  it('promotes advisory change warnings only under --strict', async () => {
    await codeOnlyScenario({ mode: 'advisory', base: 'main' });
    const dab = await fakeDab(0);

    const relaxed = await runRunner([], { DAB_BIN: dab });
    expect(relaxed.code).toBe(0);
    expect(relaxed.stdout).toContain('GATE change WARN');

    const strict = await runRunner(['--strict'], { DAB_BIN: dab });
    expect(strict.code).toBe(1);
    expect(strict.stdout).toContain('GATE change WARN');
  });

  it('passes without code changes for docs-only changes', async () => {
    await installChange({ mode: 'advisory', base: 'main' });
    await initGitRepo();
    await commitChanges(['docs/app.md', 'README.md']);
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE change PASS');
    expect(result.stdout).toContain('no code changes');
  });

  it('skips change with mode off without running git', async () => {
    await installChange({ mode: 'off', checks: [], base: 'does-not-exist' });
    const dab = await fakeDab(0);

    const result = await runRunner(['--json'], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(jsonChange(result.stdout)).toMatchObject({
      status: 'skip',
      required: false,
      command: null,
    });
    const human = await runRunner([], { DAB_BIN: dab });
    expect(human.stdout).toContain('GATE change SKIP');
  });

  it('fails required when only an unclassified backend path changes', async () => {
    await installChange({ mode: 'required', base: 'main', checks: ['tests'] });
    await initGitRepo();
    await commitChanges(['backend/worker.ts']);
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(1);
    expect(result.stdout).toContain('GATE change FAIL');
    expect(result.stdout).toContain('unclassified changes');
    expect(result.stdout).toContain('backend/worker.ts');
  });

  it('warns advisory for an unclassified path', async () => {
    await installChange({ mode: 'advisory', base: 'main', checks: ['tests'] });
    await initGitRepo();
    await commitChanges(['backend/worker.ts']);
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE change WARN');
    expect(result.stdout).toContain('unclassified changes');
  });

  it('fails check with --strict for an unclassified path', async () => {
    await installChange({ mode: 'check', base: 'main', checks: ['tests'] });
    await initGitRepo();
    await commitChanges(['backend/worker.ts']);
    const dab = await fakeDab(0);

    const relaxed = await runRunner([], { DAB_BIN: dab });
    expect(relaxed.code).toBe(0);
    expect(relaxed.stdout).toContain('GATE change WARN');

    const strict = await runRunner(['--strict'], { DAB_BIN: dab });
    expect(strict.code).toBe(1);
  });

  it('fails required when code changes and another config path is unclassified', async () => {
    await installChange({ mode: 'required', base: 'main', checks: ['tests'] });
    await initGitRepo();
    await commitChanges(['src/app.ts', 'backend/worker.ts']);
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(1);
    expect(result.stdout).toContain('GATE change FAIL');
    expect(result.stdout).toContain('missing tests changes');
    expect(result.stdout).toContain('unclassified changes');
  });

  it('passes when the unclassified path is explicitly ignored', async () => {
    await installChange({
      mode: 'advisory',
      base: 'main',
      checks: ['tests'],
      ignore: ['backend/**'],
    });
    await initGitRepo();
    await commitChanges(['backend/worker.ts']);
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE change PASS');
    expect(result.stdout).toContain('no code changes');
  });

  it('treats .github, package.json and .agents/gates.yaml as other by default', async () => {
    await installChange({ mode: 'advisory', base: 'main', checks: ['tests'] });
    await initGitRepo();
    await commitChanges([
      '.github/workflows/ci.yml',
      'package.json',
      '.agents/gates.yaml',
    ]);
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE change WARN');
    expect(result.stdout).toContain('unclassified changes');
    expect(result.stdout).toContain('.github/workflows/ci.yml');
    expect(result.stdout).toContain('package.json');
    expect(result.stdout).toContain('.agents/gates.yaml');
  });

  it('passes governance paths when the config puts them in paths.code', async () => {
    await installChange({
      mode: 'advisory',
      base: 'main',
      checks: ['tests'],
      paths: {
        code: [
          'src/**', 'app/**', 'lib/**', 'packages/**', 'cmd/**', 'server/**',
          '.github/**', '**/package.json', '.agents/gates.yaml',
        ],
      },
    });
    await initGitRepo();
    await commitChanges([
      '.github/workflows/ci.yml',
      'package.json',
      '.agents/gates.yaml',
      'test/app.test.ts',
    ]);
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE change PASS');
    expect(result.stdout).not.toContain('unclassified changes');
  });

  it('fails required for an untracked code file', async () => {
    await installChange({ mode: 'required', base: 'main', checks: ['tests'] });
    await initGitRepo();
    await write('src/app.ts', 'untracked\n');
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(1);
    expect(result.stdout).toContain('GATE change FAIL');
    expect(result.stdout).toContain('missing tests changes');
  });

  it('passes required when an untracked test accompanies code', async () => {
    await installChange({ mode: 'required', base: 'main', checks: ['tests'] });
    await initGitRepo();
    await write('src/app.ts', 'untracked\n');
    await write('test/app.test.ts', 'untracked\n');
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE change PASS');
  });

  it('escapes newline and control characters in unclassified path output', async () => {
    await installChange({ mode: 'advisory', base: 'main', checks: ['tests'] });
    await initGitRepo();
    await commitChanges(['backend/line\nbreak.ts', 'backend/ctrl\u0001.ts']);
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE change WARN');
    expect(result.stdout).toContain('backend/line\\nbreak.ts');
    expect(result.stdout).toContain('backend/ctrl\\u0001.ts');
    expect(result.stdout.split('\n').filter((line) => line.startsWith('GATE change')))
      .toHaveLength(1);
  });

  it('skips an old snapshot with no change section', async () => {
    await install(config({ test: { command: logCommand('test'), mode: 'required' } }));
    const snapshot = JSON.parse(await readFile(join(root, GATE_SNAPSHOT_PATH), 'utf8')) as {
      gates: Record<string, unknown>;
    };
    expect(snapshot.gates.change).toBeUndefined();
    const dab = await fakeDab(0);

    const result = await runRunner(['--json'], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(jsonChange(result.stdout)).toMatchObject({ status: 'skip' });
    const human = await runRunner([], { DAB_BIN: dab });
    expect(human.stdout).toContain('GATE change SKIP');
  });

  it('reports CONFIG and exit 2 when the change base cannot be resolved', async () => {
    await codeOnlyScenario({ mode: 'advisory', base: 'missing-base' });
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(2);
    expect(result.stdout).toContain('GATE change CONFIG');
    expect(result.stdout).toContain('missing-base');
    expect(await logLines()).toEqual(['source detect --strict', 'test']);
  });

  it('treats an option-like base as CONFIG instead of a merge-base option', async () => {
    await installChange({ mode: 'advisory', base: '--octopus', checks: ['tests'] });
    await initGitRepo();
    await commitChanges(['src/app.ts']);
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(2);
    expect(result.stdout).toContain('GATE change CONFIG');
    expect(result.stdout).toContain('--octopus');
  });

  it('rejects a tampered change snapshot', async () => {
    await install(config(
      { test: { command: logCommand('test'), mode: 'required' } },
      { mode: 'check' },
      { mode: 'advisory', base: 'main', checks: ['tests'] },
    ));
    await patchSnapshot((snapshot) => {
      const gates = snapshot.gates as { change: { base: string } };
      gates.change.base = 'tampered';
    });
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(2);
    expect(result.stdout).toContain('CONFIG');
    expect(result.stdout).toContain('hash');
    expect(await logLines()).toEqual(['source detect --strict']);
  });

  it('lets DAB_CHANGE_BASE override a missing configured base', async () => {
    await installChange({ mode: 'advisory', base: 'missing-base', checks: ['tests'] });
    await initGitRepo();
    await commitChanges(['src/app.ts', 'test/app.test.ts']);
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab, DAB_CHANGE_BASE: 'main' });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE change PASS');
  });

  it('reports CONFIG for a blank DAB_CHANGE_BASE', async () => {
    await codeOnlyScenario({ mode: 'advisory', base: 'main' });
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab, DAB_CHANGE_BASE: '   ' });

    expect(result.code).toBe(2);
    expect(result.stdout).toContain('GATE change CONFIG');
    expect(result.stdout).toContain('DAB_CHANGE_BASE is empty');
  });

  it('collects staged and unstaged changes alongside committed ones', async () => {
    await installChange({ mode: 'advisory', base: 'main', checks: ['tests'] });
    await write('src/app.ts', 'base\n');
    await write('test/app.test.ts', 'base\n');
    await initGitRepo();
    await write('src/app.ts', 'staged\n');
    await git('add', 'src/app.ts');
    await write('test/app.test.ts', 'unstaged\n');
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('GATE change PASS');
  });

  it('adds a stable change entry to the JSON payload', async () => {
    await codeOnlyScenario({ mode: 'advisory', base: 'main' });
    const dab = await fakeDab(0);

    const result = await runRunner(['--json'], { DAB_BIN: dab });

    expect(jsonChange(result.stdout)).toEqual({
      id: 'change',
      status: 'warn',
      required: false,
      mode: 'advisory',
      enforced: false,
      command: 'git diff',
      exitCode: 0,
      durationMs: expect.any(Number),
      warnings: [{
        gate: 'change',
        name: null,
        mode: 'advisory',
        message: 'missing tests, docs changes for code changes',
      }],
    });
  });

  it('omits the synthetic change exit code from human output but keeps JSON stable', async () => {
    await codeOnlyScenario({ mode: 'advisory', base: 'main' });
    const dab = await fakeDab(0);

    const human = await runRunner([], { DAB_BIN: dab });

    const changeLine = human.stdout
      .split('\n')
      .find((line) => line.startsWith('GATE change WARN'));
    expect(changeLine).toBeDefined();
    expect(changeLine).not.toContain(' exit ');
    const codeLine = human.stdout
      .split('\n')
      .find((line) => line.startsWith('GATE code.test PASS'));
    expect(codeLine).toContain(' exit 0 ');

    const json = await runRunner(['--json'], { DAB_BIN: dab });
    expect(jsonChange(json.stdout)).toEqual({
      id: 'change',
      status: 'warn',
      required: false,
      mode: 'advisory',
      enforced: false,
      command: 'git diff',
      exitCode: 0,
      durationMs: expect.any(Number),
      warnings: [{
        gate: 'change',
        name: null,
        mode: 'advisory',
        message: 'missing tests, docs changes for code changes',
      }],
    });
  });

  it('still runs docs and change after a failing code gate', async () => {
    await installChange(
      { mode: 'advisory', base: 'main' },
      {
        test: { command: logCommand('test', 1), mode: 'required' },
      },
      { mode: 'required', command: logCommand('docs') },
    );
    await initGitRepo();
    await commitChanges(['src/app.ts']);
    const dab = await fakeDab(0);

    const result = await runRunner([], { DAB_BIN: dab });

    expect(result.code).toBe(1);
    expect(await logLines()).toEqual([
      'source detect --strict',
      'test',
      'docs',
    ]);
    expect(result.stdout).toContain('GATE code.test FAIL');
    expect(result.stdout).toContain('GATE docs PASS');
    expect(result.stdout).toContain('GATE change WARN');
  });
});
