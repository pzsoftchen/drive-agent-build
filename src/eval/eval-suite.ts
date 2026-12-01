import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { ConfigError } from '../core/errors.ts';
import { lstatOrNull, readTextFile, writeFileAtomic } from '../core/fs-atomic.ts';
import type { Diagnostic } from '../core/diagnostics.ts';
import type { EvidenceEntry, RunSummary, ScopeViolation } from './events.ts';
import { loadTaskSuite, type TaskSuite } from './suite.ts';

const RUNS_DIR = '.dab/runs';
const METRICS = [
  'durationMs',
  'attempts',
  'generationDurationMs',
  'verificationDurationMs',
  'generationTokens',
  'verificationTokens',
  'generationCostUsd',
  'verificationCostUsd',
  'toolCalls',
  'deniedPermissions',
  'interventions',
  'scopeViolations',
  'revert',
  'followupFixes',
] as const;

export interface BaselineFile {
  version: 1;
  suiteId: string;
  generatedAt: string;
  tasks: Array<{ taskId: string; summary: RunSummary }>;
}

export interface EvaluatedTask {
  taskId: string;
  latestRunId?: string;
  status: 'complete' | 'incomplete' | 'missing';
  summary?: RunSummary;
  verificationStatus?: 'passed' | 'failed' | 'unknown' | 'untrusted';
  featureCoverage?: Record<string, 'covered' | 'partial' | 'missing' | 'unknown'>;
  scopeViolations?: ScopeViolation[];
  protectedChanges?: string[];
  evidence?: EvidenceEntry[];
  incompleteReasons?: string[];
  deltas?: Record<string, { current: unknown; baseline: unknown; delta: unknown }>;
}

export interface EvidenceReport {
  suiteId: string;
  generatedAt: string;
  tasks: EvaluatedTask[];
  baseline?: BaselineFile;
  incomplete: string[];
}

interface RunRecord {
  runId: string;
  suiteId: string;
  taskId: string;
  status: 'recorded' | 'failed' | 'incomplete';
  endedAt: string;
  summary: RunSummary;
  verificationStatus: 'passed' | 'failed' | 'unknown' | 'untrusted';
  featureCoverage: Record<string, 'covered' | 'partial' | 'missing' | 'unknown'>;
  scopeViolations: ScopeViolation[];
  protectedChanges: string[];
  setupChanges: string[];
  evidence?: EvidenceEntry[];
}

