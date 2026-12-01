import { resolve } from 'node:path';
import { z } from 'zod';
import type { Diagnostic } from '../core/diagnostics.ts';
import { isPathInside } from '../core/paths.ts';

export const RUN_RECORD_VERSION = 2;

export const RUN_EVENT_TYPES = [
  'attempt_start', 'attempt_end', 'tool', 'budget', 'intervention',
  'evidence', 'scope_violation', 'revert', 'followup',
] as const;

export type RunEventType = (typeof RUN_EVENT_TYPES)[number];

const nonEmpty = z.string().min(1);
const timestamp = z.string().refine(
  (value) => !Number.isNaN(Date.parse(value)),
  { message: 'must be an ISO date-time' },
);

const base = {
  schemaVersion: z.literal(1),
  runId: nonEmpty,
  taskId: nonEmpty,
  at: timestamp,
};

const attemptStart = z.object({
  ...base,
  event: z.literal('attempt_start'),
  attemptId: nonEmpty,
  index: z.number().int().nonnegative(),
  model: nonEmpty,
  harness: nonEmpty,
}).strict();

const attemptEnd = z.object({
  ...base,
  event: z.literal('attempt_end'),
  attemptId: nonEmpty,
  status: z.enum(['passed', 'failed', 'aborted']),
}).strict();

const tool = z.object({
  ...base,
  event: z.literal('tool'),
  attemptId: nonEmpty,
  tool: nonEmpty,
  status: z.enum(['passed', 'failed', 'aborted']),
  permission: z.enum(['allowed', 'denied', 'not-required']),
  durationMs: z.number().nonnegative().optional(),
  inputHash: z.string().optional(),
  outputHash: z.string().optional(),
}).strict();

const budget = z.object({
  ...base,
  event: z.literal('budget'),
  attemptId: nonEmpty,
  phase: z.enum(['generation', 'verification']),
  durationMs: z.number().nonnegative(),
  tokens: z.number().nonnegative().optional(),
  costUsd: z.number().nonnegative().optional(),
}).strict();

const intervention = z.object({
  ...base,
  event: z.literal('intervention'),
  kind: nonEmpty,
  reason: nonEmpty,
}).strict();

const evidence = z.object({
  ...base,
  event: z.literal('evidence'),
  kind: nonEmpty,
  path: nonEmpty,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  source: z.enum(['harness', 'dab']),
  trust: z.enum(['self-reported', 'independent']),
}).strict();

const scopeViolation = z.object({
  ...base,
  event: z.literal('scope_violation'),
  path: nonEmpty,
  reason: nonEmpty,
}).strict();

const revert = z.object({
  ...base,
  event: z.literal('revert'),
  reason: nonEmpty,
}).strict();

const followup = z.object({
  ...base,
  event: z.literal('followup'),
  count: z.number().int().positive(),
  reason: nonEmpty,
}).strict();

export const RunEventSchema = z.discriminatedUnion('event', [
  attemptStart,
  attemptEnd,
  tool,
  budget,
  intervention,
  evidence,
  scopeViolation,
  revert,
  followup,
]);

export type RunEvent = z.infer<typeof RunEventSchema>;

export interface RunEventValidation {
  events: RunEvent[];
  diagnostics: Diagnostic[];
}

export interface RunEventMeta {
  runId: string;
  taskId: string;
  allowedRoots?: string[];
}

function diagnostic(
  code: string,
  message: string,
  line: number,
): Diagnostic {
  return {
    code,
    severity: 'error',
    message,
    file: 'events.jsonl',
    line,
  };
}

function evidencePathAllowed(path: string, roots: readonly string[]): boolean {
  return roots.some((root) => isPathInside(root, resolve(root, path)));
}

/**
 * Parse and validate the harness JSONL contract. Expected event errors become
 * diagnostics; callers decide the command exit code. An invalid line does not
 * prevent later lines from being checked.
 */
