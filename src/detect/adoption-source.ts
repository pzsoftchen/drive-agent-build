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

interface GitResult {
  exitCode: number;
  stdout: string;
}

async function git(root: string, args: readonly string[]): Promise<GitResult | undefined> {
  try {
    const result = await runCommand('git', ['-C', root, ...args], { timeoutMs: 5_000 });
    return { exitCode: result.exitCode, stdout: result.stdout };
  } catch {
    return undefined;
  }
}

async function walkFiles(root: string, start: string): Promise<{
  files: string[];
  unreadable: string[];
}> {
  const files: string[] = [];
  const unreadable: string[] = [];
  const visit = async (relativePath: string): Promise<void> => {
    const absolute = join(root, relativePath);
    const entry = await lstatOrNull(absolute);
    if (entry === null) {
      return;
    }
    if (entry.isDirectory()) {
      let children;
      try {
        children = await readdir(absolute, { withFileTypes: true });
      } catch {
        unreadable.push(toPosix(relativePath));
        return;
      }
      for (const child of children) {
        await visit(toPosix(join(relativePath, child.name)));
      }
      return;
    }
    files.push(toPosix(relativePath));
  };
  await visit(start);
  return { files, unreadable };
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

interface SourceState {
  state: 'tracked' | 'untracked' | 'ignored' | 'missing' | 'error';
  error?: string;
}

async function trackedOrIgnored(root: string, path: string): Promise<SourceState> {
  if (await lstatOrNull(join(root, path)) === null) {
    return { state: 'missing' };
  }
  const tracked = await git(root, ['ls-tree', '-z', 'HEAD', '--', path]);
  if (tracked === undefined) {
    return { state: 'error', error: `cannot read git HEAD for ${path}` };
  }
  // HEAD absent (empty repository) is expected; the path is then untracked.
  if (tracked.exitCode !== 0 && tracked.exitCode !== 128) {
    return { state: 'error', error: `git ls-tree failed for ${path}` };
  }
  if (tracked.exitCode === 0 && tracked.stdout.length > 0) {
    return { state: 'tracked' };
  }
  const ignored = await git(root, ['check-ignore', '-q', '--', path]);
  if (ignored === undefined) {
    return { state: 'error', error: `cannot evaluate ignore state for ${path}` };
  }
  if (ignored.exitCode === 0) {
    return { state: 'ignored' };
  }
  if (ignored.exitCode === 1) {
    return { state: 'untracked' };
  }
  return { state: 'error', error: `git check-ignore failed for ${path}` };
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
  if (inside?.exitCode !== 0) {
    return [{
      code: 'adoption.git-unavailable',
      severity: 'info',
      message: 'cannot verify DAB source tracking outside a git repository',
      hint: 'Commit DAB authored source in the project repository before relying on CI.',
    }];
  }

  const paths = new Set<string>(FIXED_SOURCE_PATHS);
  const walked = await walkFiles(root, '.agents');
  for (const path of walked.files) {
    paths.add(path);
  }
  for (const path of await dabWorkflowFiles(root)) {
    paths.add(path);
  }

  const diagnostics: Diagnostic[] = [];
  if (walked.unreadable.length > 0) {
    diagnostics.push({
      code: 'adoption.source-unreadable',
      severity: 'warning',
      message: `${walked.unreadable.length} DAB source directories cannot be read`,
      hint: 'Fix the directory permissions or remove the inaccessible path, then rerun dab detect.',
      details: {
        sourceRoot: '.',
        paths: walked.unreadable,
      },
    });
  }
  const untracked: Array<{ path: string; state: 'untracked' | 'ignored' }> = [];
  const errors: string[] = [];
  for (const path of [...paths].sort()) {
    const result = await trackedOrIgnored(root, path);
    if (result.state === 'error') {
      errors.push(`${path}: ${result.error ?? 'git error'}`);
      continue;
    }
    if (result.state !== 'untracked' && result.state !== 'ignored') {
      continue;
    }
    untracked.push({ path, state: result.state });
  }
  if (errors.length > 0) {
    diagnostics.push({
      code: 'adoption.git-error',
      severity: 'warning',
      message: `${errors.length} DAB source paths could not be checked against git`,
      hint: 'Fix the git repository state or remove the inaccessible paths, then rerun dab detect.',
      details: {
        sourceRoot: '.',
        errors,
      },
    });
  }
  if (untracked.length > 0) {
    diagnostics.push({
      code: 'adoption.source-untracked',
      severity: 'warning',
      message: `${untracked.length} DAB authored source paths are not tracked; CI will not see them`,
      hint: 'Review and commit DAB authored source before relying on CI, or explicitly accept that it is local-only.',
      details: {
        sourceRoot: '.',
        paths: untracked,
      },
    });
  }
  return diagnostics;
}
