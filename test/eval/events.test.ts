import { describe, expect, it } from 'vitest';
import {
  parseRunEvents,
  summarizeRun,
  type RunEvent,
} from '../../src/eval/events.ts';

const META = { runId: 'run-1', taskId: 'task-1' };

function event<T extends Record<string, unknown>>(value: T): T & {
  schemaVersion: 1;
  runId: string;
  taskId: string;
  at: string;
} {
  return {
    schemaVersion: 1,
    runId: META.runId,
    taskId: META.taskId,
    at: '2026-11-30T00:00:00.000Z',
    ...value,
  } as T & {
    schemaVersion: 1;
    runId: string;
    taskId: string;
    at: string;
  };
}

function jsonl(events: Array<Record<string, unknown>>): string {
  return `${events.map((item) => JSON.stringify(item)).join('\n')}\n`;
}

describe('parseRunEvents', () => {
  it('accepts a complete attempt/tool/budget/evidence event stream', () => {
    const result = parseRunEvents(jsonl([
      event({ event: 'attempt_start', attemptId: 'a1', index: 0, model: 'm', harness: 'h' }),
      event({ event: 'tool', attemptId: 'a1', tool: 'edit', status: 'passed', permission: 'allowed' }),
      event({ event: 'budget', attemptId: 'a1', phase: 'generation', durationMs: 100, tokens: 10 }),
      event({ event: 'evidence', kind: 'diff', path: 'src/app.ts', sha256: 'a'.repeat(64), source: 'harness', trust: 'self-reported' }),
      event({ event: 'attempt_end', attemptId: 'a1', status: 'passed' }),
    ]), META);

    expect(result.diagnostics).toEqual([]);
    expect(result.events).toHaveLength(5);
  });

  it('rejects harness evidence that claims DAB or independent trust', () => {
    const result = parseRunEvents(jsonl([
      event({
        event: 'evidence',
        kind: 'diff',
        path: 'src/app.ts',
        sha256: 'a'.repeat(64),
        source: 'dab',
        trust: 'independent',
      }),
    ]), META);

    expect(result.events).toEqual([]);
    expect(result.diagnostics.map((item) => item.code)).toContain('eval.evidence-trust');
  });

  it('rejects an unknown event type', () => {
    const result = parseRunEvents(jsonl([
      event({ event: 'unknown', attemptId: 'a1' }),
    ]), META);

    expect(result.events).toEqual([]);
    expect(result.diagnostics[0]?.code).toBe('eval.event-invalid');
  });

  it('rejects duplicate and unmatched attempt ids', () => {
    const result = parseRunEvents(jsonl([
      event({ event: 'attempt_start', attemptId: 'a1', index: 0, model: 'm', harness: 'h' }),
      event({ event: 'attempt_start', attemptId: 'a1', index: 1, model: 'm', harness: 'h' }),
      event({ event: 'attempt_end', attemptId: 'missing', status: 'passed' }),
    ]), META);

    expect(result.diagnostics.map((item) => item.code)).toEqual(expect.arrayContaining([
      'eval.attempt-duplicate',
      'eval.attempt-unmatched',
    ]));
  });

  it('rejects mismatched runId or taskId', () => {
    const result = parseRunEvents(jsonl([
      event({ event: 'attempt_start', attemptId: 'a1', index: 0, model: 'm', harness: 'h', runId: 'other' }),
    ]), META);

    expect(result.events).toEqual([]);
    expect(result.diagnostics[0]?.code).toBe('eval.event-meta');
  });

  it('rejects an evidence path outside the allowed roots', () => {
    const result = parseRunEvents(jsonl([
      event({ event: 'evidence', kind: 'diff', path: '../secret', sha256: 'a'.repeat(64), source: 'harness', trust: 'self-reported' }),
    ]), {
      ...META,
      allowedRoots: ['/tmp/run/worktree'],
    });

    expect(result.diagnostics.map((item) => item.code)).toContain('eval.evidence-path');
  });
});