export function parseRunEvents(text: string, meta: RunEventMeta): RunEventValidation {
  const events: RunEvent[] = [];
  const diagnostics: Diagnostic[] = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const attempts = new Set<string>();
  const ended = new Set<string>();

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index] ?? '';
    if (raw.trim().length === 0) {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      diagnostics.push(diagnostic(
        'eval.event-invalid',
        `invalid JSON event: ${error instanceof Error ? error.message : String(error)}`,
        index + 1,
      ));
      continue;
    }
    const validated = RunEventSchema.safeParse(parsed);
    if (!validated.success) {
      diagnostics.push(diagnostic(
        'eval.event-invalid',
        `invalid event: ${validated.error.issues.map((issue) => issue.message).join('; ')}`,
        index + 1,
      ));
      continue;
    }
    const event = validated.data;
    if (event.runId !== meta.runId || event.taskId !== meta.taskId) {
      diagnostics.push(diagnostic(
        'eval.event-meta',
        `event belongs to ${event.runId}/${event.taskId}, expected ${meta.runId}/${meta.taskId}`,
        index + 1,
      ));
      continue;
    }
    if (event.event === 'evidence'
      && (event.source !== 'harness' || event.trust !== 'self-reported')) {
      diagnostics.push(diagnostic(
        'eval.evidence-trust',
        'harness evidence must use source "harness" and trust "self-reported"',
        index + 1,
      ));
      continue;
    }
    if (event.event === 'evidence' && meta.allowedRoots !== undefined
      && !evidencePathAllowed(event.path, meta.allowedRoots)) {
      diagnostics.push(diagnostic(
        'eval.evidence-path',
        `evidence path escapes the allowed roots: ${event.path}`,
        index + 1,
      ));
      continue;
    }
    if (event.event === 'attempt_start') {
      if (attempts.has(event.attemptId)) {
        diagnostics.push(diagnostic(
          'eval.attempt-duplicate',
          `duplicate attempt id: ${event.attemptId}`,
          index + 1,
        ));
        continue;
      }
      attempts.add(event.attemptId);
    }
    if (event.event === 'attempt_end') {
      if (!attempts.has(event.attemptId)) {
        diagnostics.push(diagnostic(
          'eval.attempt-unmatched',
          `attempt end without start: ${event.attemptId}`,
          index + 1,
        ));
        continue;
      }
      if (ended.has(event.attemptId)) {
        diagnostics.push(diagnostic(
          'eval.attempt-duplicate-end',
          `duplicate attempt end: ${event.attemptId}`,
          index + 1,
        ));
        continue;
      }
      ended.add(event.attemptId);
    }
    events.push(event);
  }

  for (const attemptId of attempts) {
    if (!ended.has(attemptId)) {
      diagnostics.push(diagnostic(
        'eval.attempt-unclosed',
        `attempt has no end event: ${attemptId}`,
        1,
      ));
    }
  }
  return { events, diagnostics };
}

export interface EvidenceEntry {
  path: string;
  sha256: string;
  kind: string;
  source: 'harness' | 'dab';
  trust: 'self-reported' | 'independent';
}

export interface ScopeViolation {
  path: string;
  reason: string;
  source: 'dab' | 'harness';
}

export interface RunSummary {
  attempts: number;
  durationMs: number;
  generationDurationMs: number | 'unknown';
  verificationDurationMs: number;
  harnessVerificationDurationMs: number | 'unknown';
  generationTokens: number | 'unknown';
  verificationTokens: number | 'unknown';
  generationCostUsd: number | 'unknown';
  verificationCostUsd: number | 'unknown';
  toolCalls: number;
  deniedPermissions: number;
  interventions: number;
  scopeViolations: number;
  scopeViolationPaths: ScopeViolation[];
  protectedChanges: string[];
  setupChanges: string[];
  declaredVerificationDepth: 'automated' | 'manual' | 'review' | 'none';
  verificationStatus: 'passed' | 'failed' | 'unknown' | 'untrusted';
  featureCoverage: Record<string, 'covered' | 'partial' | 'missing' | 'unknown'>;
  revert: boolean | 'unknown';
  followupFixes: number | 'unknown';
  evidence: EvidenceEntry[];
}

