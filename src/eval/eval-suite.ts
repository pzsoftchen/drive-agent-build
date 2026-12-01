import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { ConfigError } from '../core/errors.ts';
import { lstatOrNull, readTextFile, writeFileAtomic } from '../core/fs-atomic.ts';
import type { Diagnostic } from '../core/diagnostics.ts';
import { loadProjectManifest } from '../model/project-manifest.ts';
import {
  RUN_RECORD_VERSION,
  type EvidenceEntry,
  type RunSummary,
  type ScopeViolation,
} from './events.ts';
import {
  FEATURE_EVIDENCE_TYPES,
  loadTaskSuite,
  type FeatureReport,
  type TaskSuite,
} from './suite.ts';

const RUNS_DIR = '.dab/runs';
const METRICS = [
  'durationMs',
  'attempts',
  'generationDurationMs',
  'verificationDurationMs',
  'harnessVerificationDurationMs',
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
  features?: FeatureReport[];
  scopeViolations?: ScopeViolation[];
  protectedChanges?: string[];
  setupChanges?: string[];
  evidence?: EvidenceEntry[];
  diagnostics?: Diagnostic[];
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
  features: FeatureReport[];
  scopeViolations: ScopeViolation[];
  protectedChanges: string[];
  setupChanges: string[];
  evidence?: EvidenceEntry[];
  diagnostics?: Diagnostic[];
}

