import { afterEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import {
  DEFAULT_CHANGE_IGNORE,
  DEFAULT_CHANGE_PATHS,
  classifyChangePaths,
  collectChangePaths,
  evaluateChange,
  resolveGateChangeConfig,
} from '../../src/core/change-gate.ts';
import type { CommandRunner } from '../../src/core/command.ts';
import {
  CHANGE_GATE_FIXTURE_CASES,
  expectedChangeStatus,
} from '../helpers/change-gate-cases.ts';
import { makeTempDir } from '../helpers/tmp.ts';

const exec = promisify(execFile);
const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await makeTempDir('dab-change-gate-');
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function git(root: string, ...args: string[]): Promise<string> {
  const { stdout } = await exec('git', args, { cwd: root });
  return stdout;
}

async function write(root: string, relative: string, content = 'content\n'): Promise<void> {
  const absolute = join(root, relative);
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, content);
}

async function commit(root: string, message: string): Promise<void> {
  await git(root, 'add', '-A');
  await git(root, 'commit', '-m', message);
}

async function initRepo(root: string): Promise<void> {
  await git(root, 'init', '-b', 'main');
  await git(root, 'config', 'user.name', 'DAB Test');
  await git(root, 'config', 'user.email', 'dab-test@example.com');
  await git(root, 'config', 'commit.gpgsign', 'false');
  // Force quoting so the tests prove `-c core.quotePath=false` overrides it.
  await git(root, 'config', 'core.quotePath', 'true');
}

/**
 * Base commit on `main`, then a `feature` branch containing committed code,
 * test and docs changes plus a staged file and an unstaged modification.
 */
async function makeFeatureRepo(): Promise<string> {
  const root = await tempDir();
  await initRepo(root);
  await write(root, 'src/base.ts');
  await write(root, 'src/deleted.ts');
  await commit(root, 'base');

  await git(root, 'checkout', '-b', 'feature');
  await write(root, 'src/app.ts');
  await write(root, 'test/app.test.ts');
  await write(root, 'docs/app.md');
  await write(root, 'docs/变更.md');
  await git(root, 'rm', 'src/deleted.ts');
  await commit(root, 'feature');

  await write(root, 'src/staged.ts');
  await git(root, 'add', 'src/staged.ts');
  await write(root, 'src/base.ts', 'modified\n');
  return root;
}

const FEATURE_PATHS = [
  'docs/app.md',
  'docs/变更.md',
  'src/app.ts',
  'src/base.ts',
  'src/staged.ts',
  'test/app.test.ts',
];

describe('resolveGateChangeConfig', () => {
  it('applies defaults for omitted fields', () => {
    const config = resolveGateChangeConfig({ mode: 'advisory' });

    expect(config).toEqual({
      mode: 'advisory',
      checks: ['tests', 'docs'],
      base: 'origin/main',
      paths: {
        code: [...DEFAULT_CHANGE_PATHS.code],
        tests: [...DEFAULT_CHANGE_PATHS.tests],
        docs: [...DEFAULT_CHANGE_PATHS.docs],
        notes: [...DEFAULT_CHANGE_PATHS.notes],
      },
      ignore: [...DEFAULT_CHANGE_IGNORE],
    });
  });

  it('overrides paths field by field and replaces ignore when explicit', () => {
    const config = resolveGateChangeConfig({
      mode: 'off',
      checks: [],
      base: 'main',
      paths: { tests: ['spec/**'] },
      ignore: [],
    });

    expect(config.checks).toEqual([]);
    expect(config.base).toBe('main');
    expect(config.paths).toEqual({
      code: [...DEFAULT_CHANGE_PATHS.code],
      tests: ['spec/**'],
      docs: [...DEFAULT_CHANGE_PATHS.docs],
      notes: [...DEFAULT_CHANGE_PATHS.notes],
    });
    expect(config.ignore).toEqual([]);
  });
});