describe('summarizeRun', () => {
  const events: RunEvent[] = [
    event({ event: 'attempt_start', attemptId: 'a1', index: 0, model: 'm', harness: 'h' }),
    event({ event: 'tool', attemptId: 'a1', tool: 'edit', status: 'passed', permission: 'denied' }),
    event({ event: 'tool', attemptId: 'a1', tool: 'read', status: 'passed', permission: 'allowed' }),
    event({ event: 'budget', attemptId: 'a1', phase: 'generation', durationMs: 100, tokens: 10, costUsd: 0.5 }),
    event({ event: 'budget', attemptId: 'a1', phase: 'verification', durationMs: 30 }),
    event({ event: 'intervention', kind: 'human', reason: 'review' }),
    event({ event: 'attempt_end', attemptId: 'a1', status: 'passed' }),
  ] as RunEvent[];

  it('aggregates attempts, tools, permissions and known budgets', () => {
    const summary = summarizeRun(events, {
      startedAt: '2026-11-30T00:00:00.000Z',
      endedAt: '2026-11-30T00:00:01.000Z',
      verificationDurationMs: 200,
      declaredVerificationDepth: 'automated',
      verificationStatus: 'passed',
      featureCoverage: { feature: 'covered' },
    });

    expect(summary.attempts).toBe(1);
    expect(summary.toolCalls).toBe(2);
    expect(summary.deniedPermissions).toBe(1);
    expect(summary.interventions).toBe(1);
    expect(summary.generationDurationMs).toBe(100);
    expect(summary.verificationDurationMs).toBe(200);
    expect(summary.harnessVerificationDurationMs).toBe(30);
    expect(summary.generationTokens).toBe(10);
    expect(summary.generationCostUsd).toBe(0.5);
    expect(summary.verificationTokens).toBe('unknown');
    expect(summary.verificationCostUsd).toBe('unknown');
  });

  it('reports missing budget values as unknown, not zero', () => {
    const summary = summarizeRun([], {
      startedAt: '2026-11-30T00:00:00.000Z',
      endedAt: '2026-11-30T00:00:01.000Z',
      verificationDurationMs: 0,
      declaredVerificationDepth: 'none',
      verificationStatus: 'unknown',
      featureCoverage: { feature: 'unknown' },
    });

    expect(summary.generationDurationMs).toBe('unknown');
    expect(summary.verificationTokens).toBe('unknown');
    expect(summary.generationCostUsd).toBe('unknown');
    expect(summary.revert).toBe('unknown');
    expect(summary.followupFixes).toBe('unknown');
  });

  it('keeps scope violations, protected changes and setup changes', () => {
    const summary = summarizeRun([], {
      startedAt: '2026-11-30T00:00:00.000Z',
      endedAt: '2026-11-30T00:00:01.000Z',
      verificationDurationMs: 0,
      declaredVerificationDepth: 'none',
      verificationStatus: 'untrusted',
      featureCoverage: {},
      scopeViolationPaths: [{ path: 'src/out.ts', reason: 'outside scope', source: 'dab' }],
      protectedChanges: ['test/app.test.ts'],
      setupChanges: ['package.json'],
    });

    expect(summary.scopeViolations).toBe(1);
    expect(summary.scopeViolationPaths).toEqual([
      { path: 'src/out.ts', reason: 'outside scope', source: 'dab' },
    ]);
    expect(summary.protectedChanges).toEqual(['test/app.test.ts']);
    expect(summary.setupChanges).toEqual(['package.json']);
  });

  it('merges harness scope violations with DAB scope violations', () => {
    const summary = summarizeRun([
      event({ event: 'scope_violation', path: 'src/reported.ts', reason: 'reported by harness' }),
      event({ event: 'scope_violation', path: 'src/dab.ts', reason: 'reported by harness' }),
    ], {
      startedAt: '2026-11-30T00:00:00.000Z',
      endedAt: '2026-11-30T00:00:01.000Z',
      verificationDurationMs: 0,
      declaredVerificationDepth: 'automated',
      verificationStatus: 'passed',
      featureCoverage: { feature: 'covered' },
      scopeViolationPaths: [{
        path: 'src/dab.ts',
        reason: 'outside scope',
        source: 'dab',
      }],
    });

    expect(summary.scopeViolations).toBe(2);
    expect(summary.scopeViolationPaths).toEqual([
      { path: 'src/dab.ts', reason: 'outside scope', source: 'dab' },
      { path: 'src/reported.ts', reason: 'reported by harness', source: 'harness' },
    ]);
  });

  it('merges DAB evidence with harness evidence', () => {
    const summary = summarizeRun([
      event({
        event: 'evidence',
        kind: 'diff',
        path: 'src/app.ts',
        sha256: 'a'.repeat(64),
        source: 'harness',
        trust: 'self-reported',
      }),
    ], {
      startedAt: '2026-11-30T00:00:00.000Z',
      endedAt: '2026-11-30T00:00:01.000Z',
      verificationDurationMs: 0,
      declaredVerificationDepth: 'automated',
      verificationStatus: 'passed',
      featureCoverage: { feature: 'covered' },
      evidence: [{
        path: 'verification/1-test.log',
        sha256: 'b'.repeat(64),
        kind: 'verification',
        source: 'dab',
        trust: 'independent',
      }],
    });

    expect(summary.evidence).toEqual([
      {
        path: 'verification/1-test.log',
        sha256: 'b'.repeat(64),
        kind: 'verification',
        source: 'dab',
        trust: 'independent',
      },
      {
        path: 'src/app.ts',
        sha256: 'a'.repeat(64),
        kind: 'diff',
        source: 'harness',
        trust: 'self-reported',
      },
    ]);
  });
});
