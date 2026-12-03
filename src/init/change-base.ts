import { runCommand } from '../core/command.ts';

interface ChangeBaseCandidate {
  ref: string;
  base: string;
}

const CHANGE_BASE_CANDIDATES: readonly ChangeBaseCandidate[] = [
  { ref: 'refs/remotes/origin/main', base: 'origin/main' },
  { ref: 'refs/remotes/origin/master', base: 'origin/master' },
  { ref: 'refs/remotes/origin/HEAD', base: 'origin/HEAD' },
  { ref: 'refs/heads/main', base: 'main' },
  { ref: 'refs/heads/master', base: 'master' },
  { ref: 'HEAD', base: 'HEAD' },
];

async function git(root: string, args: readonly string[]): Promise<string | null> {
  try {
    const result = await runCommand('git', ['-C', root, ...args], { timeoutMs: 5_000 });
    return result.exitCode === 0 ? result.stdout.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Resolve the change gate's default comparison base from repository state.
 *
 * Only real refs are returned. A non-git directory, an empty repository or a
 * repository with no recognizable trunk has no base; callers must make the
 * change gate explicit `off` rather than emit an unresolvable `origin/main`.
 */
export async function resolveGateChangeBase(root: string): Promise<string | null> {
  const inside = await git(root, ['rev-parse', '--is-inside-work-tree']);
  if (inside !== 'true') {
    return null;
  }

  for (const candidate of CHANGE_BASE_CANDIDATES) {
    if (await git(root, ['rev-parse', '--verify', '--quiet', candidate.ref]) !== null) {
      return candidate.base;
    }
  }

  return null;
}