function recordError(message: string, code = 'eval.run-invalid'): ConfigError {
  return new ConfigError(message, code, {
    hint: 'Fix the run record or rerun dab run --record.',
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readRecord(file: string): Promise<RunRecord | undefined> {
  if ((await lstatOrNull(file)) === null) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readTextFile(file));
  } catch (error) {
    throw recordError(`invalid run record ${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isRecord(parsed)
    || typeof parsed.runId !== 'string'
    || typeof parsed.suiteId !== 'string'
    || typeof parsed.taskId !== 'string'
    || !['recorded', 'failed', 'incomplete'].includes(String(parsed.status))
    || typeof parsed.endedAt !== 'string'
    || !isRecord(parsed.summary)
    || !isRecord(parsed.featureCoverage)
    || !Array.isArray(parsed.scopeViolations)
    || !Array.isArray(parsed.protectedChanges)
    || !Array.isArray(parsed.setupChanges)
    || !['passed', 'failed', 'unknown', 'untrusted'].includes(String(parsed.verificationStatus))) {
    throw recordError(`invalid run record ${file}`);
  }
  return parsed as unknown as RunRecord;
}

async function latestRuns(root: string, suiteId: string): Promise<Map<string, RunRecord>> {
  const runs = join(root, RUNS_DIR);
  if ((await lstatOrNull(runs)) === null) {
    return new Map();
  }
  const entries = await readdir(runs, { withFileTypes: true });
  const latest = new Map<string, RunRecord>();
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    const record = await readRecord(join(runs, entry.name, 'run.json'));
    if (record === undefined || record.suiteId !== suiteId) {
      continue;
    }
    const current = latest.get(record.taskId);
    if (current === undefined
      || record.endedAt > current.endedAt
      || (record.endedAt === current.endedAt && record.runId > current.runId)) {
      latest.set(record.taskId, record);
    }
  }
  return latest;
}

function isComplete(record: RunRecord): { complete: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (record.status !== 'recorded') {
    reasons.push(`run status is ${record.status}`);
  }
  if (record.verificationStatus !== 'passed') {
    reasons.push(`verification is ${record.verificationStatus}`);
  }
  if (record.scopeViolations.length > 0) {
    reasons.push('scope violations remain');
  }
  if (record.protectedChanges.length > 0) {
    reasons.push('protected files changed');
  }
  if (record.setupChanges.length > 0) {
    reasons.push('setup changed tracked files');
  }
  const coverage = Object.values(record.featureCoverage);
  if (coverage.length === 0 || coverage.some((value) => value !== 'covered')) {
    reasons.push('feature coverage is incomplete');
  }
  return { complete: reasons.length === 0, reasons };
}

function delta(current: unknown, baseline: unknown): unknown {
  return typeof current === 'number' && typeof baseline === 'number'
    ? current - baseline
    : 'unknown';
}

function taskDeltas(
  record: RunRecord,
  baseline: RunSummary,
): Record<string, { current: unknown; baseline: unknown; delta: unknown }> {
  const output: Record<string, { current: unknown; baseline: unknown; delta: unknown }> = {};
  for (const metric of METRICS) {
    const current = record.summary[metric];
    const previous = baseline[metric];
    output[metric] = {
      current: current ?? 'unknown',
      baseline: previous ?? 'unknown',
      delta: delta(current, previous),
    };
  }
  return output;
}

function baselineError(message: string, code: string): ConfigError {
  return new ConfigError(message, code, {
    hint: 'Create or update the committed evals/baselines/<suite>.json file.',
  });
}

async function loadBaseline(root: string, suite: TaskSuite): Promise<BaselineFile | undefined> {
  const file = join(root, 'evals', 'baselines', `${suite.id}.json`);
  if ((await lstatOrNull(file)) === null) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readTextFile(file));
  } catch (error) {
    throw baselineError(
      `invalid baseline ${file}: ${error instanceof Error ? error.message : String(error)}`,
      'eval.baseline-invalid',
    );
  }
  if (!isRecord(parsed)
    || parsed.version !== 1
    || parsed.suiteId !== suite.id
    || typeof parsed.generatedAt !== 'string'
    || !Array.isArray(parsed.tasks)
    || !parsed.tasks.every((task) => isRecord(task) && typeof task.taskId === 'string' && isRecord(task.summary))) {
    throw baselineError(`invalid baseline ${file}`, 'eval.baseline-invalid');
  }
  return parsed as unknown as BaselineFile;
}

function stableJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export async function evaluateSuite(input: {
  root: string;
  suiteId: string;
  compare?: 'baseline';
  writeBaseline?: boolean;
  now?: () => Date;
}): Promise<{ report: EvidenceReport; diagnostics: Diagnostic[] }> {
  const suite = await loadTaskSuite(input.root, input.suiteId);
  const latest = await latestRuns(input.root, suite.id);
  const baseline = input.compare === 'baseline'
    ? await loadBaseline(input.root, suite)
    : undefined;
  if (input.compare === 'baseline' && baseline === undefined) {
    throw baselineError(
      `baseline not found: evals/baselines/${suite.id}.json`,
      'eval.baseline-missing',
    );
  }
  if (input.compare === 'baseline' && input.writeBaseline === true && baseline === undefined) {
    throw baselineError(
      `baseline must exist before --compare and --write-baseline: evals/baselines/${suite.id}.json`,
      'eval.baseline-missing',
    );
  }
  const baselineTasks = new Map(baseline?.tasks.map((task) => [task.taskId, task.summary]));
  if (input.compare === 'baseline') {
    for (const task of suite.tasks) {
      if (!baselineTasks.has(task.id)) {
        throw baselineError(
          `baseline has no task: ${task.id}`,
          'eval.baseline-task-missing',
        );
      }
    }
  }

  const tasks: EvaluatedTask[] = suite.tasks.map((task) => {
    const record = latest.get(task.id);
    if (record === undefined) {
      return { taskId: task.id, status: 'missing', incompleteReasons: ['no run record'] };
    }
    const complete = isComplete(record);
    const evaluated: EvaluatedTask = {
      taskId: task.id,
      latestRunId: record.runId,
      status: complete.complete ? 'complete' : 'incomplete',
      summary: record.summary,
      verificationStatus: record.verificationStatus,
      featureCoverage: record.featureCoverage,
      scopeViolations: record.scopeViolations,
      protectedChanges: record.protectedChanges,
      ...(record.evidence === undefined ? {} : { evidence: record.evidence }),
      ...(complete.complete ? {} : { incompleteReasons: complete.reasons }),
    };
    if (input.compare === 'baseline') {
      const baselineSummary = baselineTasks.get(task.id);
      if (baselineSummary !== undefined) {
        evaluated.deltas = taskDeltas(record, baselineSummary);
      }
    }
    return evaluated;
  });
  const incomplete = tasks
    .filter((task) => task.status !== 'complete')
    .map((task) => task.taskId);
  const report: EvidenceReport = {
    suiteId: suite.id,
    generatedAt: (input.now ?? (() => new Date()))().toISOString(),
    tasks,
    ...(baseline === undefined ? {} : { baseline }),
    incomplete,
  };

  if (input.writeBaseline === true) {
    if (incomplete.length > 0) {
      throw new ConfigError(
        `cannot write baseline while tasks are incomplete: ${incomplete.join(', ')}`,
        'eval.baseline-incomplete',
      );
    }
    const file = join(input.root, 'evals', 'baselines', `${suite.id}.json`);
    const next: BaselineFile = {
      version: 1,
      suiteId: suite.id,
      generatedAt: report.generatedAt,
      tasks: tasks.map((task) => ({
        taskId: task.taskId,
        summary: task.summary as RunSummary,
      })),
    };
    await writeFileAtomic(file, stableJson(next));
  }
  return { report, diagnostics: [] };
}