export interface SummaryInput {
  startedAt: string;
  endedAt: string;
  verificationDurationMs: number;
  declaredVerificationDepth: RunSummary['declaredVerificationDepth'];
  verificationStatus: RunSummary['verificationStatus'];
  featureCoverage: RunSummary['featureCoverage'];
  scopeViolationPaths?: ScopeViolation[];
  protectedChanges?: string[];
  setupChanges?: string[];
  evidence?: EvidenceEntry[];
}

function sumBudget(
  events: readonly RunEvent[],
  phase: 'generation' | 'verification',
  field: 'durationMs' | 'tokens' | 'costUsd',
): number | 'unknown' {
  const budgets = events.filter(
    (event): event is Extract<RunEvent, { event: 'budget' }> =>
      event.event === 'budget' && event.phase === phase,
  );
  if (budgets.length === 0) {
    return 'unknown';
  }
  const values = budgets.map((event) => event[field]);
  if (values.some((value) => value === undefined)) {
    return 'unknown';
  }
  return (values as number[]).reduce((total, value) => total + value, 0);
}

export function mergeScopeViolations(
  reported: readonly ScopeViolation[],
  events: readonly RunEvent[],
): ScopeViolation[] {
  const byPath = new Map<string, ScopeViolation>();
  for (const event of events) {
    if (event.event === 'scope_violation') {
      byPath.set(event.path, {
        path: event.path,
        reason: event.reason,
        source: 'harness',
      });
    }
  }
  for (const violation of reported) {
    byPath.set(violation.path, violation);
  }
  return [...byPath.values()].sort((left, right) =>
    left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
}

export function summarizeRun(
  events: readonly RunEvent[],
  input: SummaryInput,
): RunSummary {
  const eventEvidence = events
    .filter((event): event is Extract<RunEvent, { event: 'evidence' }> =>
      event.event === 'evidence')
    .map((event) => ({
      path: event.path,
      sha256: event.sha256,
      kind: event.kind,
      source: event.source,
      trust: event.trust,
    }));
  const evidence = [...(input.evidence ?? []), ...eventEvidence];
  const scopeViolationPaths = mergeScopeViolations(
    input.scopeViolationPaths ?? [],
    events,
  );
  const revertEvents = events.filter((event) => event.event === 'revert');
  const followupEvents = events.filter(
    (event): event is Extract<RunEvent, { event: 'followup' }> =>
      event.event === 'followup',
  );
  return {
    attempts: events.filter((event) => event.event === 'attempt_start').length,
    durationMs: Math.max(0, Date.parse(input.endedAt) - Date.parse(input.startedAt)),
    generationDurationMs: sumBudget(events, 'generation', 'durationMs'),
    verificationDurationMs: input.verificationDurationMs,
    harnessVerificationDurationMs: sumBudget(events, 'verification', 'durationMs'),
    generationTokens: sumBudget(events, 'generation', 'tokens'),
    verificationTokens: sumBudget(events, 'verification', 'tokens'),
    generationCostUsd: sumBudget(events, 'generation', 'costUsd'),
    verificationCostUsd: sumBudget(events, 'verification', 'costUsd'),
    toolCalls: events.filter((event) => event.event === 'tool').length,
    deniedPermissions: events.filter(
      (event) => event.event === 'tool' && event.permission === 'denied',
    ).length,
    interventions: events.filter((event) => event.event === 'intervention').length,
    scopeViolations: scopeViolationPaths.length,
    scopeViolationPaths,
    protectedChanges: [...(input.protectedChanges ?? [])],
    setupChanges: [...(input.setupChanges ?? [])],
    declaredVerificationDepth: input.declaredVerificationDepth,
    verificationStatus: input.verificationStatus,
    featureCoverage: { ...input.featureCoverage },
    revert: revertEvents.length === 0 ? 'unknown' : true,
    followupFixes: followupEvents.length === 0
      ? 'unknown'
      : followupEvents.reduce((total, event) => total + event.count, 0),
    evidence,
  };
}
