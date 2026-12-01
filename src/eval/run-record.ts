import { createHash, randomBytes } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { runCommand, type CommandRunner } from '../core/command.ts';
import type { Diagnostic } from '../core/diagnostics.ts';
import { ConfigError } from '../core/errors.ts';
import { lstatOrNull, readTextFile, writeFileAtomic } from '../core/fs-atomic.ts';
import { isPathInside, toPosix } from '../core/paths.ts';
import { loadProjectManifest } from '../model/project-manifest.ts';
import {
  RUN_RECORD_VERSION,
  mergeScopeViolations,
  summarizeRun,
  type EvidenceEntry,
  type RunEvent,
  type RunSummary,
  type ScopeViolation,
} from './events.ts';
import { parseRunEvents } from './events.ts';
import {
  loadTaskSuite,
  parseTaskSuite,
  taskSuiteRelativePath,
  type FeatureReport,
  type TaskSpec,
} from './suite.ts';

const RUNS_DIR = '.dab/runs';
export const RUN_OUTPUT_LIMIT_BYTES = 256 * 1024;
export const RUN_EVENTS_LIMIT_BYTES = 1024 * 1024;

export interface RecordRunOptions {
  cwd: string;
  suiteId: string;
  taskId: string;
  runner?: CommandRunner;
  now?: () => Date;
}

export interface RecordedRun {
  runId: string;
  runDir: string;
  status: 'recorded' | 'failed' | 'incomplete';
  validationFailed: boolean;
  summary: RunSummary;
  verificationStatus: 'passed' | 'failed' | 'unknown' | 'untrusted';
  featureCoverage: Record<string, 'covered' | 'partial' | 'missing' | 'unknown'>;
  features: FeatureReport[];
  scopeViolations: ScopeViolation[];
  protectedChanges: string[];
  setupChanges: string[];
  verifyWorktree?: string;
  environment: Record<string, string>;
  diagnostics: Diagnostic[];
}

interface VerifyResult {
  name: string;
  command: string;
  depth: 'automated' | 'manual' | 'review';
  passed: boolean;
  exitCode?: number;
  durationMs: number;
  logPath?: string;
}

interface ChangeSet {
  paths: string[];
  patch: string;
}

