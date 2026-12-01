import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { evaluateSuite } from '../../src/eval/eval-suite.ts';
import { makeTempDir } from '../helpers/tmp.ts';

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await makeTempDir('dab-eval-suite-');
  dirs.push(dir);
  return dir;
}

async function write(root: string, relative: string, content: string): Promise<void> {
  const path = join(root, relative);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

const SUITE = {
  version: 1,
  id: 'reference',
  harness: { command: 'node harness.mjs' },
  tasks: [{
    id: 'add-command',
    title: 'Add a command',
    prompt: 'evals/tasks/add-command.md',
    base: 'main',
    setup: [],
    featureMap: [{
      feature: 'command parsing',
      userPath: 'dab run',
      paths: ['src/**'],
      verify: ['focused tests'],
      evidence: ['tests'],
    }],
    scope: { allowed: ['src/**'], protected: ['test/**'] },
    verify: [{
      name: 'focused tests',
      command: 'node verify.mjs',
      depth: 'automated',
    }],
    timeoutMs: 10_000,
  }],
};

function summary(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    attempts: 1,
    durationMs: 100,
    generationDurationMs: 50,
    verificationDurationMs: 20,
    harnessVerificationDurationMs: 'unknown',
    generationTokens: 10,
    verificationTokens: 'unknown',
    generationCostUsd: 0.1,
    verificationCostUsd: 'unknown',
    toolCalls: 1,
    deniedPermissions: 0,
    interventions: 0,
    scopeViolations: 0,
    scopeViolationPaths: [],
    protectedChanges: [],
    setupChanges: [],
    declaredVerificationDepth: 'automated',
    verificationStatus: 'passed',
    featureCoverage: { 'command parsing': 'covered' },
    revert: 'unknown',
    followupFixes: 'unknown',
    evidence: [],
    ...overrides,
  };
}

function runRecord(
  taskId: string,
  endedAt: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    version: 2,
    runId: `run-${endedAt}`,
    suiteId: 'reference',
    taskId,
    status: 'recorded',
    startedAt: '2026-11-30T00:00:00.000Z',
    endedAt,
    base: 'main',
    summary: summary(),
    verificationStatus: 'passed',
    featureCoverage: { 'command parsing': 'covered' },
    features: [{
      feature: 'command parsing',
      userPath: 'dab run',
      paths: ['src/**'],
      verify: ['focused tests'],
      evidence: ['tests'],
      coverage: 'covered',
    }],
    scopeViolations: [],
    protectedChanges: [],
    setupChanges: [],
    diagnostics: [],
    ...overrides,
  };
}

