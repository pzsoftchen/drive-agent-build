import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runCommand } from '../../src/core/command.ts';
import { resolveGateChangeBase } from '../../src/init/change-base.ts';
import { makeTempDir, removeTempDir } from '../helpers/tmp.ts';

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await makeTempDir('dab-change-base-');
  dirs.push(dir);
  return dir;
}

async function git(root: string, ...args: string[]): Promise<void> {
  const result = await runCommand('git', ['-C', root, ...args]);
  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
}

async function initRepo(root: string, branch = 'main'): Promise<void> {
  await git(root, 'init', '-b', branch);
  await git(root, 'config', 'user.email', 'fixture@example.invalid');
  await git(root, 'config', 'user.name', 'Fixture');
  await writeFile(join(root, 'README.md'), '# fixture\n');
  await git(root, 'add', 'README.md');
  await git(root, 'commit', '-m', 'baseline');
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => removeTempDir(dir)));
});

describe('resolveGateChangeBase', () => {
  it('returns null outside a git repository', async () => {
    const root = await tempDir();
    await mkdir(join(root, 'src'), { recursive: true });

    await expect(resolveGateChangeBase(root)).resolves.toBeNull();
  });

  it('returns null for a git repository without a commit', async () => {
    const root = await tempDir();
    await git(root, 'init', '-b', 'main');

    await expect(resolveGateChangeBase(root)).resolves.toBeNull();
  });

  it('uses a local main branch when no remote exists', async () => {
    const root = await tempDir();
    await initRepo(root, 'main');

    await expect(resolveGateChangeBase(root)).resolves.toBe('main');
  });

  it('prefers origin/main when it exists', async () => {
    const root = await tempDir();
    await initRepo(root, 'main');
    await git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');

    await expect(resolveGateChangeBase(root)).resolves.toBe('origin/main');
  });

  it('falls back to HEAD when no common trunk branch exists', async () => {
    const root = await tempDir();
    await initRepo(root, 'trunk');

    await expect(resolveGateChangeBase(root)).resolves.toBe('HEAD');
  });
});
