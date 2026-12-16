import { posix } from 'node:path';
import { runCommand, type CommandRunner } from './command.ts';
import {
  GATE_CHANGE_CHECKS,
  type AuthoredGateChangeConfig,
  type GateChangeCheck,
  type GateMode,
} from '../model/gates.ts';

export const DEFAULT_CHANGE_PATHS = {
  code: ['src/**', 'app/**', 'lib/**', 'packages/**', 'cmd/**', 'server/**'],
  tests: [
    '**/test/**', '**/tests/**', '**/__tests__/**', '**/androidTest/**',
    '**/*.test.*', '**/*.spec.*',
  ],
  docs: ['**/docs/**', '**/README*', '**/CHANGELOG*', '**/AGENTS.md', '**/CONTRIBUTING*'],
  notes: ['.agents/notes/**'],
} as const;

export const DEFAULT_CHANGE_IGNORE = [
  '.claude/**', '**/dist/**', '**/build/**', '**/node_modules/**',
  'pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'bun.lockb',
] as const;

export const GOVERNANCE_CHANGE_PATHS = [
  'AGENTS.md',
  'docs/AGENTS.md',
  'docs/architecture.md',
  '.agents/gates.yaml',
  '.agents/skills/**',
  '.agents/agents/**',
  '.agents/rules/**',
  '.agents/policies/**',
  '.agents/adapters/**',
  '.agents/notes/**',
  '.github/**',
  'dab.yaml',
  '.gitignore',
  'scripts/dab-check.mjs',
  'scripts/dab-gates.json',
] as const;

interface GovernanceSample {
  path: string;
  label: (typeof GOVERNANCE_CHANGE_PATHS)[number];
}

const GOVERNANCE_SAMPLES: readonly GovernanceSample[] = [
  { path: 'AGENTS.md', label: 'AGENTS.md' },
  { path: 'docs/AGENTS.md', label: 'docs/AGENTS.md' },
  { path: 'docs/architecture.md', label: 'docs/architecture.md' },
  { path: '.agents/gates.yaml', label: '.agents/gates.yaml' },
  { path: '.agents/skills/dab-example/SKILL.md', label: '.agents/skills/**' },
  { path: '.agents/agents/example.md', label: '.agents/agents/**' },
  { path: '.agents/rules/example.md', label: '.agents/rules/**' },
  { path: '.agents/policies/example.yaml', label: '.agents/policies/**' },
  { path: '.agents/adapters/example.yaml', label: '.agents/adapters/**' },
  { path: '.agents/notes/example.md', label: '.agents/notes/**' },
  { path: '.github/workflows/ci.yml', label: '.github/**' },
  { path: 'dab.yaml', label: 'dab.yaml' },
  { path: '.gitignore', label: '.gitignore' },
  { path: 'scripts/dab-check.mjs', label: 'scripts/dab-check.mjs' },
  { path: 'scripts/dab-gates.json', label: 'scripts/dab-gates.json' },
];

/** Governance configuration paths; `.agents/notes/**` is decision content, not config. */
export const GOVERNANCE_CONFIG_PATHS = GOVERNANCE_CHANGE_PATHS.filter((path) => (
  path !== '.agents/notes/**'
));

const DOT_SENTINEL = '\u0001';

function dotAwareGlobPath(value: string): string {
  return value
    .split('/')
    .map((segment) => (segment.startsWith('.') ? `${DOT_SENTINEL}${segment}` : segment))
    .join('/');
}

/**
 * Match a repository path against an authored change glob. Node's
 * posix.matchesGlob treats hidden path segments specially; prefixing a
 * sentinel to dot segments on both sides keeps `.agents/**` able to match
 * `.agents/notes/.../.gitkeep` without changing pattern meaning.
 */
export function matchesChangePath(path: string, pattern: string): boolean {
  const normalizedPath = toPosixPath(path);
  const normalizedPattern = toPosixPath(pattern);
  return posix.matchesGlob(normalizedPath, normalizedPattern)
    || posix.matchesGlob(dotAwareGlobPath(normalizedPath), dotAwareGlobPath(normalizedPattern));
}

function normalizedPatterns(patterns: readonly string[]): string[] {
  return patterns.map((pattern) => toPosixPath(pattern));
}

function coveredLabels(
  patterns: readonly string[],
  predicate: (sample: GovernanceSample) => boolean = () => true,
): string[] {
  const normalized = normalizedPatterns(patterns);
  const labels = new Set<string>();
  for (const sample of GOVERNANCE_SAMPLES) {
    if (!predicate(sample)) {
      continue;
    }
    if (normalized.some((pattern) => matchesChangePath(sample.path, pattern))) {
      labels.add(sample.label);
    }
  }
  return [...labels];
}

