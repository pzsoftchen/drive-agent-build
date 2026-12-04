import { afterEach, describe, expect, it } from 'vitest';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runCommand } from '../../src/core/command.ts';
import { checkAdoptionSourceTracking } from '../../src/detect/adoption-source.ts';
import { makeTempDir, removeTempDir } from '../helpers/tmp.ts';

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await makeTempDir('dab-adoption-source-');
  dirs.push(dir);
  return dir;
}

async function git(root: string, ...args: string[]): Promise<void> {
  const result = await runCommand('git', ['-C', root, ...args]);
  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
}

async function write(root: string, path: string, content: string): Promise<void> {
  const absolute = join(root, path);
  await mkdir(join(absolute, '..'), { recursive: true });
  await writeFile(absolute, content);
}

async function initRepo(root: string): Promise<void> {
  await git(root, 'init', '-b', 'main');
  await git(root, 'config', 'user.email', 'fixture@example.invalid');
  await git(root, 'config', 'user.name', 'Fixture');
}

function codes(diagnostics: Awaited<ReturnType<typeof checkAdoptionSourceTracking>>): string[] {
  return diagnostics.map((item) => item.code);
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => removeTempDir(dir)));
});

describe('checkAdoptionSourceTracking', () => {
  it('reports info outside git without inventing tracked state', async () => {
    const root = await tempDir();
    await write(root, 'AGENTS.md', '# Project\n');

    expect(await checkAdoptionSourceTracking(root)).toEqual([
      expect.objectContaining({ code: 'adoption.git-unavailable', severity: 'info' }),
    ]);
  });

  it('does not warn for tracked DAB source', async () => {
    const root = await tempDir();
    await initRepo(root);
    for (const [path, content] of [
      ['AGENTS.md', '# Project\n'],
      ['dab.yaml', 'version: 2\n'],
      ['.gitignore', '.dab/\n'],
      ['docs/AGENTS.md', '# Docs\n'],
      ['docs/architecture.md', '# Architecture\n'],
      ['.agents/gates.yaml', 'version: 1\n'],
      ['.agents/skills/dab-doc-writing/SKILL.md', '# Skill\n'],
    ]) {
      await write(root, path, content);
    }
    await git(root, 'add', '-A');
    await git(root, 'commit', '-m', 'baseline');

    expect(await checkAdoptionSourceTracking(root)).toEqual([]);
  });

  it('warns for untracked and ignored DAB source', async () => {
    const root = await tempDir();
    await initRepo(root);
    await write(root, 'AGENTS.md', '# Project\n');
    await write(root, '.gitignore', 'dab.yaml\n');
    await git(root, 'add', '-A');
    await git(root, 'commit', '-m', 'baseline');
    await write(root, 'dab.yaml', 'version: 2\n');
    await write(root, '.agents/gates.yaml', 'version: 1\n');

    const diagnostics = await checkAdoptionSourceTracking(root);
    expect(codes(diagnostics)).toEqual(['adoption.source-untracked']);
    expect(diagnostics[0]).toMatchObject({
      code: 'adoption.source-untracked',
      severity: 'warning',
      message: expect.stringContaining('2 DAB authored source paths'),
    });
    expect(diagnostics[0]?.details).toEqual({
      sourceRoot: '.',
      paths: expect.arrayContaining([
        { path: 'dab.yaml', state: 'ignored' },
        { path: '.agents/gates.yaml', state: 'untracked' },
      ]),
    });
  });

  it('treats staged-only source as untracked in a clean checkout', async () => {
    const root = await tempDir();
    await initRepo(root);
    await write(root, 'AGENTS.md', '# Project\n');
    await git(root, 'add', 'AGENTS.md');

    const diagnostics = await checkAdoptionSourceTracking(root);

    expect(diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'adoption.source-untracked' }),
    ]));
    expect(diagnostics[0]?.details).toEqual(expect.objectContaining({
      paths: expect.arrayContaining([
        { path: 'AGENTS.md', state: 'untracked' },
      ]),
    }));
  });

  it('warns for an untracked DAB workflow', async () => {
    const root = await tempDir();
    await initRepo(root);
    await write(root, 'AGENTS.md', '# Project\n');
    await git(root, 'add', '-A');
    await git(root, 'commit', '-m', 'baseline');
    await write(
      root,
      '.github/workflows/dab.yml',
      'steps:\n  - run: node scripts/dab-check.mjs --strict\n',
    );

    const diagnostics = await checkAdoptionSourceTracking(root);
    expect(codes(diagnostics)).toEqual(['adoption.source-untracked']);
    expect(diagnostics[0]?.details).toEqual({
      sourceRoot: '.',
      paths: [{ path: '.github/workflows/dab.yml', state: 'untracked' }],
    });
  });

  it('reports unreadable authored directories instead of throwing', async () => {
    if (typeof process.getuid === 'function' && process.getuid() === 0) {
      return;
    }
    const root = await tempDir();
    await initRepo(root);
    await write(root, 'AGENTS.md', '# Project\n');
    await git(root, 'add', '-A');
    await git(root, 'commit', '-m', 'baseline');
    const locked = join(root, '.agents', 'locked');
    await mkdir(locked, { recursive: true });
    await chmod(locked, 0o000);

    const diagnostics = await checkAdoptionSourceTracking(root);

    expect(diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'adoption.source-unreadable',
        severity: 'warning',
      }),
    ]));
    await chmod(locked, 0o700);
  });

  it('does not inspect generated .claude or .dab paths', async () => {
    const root = await tempDir();
    await initRepo(root);
    await write(root, 'AGENTS.md', '# Project\n');
    await git(root, 'add', '-A');
    await git(root, 'commit', '-m', 'baseline');
    await write(root, '.claude/settings.json', '{}\n');
    await write(root, '.dab/runs/run.json', '{}\n');

    expect(await checkAdoptionSourceTracking(root)).toEqual([]);
  });
});