async function setupProject(): Promise<string> {
  const root = await tempDir();
  await write(root, 'dab.yaml', `version: 2
scope: project
project:
  id: eval-test
  name: Eval Test
profile: generic
docs:
  language: en
targets:
  - provider: claude-code
`);
  await write(root, 'evals/suites/reference.yaml', JSON.stringify(SUITE));
  await write(root, 'evals/baselines/reference.json', JSON.stringify({
    version: 1,
    suiteId: 'reference',
    generatedAt: '2026-11-30T00:00:00.000Z',
    tasks: [{ taskId: 'add-command', summary: summary() }],
  }));
  return root;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('evaluateSuite', () => {
  it('compares the latest recorded run with a matching baseline', async () => {
    const root = await setupProject();
    await write(root, '.dab/runs/r1/run.json', JSON.stringify(runRecord(
      'add-command',
      '2026-11-30T00:00:01.000Z',
    )));

    const result = await evaluateSuite({
      root,
      suiteId: 'reference',
      compare: 'baseline',
    });

    expect(result.diagnostics).toEqual([]);
    expect(result.report.tasks[0]).toMatchObject({
      taskId: 'add-command',
      status: 'complete',
      verificationStatus: 'passed',
      featureCoverage: { 'command parsing': 'covered' },
    });
    expect(result.report.tasks[0]?.deltas?.durationMs).toEqual({
      current: 100,
      baseline: 100,
      delta: 0,
    });
    expect(result.report.tasks[0]?.deltas?.harnessVerificationDurationMs).toEqual({
      current: 'unknown',
      baseline: 'unknown',
      delta: 'unknown',
    });
  });

  it('uses the latest run even when it failed and does not fall back', async () => {
    const root = await setupProject();
    await write(root, '.dab/runs/r1/run.json', JSON.stringify(runRecord(
      'add-command',
      '2026-11-30T00:00:01.000Z',
    )));
    await write(root, '.dab/runs/r2/run.json', JSON.stringify(runRecord(
      'add-command',
      '2026-11-30T00:00:02.000Z',
      { status: 'failed' },
    )));

    const result = await evaluateSuite({ root, suiteId: 'reference' });

    expect(result.report.tasks[0]?.status).toBe('incomplete');
    expect(result.report.incomplete).toEqual(['add-command']);
  });

  it('rejects duplicate task ids in a baseline', async () => {
    const root = await setupProject();
    await write(root, 'evals/baselines/reference.json', JSON.stringify({
      version: 1,
      suiteId: 'reference',
      generatedAt: '2026-11-30T00:00:00.000Z',
      tasks: [
        { taskId: 'add-command', summary: summary() },
        { taskId: 'add-command', summary: summary() },
      ],
    }));
    await write(root, '.dab/runs/r1/run.json', JSON.stringify(runRecord(
      'add-command',
      '2026-11-30T00:00:01.000Z',
    )));

    await expect(evaluateSuite({
      root,
      suiteId: 'reference',
      compare: 'baseline',
    })).rejects.toMatchObject({ code: 'eval.baseline-invalid' });
  });

  it('requires a baseline for --compare', async () => {
    const root = await setupProject();
    await rm(join(root, 'evals/baselines/reference.json'));
    await write(root, '.dab/runs/r1/run.json', JSON.stringify(runRecord(
      'add-command',
      '2026-11-30T00:00:01.000Z',
    )));

    await expect(evaluateSuite({
      root,
      suiteId: 'reference',
      compare: 'baseline',
    })).rejects.toMatchObject({ code: 'eval.baseline-missing' });
  });

  it('writes a baseline only when every task is complete', async () => {
    const root = await setupProject();
    await write(root, '.dab/runs/r1/run.json', JSON.stringify(runRecord(
      'add-command',
      '2026-11-30T00:00:01.000Z',
    )));

    const written = await evaluateSuite({
      root,
      suiteId: 'reference',
      writeBaseline: true,
      now: () => new Date('2026-11-30T00:00:03.000Z'),
    });
    expect(written.diagnostics).toEqual([]);
    const baseline = JSON.parse(
      await readFile(join(root, 'evals/baselines/reference.json'), 'utf8'),
    ) as { generatedAt: string };
    expect(baseline.generatedAt).toBe('2026-11-30T00:00:03.000Z');

    await write(root, '.dab/runs/r2/run.json', JSON.stringify(runRecord(
      'add-command',
      '2026-11-30T00:00:04.000Z',
      { status: 'failed' },
    )));
    await expect(evaluateSuite({
      root,
      suiteId: 'reference',
      writeBaseline: true,
    })).rejects.toMatchObject({ code: 'eval.baseline-incomplete' });
  });

  it('requires a project manifest', async () => {
    const root = await setupProject();
    await rm(join(root, 'dab.yaml'));

    await expect(evaluateSuite({ root, suiteId: 'reference' })).rejects.toMatchObject({
      code: 'config.missing',
    });
  });

  it('rejects a malformed run summary', async () => {
    const root = await setupProject();
    await write(root, '.dab/runs/r1/run.json', JSON.stringify(runRecord(
      'add-command',
      '2026-11-30T00:00:01.000Z',
      { summary: {} },
    )));

    await expect(evaluateSuite({ root, suiteId: 'reference' })).rejects.toMatchObject({
      code: 'eval.run-invalid',
    });
  });

  it('rejects a malformed baseline summary', async () => {
    const root = await setupProject();
    await write(root, 'evals/baselines/reference.json', JSON.stringify({
      version: 1,
      suiteId: 'reference',
      generatedAt: '2026-11-30T00:00:00.000Z',
      tasks: [{ taskId: 'add-command', summary: {} }],
    }));

    await expect(evaluateSuite({
      root,
      suiteId: 'reference',
      compare: 'baseline',
    })).rejects.toMatchObject({ code: 'eval.baseline-invalid' });
  });

  it('rejects an unsupported run record version', async () => {
    const root = await setupProject();
    await write(root, '.dab/runs/r1/run.json', JSON.stringify(runRecord(
      'add-command',
      '2026-11-30T00:00:01.000Z',
      { version: 1 },
    )));

    await expect(evaluateSuite({ root, suiteId: 'reference' })).rejects.toMatchObject({
      code: 'eval.run-version-unsupported',
    });
  });

  it('rejects a run record without a complete feature map', async () => {
    const root = await setupProject();
    await write(root, '.dab/runs/r1/run.json', JSON.stringify(runRecord(
      'add-command',
      '2026-11-30T00:00:01.000Z',
      { features: [] },
    )));

    await expect(evaluateSuite({ root, suiteId: 'reference' })).rejects.toMatchObject({
      code: 'eval.run-invalid',
    });
  });

  it('rejects a run record whose summary disagrees with its top-level metrics', async () => {
    const root = await setupProject();
    await write(root, '.dab/runs/r1/run.json', JSON.stringify(runRecord(
      'add-command',
      '2026-11-30T00:00:01.000Z',
      { summary: summary({ featureCoverage: {} }) },
    )));

    await expect(evaluateSuite({ root, suiteId: 'reference' })).rejects.toMatchObject({
      code: 'eval.run-invalid',
    });
  });

  it('rejects a summary scope violation count that disagrees with its paths', async () => {
    const root = await setupProject();
    await write(root, '.dab/runs/r1/run.json', JSON.stringify(runRecord(
      'add-command',
      '2026-11-30T00:00:01.000Z',
      { summary: summary({ scopeViolations: 1, scopeViolationPaths: [] }) },
    )));

    await expect(evaluateSuite({ root, suiteId: 'reference' })).rejects.toMatchObject({
      code: 'eval.run-invalid',
    });
  });

  it('rejects an invalid feature evidence type in a run record', async () => {
    const root = await setupProject();
    await write(root, '.dab/runs/r1/run.json', JSON.stringify(runRecord(
      'add-command',
      '2026-11-30T00:00:01.000Z',
      {
        features: [{
          feature: 'command parsing',
          userPath: 'dab run',
          paths: ['src/**'],
          verify: ['focused tests'],
          evidence: ['not-a-kind'],
          coverage: 'covered',
        }],
      },
    )));

    await expect(evaluateSuite({ root, suiteId: 'reference' })).rejects.toMatchObject({
      code: 'eval.run-invalid',
    });
  });
});