/**
 * Return governance paths hidden by the authored `change.ignore` list.
 * Samples cover subpaths (` .github/workflows/**`) and leading `./`.
 */
export function governanceIgnoredPaths(ignore: readonly string[]): string[] {
  return coveredLabels(ignore);
}

export interface GovernanceUncheckedOptions {
  ignore?: readonly string[];
  tests?: readonly string[];
  docs?: readonly string[];
}

/** Governance configuration paths classified only as notes. */
export function governanceUncheckedPaths(
  notes: readonly string[],
  options: GovernanceUncheckedOptions = {},
): string[] {
  const notesPatterns = normalizedPatterns(notes);
  const higherPrecedence = [
    ...(options.ignore ?? []),
    ...(options.tests ?? []),
    ...(options.docs ?? []),
  ].map((pattern) => toPosixPath(pattern));
  const labels = new Set<string>();
  for (const sample of GOVERNANCE_SAMPLES) {
    if (!GOVERNANCE_CONFIG_PATHS.some((path) => path === sample.label)) {
      continue;
    }
    if (!notesPatterns.some((pattern) => matchesChangePath(sample.path, pattern))) {
      continue;
    }
    if (higherPrecedence.some((pattern) => matchesChangePath(sample.path, pattern))) {
      continue;
    }
    labels.add(sample.label);
  }
  return [...labels];
}

const DEFAULT_CHANGE_CHECKS: readonly GateChangeCheck[] = ['tests', 'docs'];
const DEFAULT_CHANGE_BASE = 'origin/main';

export interface ResolvedGateChangeConfig {
  mode: GateMode;
  checks: GateChangeCheck[];
  base: string;
  paths: { code: string[]; tests: string[]; docs: string[]; notes: string[] };
  ignore: string[];
}

export interface ChangePathSet {
  code: string[];
  tests: string[];
  docs: string[];
  notes: string[];
  ignored: string[];
  other: string[];
}

export interface ChangeFinding {
  check: GateChangeCheck | 'other';
  status: 'pass' | 'warn' | 'skip';
  message: string;
}

/**
 * Resolve the optional authored `change` section into a complete config.
 * Path groups are overridden field by field; an explicit `ignore` replaces the
 * defaults entirely so projects can opt out of an ignore rule.
 */
export function resolveGateChangeConfig(
  config: AuthoredGateChangeConfig,
): ResolvedGateChangeConfig {
  const paths = config.paths;
  return {
    mode: config.mode,
    checks: [...(config.checks ?? DEFAULT_CHANGE_CHECKS)],
    base: config.base ?? DEFAULT_CHANGE_BASE,
    paths: {
      code: [...(paths?.code ?? DEFAULT_CHANGE_PATHS.code)],
      tests: [...(paths?.tests ?? DEFAULT_CHANGE_PATHS.tests)],
      docs: [...(paths?.docs ?? DEFAULT_CHANGE_PATHS.docs)],
      notes: [...(paths?.notes ?? DEFAULT_CHANGE_PATHS.notes)],
    },
    ignore: [...(config.ignore ?? DEFAULT_CHANGE_IGNORE)],
  };
}

function toPosixPath(value: string): string {
  const path = process.platform === 'win32' ? value.replaceAll('\\', '/') : value;
  return path.replace(/^\.\//, '');
}

function describeUnclassified(paths: readonly string[]): string {
  const shown = paths.slice(0, 5).map((path) => JSON.stringify(path));
  const suffix = paths.length > shown.length
    ? ` and ${paths.length - shown.length} more`
    : '';
  return `${shown.join(', ')}${suffix}`;
}

function matchesAny(path: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => matchesChangePath(path, pattern));
}

/**
 * Classify changed paths using ignore → tests → notes → docs → code. Tests win
 * over all non-ignored groups; notes win over generic docs globs so
 * `.agents/notes/README.md` and `.agents/notes/AGENTS.md` stay notes instead of
 * being captured by the any-depth README or AGENTS docs patterns.
 */
export function classifyChangePaths(
  paths: readonly string[],
  config: ResolvedGateChangeConfig,
): ChangePathSet {
  const changes: ChangePathSet = {
    code: [],
    tests: [],
    docs: [],
    notes: [],
    ignored: [],
    other: [],
  };

  for (const raw of paths) {
    const path = toPosixPath(raw);
    if (path.length === 0) {
      continue;
    }
    if (matchesAny(path, config.ignore)) {
      changes.ignored.push(path);
    } else if (matchesAny(path, config.paths.tests)) {
      changes.tests.push(path);
    } else if (matchesAny(path, config.paths.notes)) {
      changes.notes.push(path);
    } else if (matchesAny(path, config.paths.docs)) {
      changes.docs.push(path);
    } else if (matchesAny(path, config.paths.code)) {
      changes.code.push(path);
    } else {
      changes.other.push(path);
    }
  }

  return changes;
}