function recordError(
  message: string,
  code = 'eval.run-invalid',
  hint = 'Fix the run record or rerun dab run --record.',
): ConfigError {
  return new ConfigError(message, code, { hint });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNumberOrUnknown(value: unknown): value is number | 'unknown' {
  return value === 'unknown'
    || (typeof value === 'number' && Number.isFinite(value));
}

function isBooleanOrUnknown(value: unknown): value is boolean | 'unknown' {
  return value === 'unknown' || typeof value === 'boolean';
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isNonEmptyStringArray(value: unknown): value is string[] {
  return Array.isArray(value)
    && value.length > 0
    && value.every((item) => typeof item === 'string' && item.length > 0);
}

function isFeatureEvidence(value: unknown): value is FeatureReport['evidence'][number] {
  return typeof value === 'string'
    && (FEATURE_EVIDENCE_TYPES as readonly string[]).includes(value);
}

function isCoverage(value: unknown): value is RunSummary['featureCoverage'][string] {
  return value === 'covered'
    || value === 'partial'
    || value === 'missing'
    || value === 'unknown';
}

function sameStringMap(left: Record<string, string>, right: Record<string, string>): boolean {
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  return leftKeys.length === rightKeys.length
    && leftKeys.every((key, index) => key === rightKeys[index] && left[key] === right[key]);
}

function isFeatureCoverage(value: unknown): value is RunSummary['featureCoverage'] {
  return isRecord(value) && Object.values(value).every(isCoverage);
}

function isScopeViolation(value: unknown): value is ScopeViolation {
  return isRecord(value)
    && typeof value.path === 'string'
    && typeof value.reason === 'string'
    && (value.source === 'dab' || value.source === 'harness');
}

function isEvidenceEntry(value: unknown): value is EvidenceEntry {
  return isRecord(value)
    && typeof value.path === 'string'
    && typeof value.sha256 === 'string'
    && typeof value.kind === 'string'
    && (value.source === 'harness' || value.source === 'dab')
    && (value.trust === 'self-reported' || value.trust === 'independent');
}

function isFeatureReport(value: unknown): value is FeatureReport {
  return isRecord(value)
    && typeof value.feature === 'string'
    && value.feature.length > 0
    && typeof value.userPath === 'string'
    && value.userPath.trim().length > 0
    && isNonEmptyStringArray(value.paths)
    && isNonEmptyStringArray(value.verify)
    && isNonEmptyStringArray(value.evidence)
    && value.evidence.every(isFeatureEvidence)
    && isCoverage(value.coverage);
}

function isDiagnostic(value: unknown): value is Diagnostic {
  return isRecord(value)
    && typeof value.code === 'string'
    && typeof value.message === 'string'
    && ['error', 'warning', 'info'].includes(String(value.severity))
    && (value.file === undefined || typeof value.file === 'string')
    && (value.line === undefined || typeof value.line === 'number')
    && (value.hint === undefined || typeof value.hint === 'string');
}

function isRunSummary(value: unknown): value is RunSummary {
  if (!isRecord(value)
    || typeof value.attempts !== 'number'
    || typeof value.durationMs !== 'number'
    || !isNumberOrUnknown(value.generationDurationMs)
    || typeof value.verificationDurationMs !== 'number'
    || !isNumberOrUnknown(value.harnessVerificationDurationMs)
    || !isNumberOrUnknown(value.generationTokens)
    || !isNumberOrUnknown(value.verificationTokens)
    || !isNumberOrUnknown(value.generationCostUsd)
    || !isNumberOrUnknown(value.verificationCostUsd)
    || typeof value.toolCalls !== 'number'
    || typeof value.deniedPermissions !== 'number'
    || typeof value.interventions !== 'number'
    || typeof value.scopeViolations !== 'number'
    || !Array.isArray(value.scopeViolationPaths)
    || !value.scopeViolationPaths.every(isScopeViolation)
    || value.scopeViolations !== value.scopeViolationPaths.length
    || !isStringArray(value.protectedChanges)
    || !isStringArray(value.setupChanges)
    || !['automated', 'manual', 'review', 'none'].includes(String(value.declaredVerificationDepth))
    || !['passed', 'failed', 'unknown', 'untrusted'].includes(String(value.verificationStatus))
    || !isFeatureCoverage(value.featureCoverage)
    || !isBooleanOrUnknown(value.revert)
    || !isNumberOrUnknown(value.followupFixes)
    || !Array.isArray(value.evidence)
    || !value.evidence.every(isEvidenceEntry)) {
    return false;
  }
  return true;
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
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
  if (!isRecord(parsed)) {
    throw recordError(`invalid run record ${file}`);
  }
  if (parsed.version !== RUN_RECORD_VERSION) {
    throw recordError(
      `unsupported run record version in ${file}: ${String(parsed.version)}`,
      'eval.run-version-unsupported',
      'Rerun dab run --record to create a current run record.',
    );
  }
  if (typeof parsed.runId !== 'string'
    || typeof parsed.suiteId !== 'string'
    || typeof parsed.taskId !== 'string'
    || !['recorded', 'failed', 'incomplete'].includes(String(parsed.status))
    || !isIsoDate(parsed.endedAt)
    || !isRunSummary(parsed.summary)
    || !isFeatureCoverage(parsed.featureCoverage)
    || !Array.isArray(parsed.scopeViolations)
    || !parsed.scopeViolations.every(isScopeViolation)
    || !isStringArray(parsed.protectedChanges)
    || !isStringArray(parsed.setupChanges)
    || !Array.isArray(parsed.features)
    || !parsed.features.every(isFeatureReport)
    || (parsed.diagnostics !== undefined
      && (!Array.isArray(parsed.diagnostics) || !parsed.diagnostics.every(isDiagnostic)))
    || (parsed.evidence !== undefined
      && (!Array.isArray(parsed.evidence) || !parsed.evidence.every(isEvidenceEntry)))
    || !['passed', 'failed', 'unknown', 'untrusted'].includes(String(parsed.verificationStatus))) {
    throw recordError(`invalid run record ${file}`);
  }
  const summary = parsed.summary as RunSummary;
  const features = parsed.features as FeatureReport[];
  const featureCoverage = parsed.featureCoverage as RunSummary['featureCoverage'];
  const featureNames = features.map((feature) => feature.feature);
  const coverageNames = Object.keys(featureCoverage);
  if (features.length === 0
    || new Set(featureNames).size !== featureNames.length
    || featureNames.length !== coverageNames.length
    || coverageNames.some((name) => !featureNames.includes(name))
    || !features.every((feature) => featureCoverage[feature.feature] === feature.coverage)
    || !sameStringMap(summary.featureCoverage, featureCoverage)
    || summary.verificationStatus !== parsed.verificationStatus
    || JSON.stringify(summary.setupChanges) !== JSON.stringify(parsed.setupChanges)
    || JSON.stringify(summary.protectedChanges) !== JSON.stringify(parsed.protectedChanges)
    || JSON.stringify(summary.scopeViolationPaths) !== JSON.stringify(parsed.scopeViolations)) {
    throw recordError(`invalid run record ${file}`);
  }
  const record = parsed as Record<string, unknown>;
  if (!Array.isArray(record.evidence)) {
    record.evidence = summary.evidence;
  }
  if (JSON.stringify(record.evidence) !== JSON.stringify(summary.evidence)) {
    throw recordError(`invalid run record ${file}`);
  }
  return record as unknown as RunRecord;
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
    reasons.push('setup changed tracked or unignored untracked files');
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
    || !isIsoDate(parsed.generatedAt)
    || !Array.isArray(parsed.tasks)
    || !parsed.tasks.every((task) =>
      isRecord(task) && typeof task.taskId === 'string' && isRunSummary(task.summary))) {
    throw baselineError(`invalid baseline ${file}`, 'eval.baseline-invalid');
  }
  const taskIds = new Set<string>();
  for (const task of parsed.tasks as Array<{ taskId: string }>) {
    if (taskIds.has(task.taskId)) {
      throw baselineError(
        `baseline contains duplicate task: ${task.taskId}`,
        'eval.baseline-invalid',
      );
    }
    taskIds.add(task.taskId);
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
  await loadProjectManifest(input.root);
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
      features: record.features,
      scopeViolations: record.scopeViolations,
      protectedChanges: record.protectedChanges,
      setupChanges: record.setupChanges,
      ...(record.evidence === undefined ? {} : { evidence: record.evidence }),
      ...(record.diagnostics === undefined ? {} : { diagnostics: record.diagnostics }),
      ...(complete.complete ? {} : {
        incompleteReasons: [...new Set([
          ...complete.reasons,
          ...(record.diagnostics ?? [])
            .filter((item) => item.severity === 'error')
            .map((item) => item.message),
        ])],
      }),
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