describe('classifyChangePaths', () => {
  const config = (): ReturnType<typeof resolveGateChangeConfig> =>
    resolveGateChangeConfig({ mode: 'advisory' });

  it('classifies test paths before code', () => {
    const changes = classifyChangePaths(
      ['src/feature.test.ts', 'src/test/helpers.ts', 'src/index.ts'],
      config(),
    );

    expect(changes.tests).toEqual(['src/feature.test.ts', 'src/test/helpers.ts']);
    expect(changes.code).toEqual(['src/index.ts']);
    expect(changes.docs).toEqual([]);
    expect(changes.notes).toEqual([]);
    expect(changes.other).toEqual([]);
  });

  it('classifies notes before code', () => {
    const custom = resolveGateChangeConfig({
      mode: 'advisory',
      paths: { code: ['.agents/**'] },
    });

    const changes = classifyChangePaths(
      ['.agents/notes/2026-11-28-g9.md', '.agents/rules/testing.md'],
      custom,
    );

    expect(changes.notes).toEqual(['.agents/notes/2026-11-28-g9.md']);
    expect(changes.code).toEqual(['.agents/rules/testing.md']);
  });

  it('ignores generated and dependency paths', () => {
    const ignored = [
      '.claude/settings.json',
      'dist/foo.test.ts',
      'build/out.js',
      'node_modules/pkg/index.js',
      'scripts/dab-check.mjs',
      'scripts/dab-gates.json',
      '.agents/skills/dab-feature/SKILL.md',
      'dab.yaml',
      'pnpm-lock.yaml',
    ];

    const changes = classifyChangePaths(ignored, config());

    expect(changes.ignored).toEqual(ignored);
    expect(changes.code).toEqual([]);
    expect(changes.tests).toEqual([]);
    expect(changes.docs).toEqual([]);
    expect(changes.notes).toEqual([]);
    expect(changes.other).toEqual([]);
  });

  it('classifies nested docs, tests and generated paths at any depth', () => {
    const changes = classifyChangePaths(
      [
        'packages/foo/README.md',
        'packages/foo/CHANGELOG.md',
        'packages/foo/CONTRIBUTING.md',
        'packages/foo/AGENTS.md',
        'packages/foo/docs/guide.md',
        'src/docs/architecture.md',
        'packages/foo/test/setup.ts',
        'packages/foo/tests/app.ts',
        'packages/foo/__tests__/app.ts',
        'app/src/androidTest/kotlin/FooTest.kt',
        'packages/foo/src/app.spec.ts',
        'packages/foo/dist/out.js',
        'packages/foo/build/out.js',
        'packages/a/node_modules/pkg/index.js',
      ],
      config(),
    );

    expect(changes.docs).toEqual([
      'packages/foo/README.md',
      'packages/foo/CHANGELOG.md',
      'packages/foo/CONTRIBUTING.md',
      'packages/foo/AGENTS.md',
      'packages/foo/docs/guide.md',
      'src/docs/architecture.md',
    ]);
    expect(changes.tests).toEqual([
      'packages/foo/test/setup.ts',
      'packages/foo/tests/app.ts',
      'packages/foo/__tests__/app.ts',
      'app/src/androidTest/kotlin/FooTest.kt',
      'packages/foo/src/app.spec.ts',
    ]);
    expect(changes.ignored).toEqual([
      'packages/foo/dist/out.js',
      'packages/foo/build/out.js',
      'packages/a/node_modules/pkg/index.js',
    ]);
    expect(changes.code).toEqual([]);
    expect(changes.other).toEqual([]);
  });

  it('counts docs-only changes without code', () => {
    const changes = classifyChangePaths(
      ['docs/guide.md', 'README.md', 'README.zh.md', 'CHANGELOG.md', 'AGENTS.md', 'CONTRIBUTING.md'],
      config(),
    );

    expect(changes.docs).toEqual([
      'docs/guide.md',
      'README.md',
      'README.zh.md',
      'CHANGELOG.md',
      'AGENTS.md',
      'CONTRIBUTING.md',
    ]);
    expect(changes.code).toEqual([]);
    expect(changes.tests).toEqual([]);
    expect(changes.notes).toEqual([]);
    expect(changes.ignored).toEqual([]);
  });

  it('uses configured path overrides and ignore', () => {
    const custom = resolveGateChangeConfig({
      mode: 'advisory',
      paths: { code: ['backend/**'] },
      ignore: ['backend/vendor/**'],
    });

    const changes = classifyChangePaths(
      [
        'backend/app.ts',
        'backend/vendor/library.ts',
        'src/index.ts',
        'docs/guide.md',
        '.agents/notes/decision.md',
        'src/thing.test.ts',
        '.claude/settings.json',
      ],
      custom,
    );

    expect(changes.code).toEqual(['backend/app.ts']);
    expect(changes.ignored).toEqual(['backend/vendor/library.ts']);
    expect(changes.docs).toEqual(['docs/guide.md']);
    expect(changes.notes).toEqual(['.agents/notes/decision.md']);
    expect(changes.tests).toEqual(['src/thing.test.ts']);
    expect(changes.other).toEqual(['src/index.ts', '.claude/settings.json']);
  });

  it('normalizes backslash paths to POSIX', () => {
    const changes = classifyChangePaths(
      ['src\\app\\index.ts', 'test\\app.test.ts'],
      config(),
    );

    expect(changes.code).toEqual(['src/app/index.ts']);
    expect(changes.tests).toEqual(['test/app.test.ts']);
  });
});