/**
 * Evaluate configured change checks without applying mode severity. The
 * runner converts warnings to FAIL/WARN based on `mode`.
 */
export function evaluateChange(
  changes: ChangePathSet,
  config: ResolvedGateChangeConfig,
): ChangeFinding[] {
  const hasCode = changes.code.length > 0;
  const configured = new Set(config.checks);
  const checks = GATE_CHANGE_CHECKS.filter((check) => configured.has(check));
  const findings: ChangeFinding[] = checks.map((check) => {
    if (!hasCode) {
      return { check, status: 'skip', message: 'no code changes to evaluate' };
    }
    if (changes[check].length > 0) {
      return { check, status: 'pass', message: `${check} changes accompany code changes` };
    }
    return { check, status: 'warn', message: `missing ${check} changes for code changes` };
  });

  if (config.mode !== 'off' && changes.other.length > 0) {
    findings.push({
      check: 'other',
      status: 'warn',
      message: `unclassified changes: ${describeUnclassified(changes.other)}; add them to change.paths or change.ignore`,
    });
  }
  return findings;
}

interface GitReadResult {
  stdout: string;
  error?: string;
}

async function readGit(
  runner: CommandRunner,
  root: string,
  args: string[],
): Promise<GitReadResult> {
  try {
    const result = await runner('git', args, { cwd: root });
    if (result.exitCode !== 0) {
      const detail = result.stderr.replaceAll('\r', '').trim()
        || result.stdout.replaceAll('\r', '').trim()
        || `git exited with code ${result.exitCode}`;
      return { stdout: '', error: detail };
    }
    return { stdout: result.stdout };
  } catch (error) {
    return {
      stdout: '',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function parseNulPaths(stdout: string): string[] {
  return stdout.split('\0').filter((path) => path.length > 0);
}

/**
 * Collect committed, staged and unstaged changed paths relative to `root`.
 * Read-only git only: no fetch, no network and no working-tree writes.
 * Expected git failures are returned as a string error instead of throwing.
 * `DAB_CHANGE_BASE` from the explicit env (or `process.env` by default)
 * overrides `config.base`.
 */
export async function collectChangePaths(input: {
  root: string;
  config: ResolvedGateChangeConfig;
  env?: NodeJS.ProcessEnv;
  runner?: CommandRunner;
}): Promise<{ paths: string[]; error?: string }> {
  const runner = input.runner ?? runCommand;

  const env = input.env ?? process.env;
  const override = env.DAB_CHANGE_BASE;
  let base = input.config.base;
  if (override !== undefined) {
    const trimmed = override.trim();
    if (trimmed.length === 0) {
      return { paths: [], error: 'DAB_CHANGE_BASE is empty' };
    }
    base = trimmed;
  }

  // `--` makes an option-like configured base a revision that fails loudly as
  // CONFIG instead of being parsed as a merge-base option and silently passing.
  const mergeBaseResult = await readGit(runner, input.root, ['merge-base', '--', base, 'HEAD']);
  if (mergeBaseResult.error !== undefined) {
    return {
      paths: [],
      error: `cannot resolve change base '${base}': ${mergeBaseResult.error}`,
    };
  }
  const mergeBase = mergeBaseResult.stdout.replaceAll('\r', '').trim();
  if (mergeBase.length === 0) {
    return {
      paths: [],
      error: `cannot resolve change base '${base}': git merge-base produced no commit`,
    };
  }

  const diffs: Array<{ label: string; args: string[] }> = [
    {
      label: 'committed changes',
      args: [
        'diff', '--name-only', '-z', '--diff-filter=ACMR', '--relative',
        `${mergeBase}...HEAD`,
      ],
    },
    {
      label: 'staged changes',
      args: [
        'diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR', '--relative',
      ],
    },
    {
      label: 'unstaged changes',
      args: [
        'diff', '--name-only', '-z', '--diff-filter=ACMR', '--relative',
      ],
    },
    {
      label: 'untracked changes',
      args: ['ls-files', '--others', '--exclude-standard', '-z'],
    },
  ];

  const names: string[] = [];
  for (const diff of diffs) {
    const result = await readGit(runner, input.root, diff.args);
    if (result.error !== undefined) {
      return {
        paths: [],
        error: `cannot read ${diff.label}: ${result.error}`,
      };
    }
    names.push(...parseNulPaths(result.stdout));
  }

  return { paths: [...new Set(names)].sort() };
}