function digest(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

function timestamp(now: () => Date): string {
  return now().toISOString();
}

function runId(now: () => Date): string {
  return `run-${now().getTime().toString(36)}-${randomBytes(5).toString('hex')}`;
}

function shellCommand(command: string): { cmd: string; args: string[] } {
  return process.platform === 'win32'
    ? { cmd: 'cmd.exe', args: ['/d', '/s', '/c', command] }
    : { cmd: 'sh', args: ['-c', command] };
}

async function runShell(
  runner: CommandRunner,
  command: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<{ stdout: string; stderr: string; exitCode: number; timedOut: boolean }> {
  const shell = shellCommand(command);
  const result = await runner(shell.cmd, shell.args, {
    cwd,
    env,
    timeoutMs,
    maxOutputBytes: RUN_OUTPUT_LIMIT_BYTES,
  });
  return {
    stdout: result.stdout,
    stderr: result.stderr,
    exitCode: result.exitCode,
    timedOut: result.exitCode === 124,
  };
}

async function git(
  runner: CommandRunner,
  cwd: string,
  args: string[],
): Promise<{ stdout: string; error?: string; exitCode: number }> {
  try {
    const result = await runner('git', args, { cwd });
    return {
      stdout: result.stdout,
      exitCode: result.exitCode,
      ...(result.exitCode === 0
        ? {}
        : { error: result.stderr.trim() || result.stdout.trim() || `git exited ${result.exitCode}` }),
    };
  } catch (error) {
    return {
      stdout: '',
      exitCode: 1,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function parseNul(value: string): string[] {
  return value.split('\0').filter((part) => part.length > 0);
}

async function collectChanges(
  runner: CommandRunner,
  worktree: string,
  base: string,
): Promise<ChangeSet> {
  const tracked = await git(runner, worktree, [
    'diff', '--name-only', '-z', '--no-renames', '--diff-filter=ACDMRT', base,
  ]);
  const untracked = await git(runner, worktree, [
    'ls-files', '--others', '--exclude-standard', '-z',
  ]);
  if (tracked.error !== undefined || untracked.error !== undefined) {
    throw new ConfigError(
      `cannot read task changes: ${tracked.error ?? untracked.error}`,
      'eval.diff-failed',
    );
  }
  const paths = [...new Set([
    ...parseNul(tracked.stdout),
    ...parseNul(untracked.stdout),
  ])].sort();
  const patch = await git(runner, worktree, ['diff', '--binary', '--no-renames', base]);
  const untrackedSections: string[] = [];
  for (const path of parseNul(untracked.stdout)) {
    const absolute = join(worktree, path);
    if (isPathInside(worktree, absolute)) {
      const section = await git(runner, worktree, [
        'diff', '--no-index', '--binary', '--no-renames', '/dev/null', path,
      ]);
      if (section.stdout.length > 0) {
        untrackedSections.push(section.stdout);
      }
    }
  }
  return {
    paths,
    patch: `${patch.stdout}${untrackedSections.join('')}\n`,
  };
}

function matchesAny(path: string, patterns: readonly string[]): boolean {
  const normalized = process.platform === 'win32' ? toPosix(path) : path;
  return patterns.some((pattern) => posix.matchesGlob(normalized, toPosix(pattern)));
}

function isAllowed(path: string, task: TaskSpec): boolean {
  return task.scope.allowed.length === 0 || matchesAny(path, task.scope.allowed);
}

function isProtected(path: string, task: TaskSpec): boolean {
  return matchesAny(path, task.scope.protected);
}

async function applyAllowedChanges(
  source: string,
  target: string,
  changed: readonly string[],
  task: TaskSpec,
): Promise<void> {
  for (const path of changed) {
    if (isProtected(path, task) || !isAllowed(path, task)) {
      continue;
    }
    const sourcePath = join(source, path);
    const targetPath = join(target, path);
    const info = await lstatOrNull(sourcePath);
    if (info === null) {
      await rm(targetPath, { recursive: true, force: true });
      continue;
    }
    await mkdir(dirname(targetPath), { recursive: true });
    await cp(sourcePath, targetPath, { recursive: true, force: true });
  }
}

async function writeLog(
  runDir: string,
  index: number,
  name: string,
  text: string,
): Promise<string> {
  const safe = name.replace(/[^A-Za-z0-9._-]+/g, '-');
  const path = join(runDir, 'verification', `${index + 1}-${safe}.log`);
  await writeFileAtomic(path, text);
  return path;
}

function featureCoverage(
  task: TaskSpec,
  changed: readonly string[],
  verifyResults: readonly VerifyResult[],
): Record<string, 'covered' | 'partial' | 'missing' | 'unknown'> {
  const passed = new Set(
    verifyResults
      .filter((result) => result.depth === 'automated' && result.passed)
      .map((result) => result.name),
  );
  const result: Record<string, 'covered' | 'partial' | 'missing' | 'unknown'> = {};
  for (const feature of task.featureMap) {
    const matched = changed.some((path) => matchesAny(path, feature.paths));
    if (!matched) {
      result[feature.feature] = 'missing';
    } else if (feature.verify.some((name) => passed.has(name))) {
      result[feature.feature] = 'covered';
    } else if (feature.verify.some((name) => task.verify.some((v) => v.name === name && v.depth === 'automated'))) {
      result[feature.feature] = 'partial';
    } else {
      result[feature.feature] = 'unknown';
    }
  }
  return result;
}

function featureReports(
  task: TaskSpec,
  coverage: Record<string, 'covered' | 'partial' | 'missing' | 'unknown'>,
): FeatureReport[] {
  return task.featureMap.map((feature) => ({
    feature: feature.feature,
    userPath: feature.userPath,
    paths: [...feature.paths],
    verify: [...feature.verify],
    evidence: [...feature.evidence],
    coverage: coverage[feature.feature] ?? 'unknown',
  }));
}

function declaredDepth(task: TaskSpec): RunSummary['declaredVerificationDepth'] {
  if (task.verify.some((verify) => verify.depth === 'automated')) {
    return 'automated';
  }
  if (task.verify.some((verify) => verify.depth === 'review')) {
    return 'review';
  }
  if (task.verify.some((verify) => verify.depth === 'manual')) {
    return 'manual';
  }
  return 'none';
}

const LOCKFILES = [
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lockb',
  'Cargo.lock',
  'go.sum',
  'poetry.lock',
  'uv.lock',
] as const;

const TOOL_COMMANDS = [
  ['git', '--version'],
  ['node', '--version'],
  ['pnpm', '--version'],
] as const;

async function environmentFingerprint(
  runner: CommandRunner,
  root: string,
  harnessCommand: string,
  task: TaskSpec,
  baseCommit: string,
  worktree: string,
  verifyWorktree: string,
): Promise<Record<string, string>> {
  const environment: Record<string, string> = {
    base: task.base,
    baseCommit,
    root,
    worktree,
    verifyWorktree,
    node: process.version,
    platform: process.platform,
    harnessCommandHash: digest(harnessCommand),
  };
  for (const lockfile of LOCKFILES) {
    try {
      environment[`lockfile:${lockfile}`] = digest(await readFile(join(worktree, lockfile)));
    } catch {
      // A project may use a different package manager or no lockfile.
    }
  }
  for (const [tool, ...args] of TOOL_COMMANDS) {
    try {
      const result = await runner(tool, args, {
        cwd: worktree,
        env: process.env,
        timeoutMs: 5_000,
        maxOutputBytes: 4_096,
      });
      environment[`tool:${tool}`] = result.exitCode === 0
        ? result.stdout.trim() || result.stderr.trim() || 'unknown'
        : 'unknown';
    } catch {
      environment[`tool:${tool}`] = 'unknown';
    }
  }
  return environment;
}

async function runSetup(
  runner: CommandRunner,
  commands: TaskSpec['setup'],
  cwd: string,
  timeoutMs: number,
): Promise<{ failed: boolean; text: string }> {
  const output: string[] = [];
  for (const setup of commands) {
    const result = await runShell(runner, setup.command, cwd, process.env, timeoutMs);
    output.push(`$ ${setup.command}\n${result.stdout}${result.stderr}`);
    if (result.exitCode !== 0) {
      return { failed: true, text: output.join('\n') };
    }
  }
  return { failed: false, text: output.join('\n') };
}

async function currentTrackedChanges(
  runner: CommandRunner,
  cwd: string,
  base: string,
): Promise<string[]> {
  const worktree = await git(runner, cwd, [
    'diff', '--name-only', '-z', '--no-renames', '--diff-filter=ACDMRT', base,
  ]);
  const index = await git(runner, cwd, [
    'diff', '--cached', '--name-only', '-z', '--no-renames',
    '--diff-filter=ACDMRT', base,
  ]);
  if (worktree.error !== undefined || index.error !== undefined) {
    throw new ConfigError(
      `cannot check setup changes: ${worktree.error ?? index.error}`,
      'eval.diff-failed',
    );
  }
  return [...new Set([
    ...parseNul(worktree.stdout),
    ...parseNul(index.stdout),
  ])].sort();
}

async function currentUntrackedChanges(
  runner: CommandRunner,
  cwd: string,
): Promise<string[]> {
  const result = await git(runner, cwd, [
    'ls-files', '--others', '--exclude-standard', '-z',
  ]);
  if (result.error !== undefined) {
    throw new ConfigError(`cannot check setup changes: ${result.error}`, 'eval.diff-failed');
  }
  return parseNul(result.stdout).sort();
}

async function currentSetupChanges(
  runner: CommandRunner,
  cwd: string,
  base: string,
): Promise<string[]> {
  const tracked = await currentTrackedChanges(runner, cwd, base);
  const untracked = await currentUntrackedChanges(runner, cwd);
  return [...new Set([...tracked, ...untracked])].sort();
}

function result(
  input: Omit<RecordedRun, 'validationFailed' | 'summary' | 'verificationStatus' | 'featureCoverage' | 'scopeViolations' | 'protectedChanges' | 'setupChanges' | 'environment' | 'diagnostics'> & {
    validationFailed?: boolean;
    summary: RunSummary;
    verificationStatus: RecordedRun['verificationStatus'];
    featureCoverage: RecordedRun['featureCoverage'];
    scopeViolations?: ScopeViolation[];
    protectedChanges?: string[];
    setupChanges?: string[];
    environment?: Record<string, string>;
    diagnostics?: Diagnostic[];
  },
): RecordedRun {
  return {
    ...input,
    validationFailed: input.validationFailed ?? false,
    scopeViolations: input.scopeViolations ?? [],
    protectedChanges: input.protectedChanges ?? [],
    setupChanges: input.setupChanges ?? [],
    environment: input.environment ?? {},
    diagnostics: input.diagnostics ?? [],
  };
}

/**
 * Record one authored task in a detached worktree. The harness owns execution;
 * DAB independently records setup, diff, verification, scope and feature
 * coverage. It does not apply or accept the task in the current project.
 */
export async function recordTaskRun(options: RecordRunOptions): Promise<RecordedRun> {
  const root = resolve(options.cwd);
  const runner = options.runner ?? runCommand;
  const now = options.now ?? (() => new Date());
  const authoredSuite = await loadTaskSuite(root, options.suiteId);
  const authoredTask = authoredSuite.tasks.find((item) => item.id === options.taskId);
  if (authoredTask === undefined) {
    throw new ConfigError(
      `eval task not found: ${options.taskId} in suite ${options.suiteId}`,
      'eval.task-missing',
    );
  }
  await loadProjectManifest(root);

  const ignored = await git(runner, root, ['check-ignore', '-q', RUNS_DIR]);
  if (ignored.exitCode !== 0) {
    throw new ConfigError(
      `${RUNS_DIR} is not gitignored`,
      'run.dab-not-ignored',
      { hint: 'Run dab normalize to add .dab/ to .gitignore before recording.' },
    );
  }
  const baseCheck = await git(runner, root, ['rev-parse', '--verify', `${authoredTask.base}^{commit}`]);
  if (baseCheck.error !== undefined) {
    throw new ConfigError(
      `cannot resolve task base ${authoredTask.base}: ${baseCheck.error}`,
      'eval.base-missing',
    );
  }
  const baseCommit = baseCheck.stdout.trim();
  const suitePath = taskSuiteRelativePath(options.suiteId);
  const suiteSource = await git(runner, root, ['show', `${baseCommit}:${suitePath}`]);
  if (suiteSource.error !== undefined) {
    throw new ConfigError(
      `task suite is not present at base ${authoredTask.base}: ${suitePath}`,
      'run.task-not-at-base',
      { hint: 'Commit the authored suite before recording a task.' },
    );
  }
  const suite = parseTaskSuite(suiteSource.stdout, options.suiteId, suitePath);
  const task = suite.tasks.find((item) => item.id === options.taskId);
  if (task === undefined) {
    throw new ConfigError(
      `eval task not found at base ${authoredTask.base}: ${options.taskId}`,
      'run.task-not-at-base',
    );
  }
  const prompt = await git(runner, root, ['show', `${baseCommit}:${task.prompt}`]);
  if (prompt.error !== undefined) {
    throw new ConfigError(
      `task prompt is not present at base ${authoredTask.base}: ${task.prompt}`,
      'run.task-not-at-base',
    );
  }
  if (suite.harness.entrypoint !== undefined) {
    const entrypoint = await git(runner, root, [
      'cat-file', '-e', `${baseCommit}:${suite.harness.entrypoint}`,
    ]);
    if (entrypoint.exitCode !== 0) {
      throw new ConfigError(
        `harness entrypoint is not present at base ${authoredTask.base}: ${suite.harness.entrypoint}`,
        'run.task-not-at-base',
      );
    }
  }

  const startedAt = timestamp(now);
  const id = runId(now);
  const runDir = join(root, RUNS_DIR, id);
  const worktree = join(runDir, 'worktree');
  const verifyWorktree = join(runDir, 'verify-worktree');
  await mkdir(runDir, { recursive: true });
  const taskFile = join(runDir, 'task.md');
  await writeFileAtomic(taskFile, prompt.stdout);
  const worktreeResult = await git(runner, root, [
    'worktree', 'add', '--detach', worktree, baseCommit,
  ]);
  if (worktreeResult.error !== undefined) {
    throw new ConfigError(
      `cannot create task worktree: ${worktreeResult.error}`,
      'eval.worktree-failed',
    );
  }
  const environment = await environmentFingerprint(
    runner,
    root,
    suite.harness.command,
    task,
    baseCommit,
    worktree,
    verifyWorktree,
  );
  const initialCoverage = Object.fromEntries(
    task.featureMap.map((feature) => [feature.feature, 'unknown']),
  ) as Record<string, 'unknown'>;
  const initialFeatures = featureReports(task, initialCoverage);
  const initialSummary = summarizeRun([], {
    startedAt,
    endedAt: timestamp(now),
    verificationDurationMs: 0,
    declaredVerificationDepth: declaredDepth(task),
    verificationStatus: 'unknown',
    featureCoverage: initialCoverage,
    setupChanges: [],
    evidence: [],
  });
  const initialRunJson = {
    version: RUN_RECORD_VERSION,
    runId: id,
    suiteId: suite.id,
    taskId: task.id,
    status: 'incomplete' as const,
    startedAt,
    endedAt: timestamp(now),
    base: task.base,
    baseCommit,
    environment,
    summary: initialSummary,
    verificationStatus: 'unknown' as const,
    featureCoverage: initialCoverage,
    features: initialFeatures,
    scopeViolations: [],
    protectedChanges: [],
    setupChanges: [],
    verifyWorktree: null,
    evidence: [],
    validationFailed: false,
    diagnostics: [],
  };
  await writeFileAtomic(join(runDir, 'run.json'), stableJson(initialRunJson));

  const setupText = await runSetup(runner, task.setup, worktree, task.timeoutMs);
  await writeFileAtomic(join(runDir, 'setup.log'), setupText.text);
  const taskSetupChanges = setupText.failed
    ? []
    : await currentSetupChanges(runner, worktree, baseCommit);
  if (setupText.failed || taskSetupChanges.length > 0) {
    const diagnostics: Diagnostic[] = [{
      code: setupText.failed ? 'eval.setup-failed' : 'eval.setup-changed-files',
      severity: 'error',
      message: setupText.failed
        ? 'task setup failed'
        : `task setup modified tracked or unignored untracked files: ${taskSetupChanges.join(', ')}`,
      file: 'setup.log',
    }];
    const summary = summarizeRun([], {
      startedAt,
      endedAt: timestamp(now),
      verificationDurationMs: 0,
      declaredVerificationDepth: declaredDepth(task),
      verificationStatus: 'unknown',
      featureCoverage: initialCoverage,
      setupChanges: taskSetupChanges,
      evidence: [],
    });
    const runJson = {
      ...initialRunJson,
      endedAt: timestamp(now),
      summary,
      setupChanges: taskSetupChanges,
      diagnostics,
    };
    await writeFileAtomic(join(runDir, 'run.json'), stableJson(runJson));
    return result({
      runId: id,
      runDir,
      status: 'incomplete',
      summary,
      verificationStatus: 'unknown',
      featureCoverage: initialCoverage,
      features: initialFeatures,
      setupChanges: taskSetupChanges,
      environment,
      diagnostics,
    });
  }

  const eventsPath = join(runDir, 'events.jsonl');
  await writeFileAtomic(eventsPath, '');
  const env = {
    ...process.env,
    DAB_RUN_ID: id,
    DAB_SUITE_ID: suite.id,
    DAB_TASK_ID: task.id,
    DAB_TASK_FILE: taskFile,
    DAB_EVENTS_FILE: eventsPath,
    DAB_RUN_DIR: runDir,
    DAB_WORKTREE: worktree,
  };
  const harness = await runShell(
    runner,
    suite.harness.command,
    worktree,
    env,
    task.timeoutMs,
  );
  await writeFileAtomic(join(runDir, 'stdout.log'), harness.stdout);
  await writeFileAtomic(join(runDir, 'stderr.log'), harness.stderr);

  const changes = await collectChanges(runner, worktree, baseCommit);
  await writeFileAtomic(join(runDir, 'diff.patch'), changes.patch);
  const dabScopeViolations: ScopeViolation[] = changes.paths
    .filter((path) => !isAllowed(path, task))
    .map((path) => ({ path, reason: `outside scope.allowed`, source: 'dab' }));
  const protectedChanges = changes.paths.filter((path) => isProtected(path, task));

  let events: RunEvent[] = [];
  const eventDiagnostics: Diagnostic[] = [];
  let eventInfo: Awaited<ReturnType<typeof lstatOrNull>> = null;
  let eventInfoUnreadable = false;
  try {
    eventInfo = await lstatOrNull(eventsPath);
  } catch (error) {
    eventInfoUnreadable = true;
    eventDiagnostics.push({
      code: 'eval.events-unreadable',
      severity: 'error',
      message: error instanceof Error ? error.message : String(error),
      file: 'events.jsonl',
    });
  }
  if (eventInfo?.isSymbolicLink()) {
    eventDiagnostics.push({
      code: 'eval.events-unreadable',
      severity: 'error',
      message: 'events.jsonl must be a regular file, not a symbolic link',
      file: 'events.jsonl',
    });
  } else if (!eventInfoUnreadable && eventInfo !== null && eventInfo.size > RUN_EVENTS_LIMIT_BYTES) {
    events = [];
    eventDiagnostics.push({
      code: 'eval.events-too-large',
      severity: 'error',
      message: `events.jsonl exceeds the ${RUN_EVENTS_LIMIT_BYTES}-byte limit`,
      file: 'events.jsonl',
    });
  } else if (!eventInfoUnreadable) {
    let eventsText = '';
    try {
      eventsText = await readTextFile(eventsPath, RUN_EVENTS_LIMIT_BYTES);
    } catch (error) {
      eventDiagnostics.push({
        code: 'eval.events-unreadable',
        severity: 'error',
        message: error instanceof Error ? error.message : String(error),
        file: 'events.jsonl',
      });
    }
    if (eventDiagnostics.length === 0) {
      const parsed = parseRunEvents(eventsText, {
        runId: id,
        taskId: task.id,
        allowedRoots: [worktree, runDir],
      });
      events = parsed.events;
      eventDiagnostics.push(...parsed.diagnostics);
    }
  }

  if (events.length === 0 && eventDiagnostics.length === 0) {
    eventDiagnostics.push({
      code: 'eval.events-missing',
      severity: 'error',
      message: 'harness did not write any events',
      file: 'events.jsonl',
    });
  }

  const scopeViolations = mergeScopeViolations(dabScopeViolations, events);

  const verifyResult = await recordVerification({
    runner,
    root,
    runDir,
    base: baseCommit,
    worktree,
    verifyWorktree,
    changes: changes.paths,
    task,
  });
  if (verifyResult.checkpointTree !== undefined) {
    environment.verifyCheckpointTree = verifyResult.checkpointTree;
  }
  const verifyWorktreePath = verifyResult.created ? verifyWorktree : undefined;
  const setupChanges = [...new Set([
    ...taskSetupChanges,
    ...verifyResult.setupChanges,
  ])].sort();
  const verificationStatus = protectedChanges.length > 0
    ? 'untrusted'
    : task.scope.protected.length === 0
      ? 'unknown'
      : verifyResult.results.some((item) => item.depth === 'automated' && !item.passed)
        ? 'failed'
        : verifyResult.results.some((item) => item.depth === 'automated')
          ? 'passed'
          : 'unknown';
  const coverage = featureCoverage(task, changes.paths, verifyResult.results);
  const features = featureReports(task, coverage);
  const timedOut = harness.timedOut || verifyResult.timedOut;
  const automated = verifyResult.results.filter((item) => item.depth === 'automated');
  const verifyFailed = automated.some((item) => !item.passed);
  const status: RecordedRun['status'] = eventDiagnostics.length > 0
    || setupChanges.length > 0
    || protectedChanges.length > 0
    || task.scope.protected.length === 0
    || automated.length === 0
    || timedOut
    ? 'incomplete'
    : harness.exitCode !== 0 || verifyFailed
      ? 'failed'
      : 'recorded';

  const evidence: EvidenceEntry[] = await Promise.all(
    verifyResult.results
      .filter((item): item is VerifyResult & { logPath: string } => item.logPath !== undefined)
      .map(async (item) => ({
        path: toPosix(relative(runDir, item.logPath)),
        sha256: digest(await readFile(item.logPath, 'utf8')),
        kind: 'verification',
        source: 'dab',
        trust: 'independent',
      })),
  );
  const summary = summarizeRun(events, {
    startedAt,
    endedAt: timestamp(now),
    verificationDurationMs: verifyResult.durationMs,
    declaredVerificationDepth: declaredDepth(task),
    verificationStatus,
    featureCoverage: coverage,
    scopeViolationPaths: scopeViolations,
    protectedChanges,
    setupChanges,
    evidence,
  });
  const diagnostics = [
    ...eventDiagnostics,
    ...(harness.timedOut ? [{
      code: 'eval.harness-timeout',
      severity: 'error' as const,
      message: 'harness timed out',
      file: 'stdout.log',
    }] : []),
    ...verifyResult.diagnostics,
  ];
  const validationFailed = eventDiagnostics.length > 0;
  const runJson = {
    version: RUN_RECORD_VERSION,
    runId: id,
    suiteId: suite.id,
    taskId: task.id,
    status,
    startedAt,
    endedAt: timestamp(now),
    base: task.base,
    baseCommit,
    environment,
    summary,
    verificationStatus,
    featureCoverage: coverage,
    features,
    scopeViolations,
    protectedChanges,
    setupChanges,
    verifyWorktree: verifyWorktreePath ?? null,
    evidence: summary.evidence,
    validationFailed,
    diagnostics,
  };
  await writeFileAtomic(join(runDir, 'run.json'), stableJson(runJson));
  await writeFileAtomic(join(runDir, 'evidence.json'), stableJson(summary.evidence));
  return result({
    runId: id,
    runDir,
    status,
    validationFailed,
    summary,
    verificationStatus,
    featureCoverage: coverage,
    features,
    scopeViolations,
    protectedChanges,
    setupChanges,
    ...(verifyWorktreePath === undefined ? {} : { verifyWorktree: verifyWorktreePath }),
    environment,
    diagnostics,
  });
}

async function recordVerification(input: {
  runner: CommandRunner;
  root: string;
  runDir: string;
  base: string;
  worktree: string;
  verifyWorktree: string;
  changes: string[];
  task: TaskSpec;
}): Promise<{
  created: boolean;
  results: VerifyResult[];
  durationMs: number;
  timedOut: boolean;
  setupChanges: string[];
  checkpointTree?: string;
  diagnostics: Diagnostic[];
}> {
  const created = await git(input.runner, input.root, [
    'worktree', 'add', '--detach', input.verifyWorktree, input.base,
  ]);
  if (created.error !== undefined) {
    return {
      created: false,
      results: [],
      durationMs: 0,
      timedOut: false,
      setupChanges: [],
      diagnostics: [{
        code: 'eval.verify-worktree-failed',
        severity: 'error',
        message: `cannot create verification worktree: ${created.error}`,
      }],
    };
  }
  await applyAllowedChanges(input.worktree, input.verifyWorktree, input.changes, input.task);
  const staged = await git(input.runner, input.verifyWorktree, ['add', '-A']);
  if (staged.error !== undefined) {
    return {
      created: true,
      results: [],
      durationMs: 0,
      timedOut: false,
      setupChanges: [],
      diagnostics: [{
        code: 'eval.verify-stage-failed',
        severity: 'error',
        message: `cannot stage allowed task changes for verification: ${staged.error}`,
      }],
    };
  }
  const checkpoint = await git(input.runner, input.verifyWorktree, ['write-tree']);
  if (checkpoint.error !== undefined) {
    return {
      created: true,
      results: [],
      durationMs: 0,
      timedOut: false,
      setupChanges: [],
      diagnostics: [{
        code: 'eval.verify-checkpoint-failed',
        severity: 'error',
        message: `cannot checkpoint allowed task changes: ${checkpoint.error}`,
      }],
    };
  }
  const checkpointTree = checkpoint.stdout.trim();
  const setup = await runSetup(input.runner, input.task.setup, input.verifyWorktree, input.task.timeoutMs);
  await writeFileAtomic(
    join(input.runDir, 'verification', 'setup.log'),
    setup.text,
  );
  if (setup.failed) {
    return {
      created: true,
      results: [],
      durationMs: 0,
      timedOut: false,
      setupChanges: [],
      checkpointTree,
      diagnostics: [{
        code: 'eval.verify-setup-failed',
        severity: 'error',
        message: 'verification setup failed',
      }],
    };
  }
  const tracked = await currentTrackedChanges(
    input.runner,
    input.verifyWorktree,
    checkpointTree,
  );
  const untracked = await currentUntrackedChanges(input.runner, input.verifyWorktree);
  const setupChanges = [...new Set([...tracked, ...untracked])].sort();
  if (setupChanges.length > 0) {
    return {
      created: true,
      results: [],
      durationMs: 0,
      timedOut: false,
      setupChanges,
      checkpointTree,
      diagnostics: [{
        code: 'eval.verify-setup-changed-files',
        severity: 'error',
        message: `verification setup modified tracked or unignored untracked files: ${setupChanges.join(', ')}`,
      }],
    };
  }

  const results: VerifyResult[] = [];
  let durationMs = 0;
  let timedOut = false;
  for (const [index, verify] of input.task.verify.entries()) {
    if (verify.depth !== 'automated') {
      results.push({ ...verify, passed: false, durationMs: 0 });
      continue;
    }
    const started = Date.now();
    const outcome = await runShell(
      input.runner,
      verify.command,
      input.verifyWorktree,
      process.env,
      input.task.timeoutMs,
    );
    const elapsed = Date.now() - started;
    durationMs += elapsed;
    timedOut ||= outcome.timedOut;
    const logPath = await writeLog(
      input.runDir,
      index,
      verify.name,
      `$ ${verify.command}\n${outcome.stdout}${outcome.stderr}`,
    );
    results.push({
      name: verify.name,
      command: verify.command,
      depth: verify.depth,
      passed: outcome.exitCode === 0 && !outcome.timedOut,
      exitCode: outcome.exitCode,
      durationMs: elapsed,
      logPath,
    });
  }
  return {
    created: true,
    results,
    durationMs,
    timedOut,
    setupChanges: [],
    checkpointTree,
    diagnostics: [],
  };
}

function stableJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}