describe('evaluateChange', () => {
  it('evaluates missing tests/docs/notes', () => {
    const config = resolveGateChangeConfig({
      mode: 'required',
      checks: ['tests', 'docs', 'notes'],
    });
    const changes = classifyChangePaths(['src/app.ts'], config);

    const findings = evaluateChange(changes, config);

    expect(findings.map((finding) => finding.check)).toEqual(['tests', 'docs', 'notes']);
    expect(findings.map((finding) => finding.status)).toEqual(['warn', 'warn', 'warn']);
    for (const finding of findings) {
      expect(finding.message).toContain(finding.check);
    }
  });

  it('passes configured checks that changed alongside code', () => {
    const config = resolveGateChangeConfig({
      mode: 'required',
      checks: ['tests', 'docs', 'notes'],
    });
    const changes = classifyChangePaths(
      ['src/app.ts', 'test/app.test.ts', 'docs/app.md', '.agents/notes/app.md'],
      config,
    );

    const findings = evaluateChange(changes, config);

    expect(findings.map((finding) => finding.status)).toEqual(['pass', 'pass', 'pass']);
  });

  it('only evaluates configured checks', () => {
    const config = resolveGateChangeConfig({
      mode: 'advisory',
      checks: ['tests'],
    });
    const changes = classifyChangePaths(['src/app.ts', 'docs/app.md'], config);

    const findings = evaluateChange(changes, config);

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ check: 'tests', status: 'warn' });
  });

  it('evaluates checks in canonical order without duplicates', () => {
    const config = resolveGateChangeConfig({
      mode: 'advisory',
      checks: ['notes', 'tests', 'notes', 'docs'],
    });
    const changes = classifyChangePaths(['src/app.ts'], config);

    const findings = evaluateChange(changes, config);

    expect(findings.map((finding) => finding.check)).toEqual(['tests', 'docs', 'notes']);
    expect(findings.map((finding) => finding.status)).toEqual(['warn', 'warn', 'warn']);
  });

  it('skips checks when no code changed', () => {
    const config = resolveGateChangeConfig({
      mode: 'advisory',
      checks: ['tests', 'docs', 'notes'],
    });
    const changes = classifyChangePaths(['docs/app.md', 'test/app.test.ts'], config);

    const findings = evaluateChange(changes, config);

    expect(findings.map((finding) => finding.status)).toEqual(['skip', 'skip', 'skip']);
    expect(findings.every((finding) => finding.message.includes('no code'))).toBe(true);
  });
});

