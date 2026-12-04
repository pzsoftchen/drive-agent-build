import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { runCommand } from '../core/command.ts';
import type { Diagnostic } from '../core/diagnostics.ts';
import { lstatOrNull } from '../core/fs-atomic.ts';
import { toPosix } from '../core/paths.ts';

const FIXED_SOURCE_PATHS = [
  'AGENTS.md',
  'dab.yaml',
  '.gitignore',
  'docs/AGENTS.md',
  'docs/architecture.md',
] as const;

const DAB_WORKFLOW_PATTERN = /dab-check|\.agents\/gates\.yaml|@saydone\/dab/;

async function git(root: string, args: readonly string[]): Promise<number | undefined> {
  try {
    const result = await runCommand('git', ['-C', root, ...args], { timeoutMs: 5_000 });
    return result.exitCode;
  } catch {
    return undefined;
  }
}

async function walkFiles(root: string, start: string): Promise<string[]> {
  const files: string[] = [];
  const visit = async (relativePath: string): Promise<void> => {
    const absolute = join(root, relativePath);
    const entry = await lstatOrNull(absolute);
    if (entry === null) {
      return;
    }
    if (entry.isDirectory()) {
      const children = await readdir(absolute, { withFileTypes: true });
      for (const child of children) {
        await visit(toPosix(join(relativePath, child.name)));
      }
      return;
    }
    files.push(toPosix(relativePath));
  };
  await visit(start);
  return files;
}

async function dabWorkflowFiles(root: string): Promise<string[]> {
  const directory = join(root, '.github', 'workflows');
  const entry = await lstatOrNull(directory);
  if (entry === null || !entry.isDirectory()) {
    return [];
  }
  const files: string[] = [];
  for (const child of await readdir(directory, { withFileTypes: true })) {
    if (!child.isFile() || !/\.(?:ya?ml)$/i.test(child.name)) {
      continue;
    }
    const path = toPosix(join('.github', 'workflows', child.name));
    const text = await readFile(join(root, path), 'utf8').catch(() => '');
    if (DAB_WORKFLOW_PATTERN.test(text)) {
      files.push(path);
    }
  }
  return files;
}

async function trackedOrIgnored(root: string, path: string): Promise<'tracked' | 'untracked' | 'ignored' | 'missing'> {
  if (await lstatOrNull(join(root, path)) === null) {
    return 'missing';
  }
  const tracked = await git(root, ['ls-files', '--error-unmatch', '--', path]);
  if (tracked === 0) {
    return 'tracked';
  }
  const ignored = await git(root, ['check-ignore', '-q', '--', path]);
  return ignored === 0 ? 'ignored' : 'untracked';
}

/**
 * Report authored DAB source that a clean checkout or CI would not see.
 *
 * The check is deliberately project-scope and read-only. It does not inspect
 * generated `.claude/` or `.dab/`, and non-git projects get an informational
 * diagnostic instead of a fabricated tracked state.
 */
export async function checkAdoptionSourceTracking(root: string): Promise<Diagnostic[]> {
  const inside = await git(root, ['rev-parse', '--is-inside-work-tree']);
  if (inside !== 0) {
    return [{
      code: 'adoption.git-unavailable',
      severity: 'info',
      message: 'cannot verify DAB source tracking outside a git repository',
      hint: 'Commit DAB authored source in the project repository before relying on CI.',
    }];
  }

  const paths = new Set<string>(FIXED_SOURCE_PATHS);
  for (const path of await walkFiles(root, '.agents')) {
    paths.add(path);
  }
  for (const path of await dabWorkflowFiles(root)) {
    paths.add(path);
  }

  const untracked: Array<{ path: string; state: 'untracked' | 'ignored' }> = [];
  for (const path of [...paths].sort()) {
    const state = await trackedOrIgnored(root, path);
    if (state !== 'untracked' && state !== 'ignored') {
      continue;
    }
    untracked.push({ path, state });
  }
  if (untracked.length === 0) {
    return [];
  }
  return [{
    code: 'adoption.source-untracked',
    severity: 'warning',
    message: `${untracked.length} DAB authored source paths are not tracked; CI will not see them`,
    hint: 'Review and commit DAB authored source before relying on CI, or explicitly accept that it is local-only.',
    details: {
      sourceRoot: '.',
      paths: untracked,
    },
  }];
}