describe('shared change gate fixture matrix', () => {
  for (const fixture of CHANGE_GATE_FIXTURE_CASES) {
    it(`matches core semantics for ${fixture.name}`, () => {
      const config = resolveGateChangeConfig(fixture.change);
      const changes = classifyChangePaths(fixture.changed, config);

      expect(changes).toEqual({
        code: fixture.expected.code,
        tests: fixture.expected.tests,
        docs: fixture.expected.docs,
        notes: fixture.expected.notes,
        ignored: fixture.expected.ignored,
        other: fixture.expected.other,
      });

      const findings = evaluateChange(changes, config);

      expect(findings.filter((finding) => finding.status === 'warn')
        .map((finding) => finding.check)).toEqual(fixture.expected.missing);
      expect(findings.every((finding) => finding.status === 'skip'))
        .toBe(changes.code.length === 0);
      expect(expectedChangeStatus(fixture, 'required')).toBe(
        fixture.expected.missing.length === 0 || changes.code.length === 0
          ? 'PASS'
          : 'FAIL',
      );
    });
  }
});

// These cases run real git commands in temporary repositories, so they can
// exceed the global unit-test budget on a loaded CI host.
describe('collectChangePaths', { timeout: 60_000 }, () => {
  it('collects committed, staged and unstaged paths', async () => {
    const root = await makeFeatureRepo();
    const config = resolveGateChangeConfig({ mode: 'advisory', base: 'main' });

    const result = await collectChangePaths({ root, config });

    expect(result.error).toBeUndefined();
    expect(result.paths).toEqual(FEATURE_PATHS);
  });

  it('lets DAB_CHANGE_BASE override the configured base', async () => {
    const root = await makeFeatureRepo();
    const config = resolveGateChangeConfig({ mode: 'advisory', base: 'refs/heads/missing' });

    const result = await collectChangePaths({
      root,
      config,
      env: { DAB_CHANGE_BASE: 'main' },
    });

    expect(result.error).toBeUndefined();
    expect(result.paths).toEqual(FEATURE_PATHS);
  });

  it('reads DAB_CHANGE_BASE from process.env by default', async () => {
    const root = await makeFeatureRepo();
    const config = resolveGateChangeConfig({ mode: 'advisory', base: 'refs/heads/missing' });
    const previous = process.env.DAB_CHANGE_BASE;
    process.env.DAB_CHANGE_BASE = 'main';

    try {
      const result = await collectChangePaths({ root, config });

      expect(result.error).toBeUndefined();
      expect(result.paths).toEqual(FEATURE_PATHS);
    } finally {
      if (previous === undefined) {
        delete process.env.DAB_CHANGE_BASE;
      } else {
        process.env.DAB_CHANGE_BASE = previous;
      }
    }
  });

  it('collects paths relative to a nested project root', async () => {
    const repo = await tempDir();
    await initRepo(repo);
    await write(repo, 'outside.txt');
    await write(repo, 'project/src/base.ts');
    await commit(repo, 'base');

    await git(repo, 'checkout', '-b', 'feature');
    await write(repo, 'outside.txt', 'changed\n');
    await write(repo, 'project/src/app.ts');
    await write(repo, 'project/test/app.test.ts');
    await write(repo, 'project/docs/变更.md');
    await commit(repo, 'feature');

    const result = await collectChangePaths({
      root: join(repo, 'project'),
      config: resolveGateChangeConfig({ mode: 'advisory', base: 'main' }),
    });

    expect(result.error).toBeUndefined();
    expect(result.paths).toEqual(['docs/变更.md', 'src/app.ts', 'test/app.test.ts']);
  });

  it('returns an error for a blank DAB_CHANGE_BASE without running git', async () => {
    let called = false;
    const runner: CommandRunner = async () => {
      called = true;
      return { stdout: '', stderr: '', exitCode: 0 };
    };

    const result = await collectChangePaths({
      root: '/repo',
      config: resolveGateChangeConfig({ mode: 'advisory', base: 'main' }),
      env: { DAB_CHANGE_BASE: '   ' },
      runner,
    });

    expect(result.paths).toEqual([]);
    expect(result.error).toContain('DAB_CHANGE_BASE');
    expect(called).toBe(false);
  });

  it('returns an error when merge-base prints no commit', async () => {
    const runner: CommandRunner = async () => ({
      stdout: '\n',
      stderr: '',
      exitCode: 0,
    });

    const result = await collectChangePaths({
      root: '/repo',
      config: resolveGateChangeConfig({ mode: 'advisory', base: 'main' }),
      runner,
    });

    expect(result.paths).toEqual([]);
    expect(result.error).toContain('merge-base');
  });

  it('returns an error for a missing base', async () => {
    const root = await makeFeatureRepo();
    const config = resolveGateChangeConfig({ mode: 'advisory', base: 'does-not-exist' });

    const result = await collectChangePaths({ root, config });

    expect(result.paths).toEqual([]);
    expect(result.error).toBeDefined();
    expect(result.error).toContain('does-not-exist');
  });

  it('treats an option-like base as a revision, not a merge-base option', async () => {
    const root = await makeFeatureRepo();
    const config = resolveGateChangeConfig({ mode: 'advisory', base: '--octopus' });

    const result = await collectChangePaths({ root, config });

    expect(result.paths).toEqual([]);
    expect(result.error).toBeDefined();
    expect(result.error).toContain('--octopus');
  });

  it('returns an error outside a git repository', async () => {
    const root = await tempDir();
    const config = resolveGateChangeConfig({ mode: 'advisory', base: 'main' });

    const result = await collectChangePaths({ root, config });

    expect(result.paths).toEqual([]);
    expect(result.error).toBeDefined();
  });

  it('returns an error when git cannot be spawned', async () => {
    const runner: CommandRunner = async () => {
      throw new Error('spawn git ENOENT');
    };

    const result = await collectChangePaths({
      root: '/nonexistent',
      config: resolveGateChangeConfig({ mode: 'advisory', base: 'main' }),
      runner,
    });

    expect(result.paths).toEqual([]);
    expect(result.error).toContain('spawn git ENOENT');
  });

  it('strips CR, dedupes and sorts name-only output', async () => {
    const root = '/repo';
    const calls: Array<{ args: string[]; cwd?: string }> = [];
    const runner: CommandRunner = async (_cmd, args, opts) => {
      calls.push({ args, cwd: opts?.cwd });
      if (args[0] === 'merge-base') {
        return { stdout: 'abc123\n', stderr: '', exitCode: 0 };
      }
      if (args.includes('--cached')) {
        return { stdout: 'src/z.ts\r\n', stderr: '', exitCode: 0 };
      }
      if (args.some((arg) => arg.endsWith('...HEAD'))) {
        return { stdout: 'src/b.ts\r\nsrc/a.ts\r\n', stderr: '', exitCode: 0 };
      }
      return { stdout: 'src/a.ts\r\nsrc/c.ts\r\n', stderr: '', exitCode: 0 };
    };

    const result = await collectChangePaths({
      root,
      config: resolveGateChangeConfig({ mode: 'advisory', base: 'main' }),
      runner,
    });

    expect(result).toEqual({ paths: ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/z.ts'] });
    expect(calls).toEqual([
      { args: ['merge-base', '--', 'main', 'HEAD'], cwd: root },
      {
        args: [
          '-c', 'core.quotePath=false',
          'diff', '--name-only', '--diff-filter=ACMR', '--relative',
          'abc123...HEAD',
        ],
        cwd: root,
      },
      {
        args: [
          '-c', 'core.quotePath=false',
          'diff', '--cached', '--name-only', '--diff-filter=ACMR', '--relative',
        ],
        cwd: root,
      },
      {
        args: [
          '-c', 'core.quotePath=false',
          'diff', '--name-only', '--diff-filter=ACMR', '--relative',
        ],
        cwd: root,
      },
    ]);
  });

  it('returns an error when a diff command fails', async () => {
    let call = 0;
    const runner: CommandRunner = async () => {
      call += 1;
      if (call === 1) {
        return { stdout: 'abc123\n', stderr: '', exitCode: 0 };
      }
      return { stdout: '', stderr: 'fatal: bad revision', exitCode: 128 };
    };

    const result = await collectChangePaths({
      root: '/repo',
      config: resolveGateChangeConfig({ mode: 'advisory', base: 'main' }),
      runner,
    });

    expect(result.paths).toEqual([]);
    expect(result.error).toContain('fatal: bad revision');
  });
});
