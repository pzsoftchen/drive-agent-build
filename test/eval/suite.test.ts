import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadTaskSuite } from '../../src/eval/suite.ts';
import { makeTempDir } from '../helpers/tmp.ts';

const dirs: string[] = [];

async function root(): Promise<string> {
  const dir = await makeTempDir('dab-eval-suite-');
  dirs.push(dir);
  return dir;
}

async function writeSuite(
  dir: string,
  id: string,
  data: string,
): Promise<void> {
  await mkdir(join(dir, 'evals/suites'), { recursive: true });
  await writeFile(join(dir, 'evals/suites', `${id}.yaml`), data);
}

function validSuite(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    id: 'reference',
    harness: {
      command: 'node evals/harness/reference.mjs',
      entrypoint: 'evals/harness/reference.mjs',
    },
    tasks: [{
      id: 'add-command',
      title: 'Add a command',
      prompt: 'evals/tasks/add-command.md',
      base: 'main',
      setup: [{ name: 'install', command: 'pnpm install --frozen-lockfile' }],
      featureMap: [{
        feature: 'command parsing',
        userPath: 'dab run --record',
        paths: ['src/cli.ts'],
        verify: ['focused tests'],
        evidence: ['tests'],
      }],
      scope: {
        allowed: ['src/**'],
        protected: ['test/**'],
      },
      verify: [{
        name: 'focused tests',
        command: 'pnpm vitest run test/cli.test.ts',
        depth: 'automated',
      }],
      timeoutMs: 1_800_000,
    }],
    ...overrides,
  };
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('loadTaskSuite', () => {
  it('loads a valid suite with feature maps, setup, scope and verify commands', async () => {
    const dir = await root();
    await writeSuite(dir, 'reference', JSON.stringify(validSuite()));

    const suite = await loadTaskSuite(dir, 'reference');

    expect(suite.id).toBe('reference');
    expect(suite.tasks[0]).toMatchObject({
      id: 'add-command',
      setup: [{ name: 'install', command: 'pnpm install --frozen-lockfile' }],
      scope: { allowed: ['src/**'], protected: ['test/**'] },
      timeoutMs: 1_800_000,
    });
    expect(suite.tasks[0]?.featureMap[0]?.userPath).toBe('dab run --record');
    expect(suite.harness.entrypoint).toBe('evals/harness/reference.mjs');
  });

  it('rejects an unknown suite version', async () => {
    const dir = await root();
    await writeSuite(dir, 'reference', JSON.stringify(validSuite({ version: 2 })));

    await expect(loadTaskSuite(dir, 'reference')).rejects.toMatchObject({
      code: 'eval.suite-invalid',
    });
  });

  it('rejects duplicate task ids', async () => {
    const dir = await root();
    const data = validSuite();
    (data.tasks as unknown[]).push((data.tasks as unknown[])[0]);
    await writeSuite(dir, 'reference', JSON.stringify(data));

    await expect(loadTaskSuite(dir, 'reference')).rejects.toMatchObject({
      code: 'eval.suite-invalid',
    });
  });

  it('rejects duplicate verify names and missing feature references', async () => {
    const dir = await root();
    const data = validSuite();
    const task = (data.tasks as Array<Record<string, unknown>>)[0]!;
    task.verify = [
      { name: 'same', command: 'pnpm test', depth: 'automated' },
      { name: 'same', command: 'pnpm test', depth: 'automated' },
    ];
    (task.featureMap as Array<Record<string, unknown>>)[0]!.verify = ['missing'];
    await writeSuite(dir, 'reference', JSON.stringify(data));

    await expect(loadTaskSuite(dir, 'reference')).rejects.toMatchObject({
      code: 'eval.suite-invalid',
    });
  });

  it('rejects duplicate feature names', async () => {
    const dir = await root();
    const data = validSuite();
    const task = (data.tasks as Array<Record<string, unknown>>)[0]!;
    const featureMap = task.featureMap as Array<Record<string, unknown>>;
    featureMap.push({ ...featureMap[0] });
    await writeSuite(dir, 'reference', JSON.stringify(data));

    await expect(loadTaskSuite(dir, 'reference')).rejects.toMatchObject({
      code: 'eval.suite-invalid',
    });
  });

  it('rejects omitted allowed or protected scope', async () => {
    const dir = await root();
    const data = validSuite();
    const task = (data.tasks as Array<Record<string, unknown>>)[0]!;
    task.scope = { allowed: ['src/**'] };
    await writeSuite(dir, 'reference', JSON.stringify(data));
    await expect(loadTaskSuite(dir, 'reference')).rejects.toMatchObject({
      code: 'eval.suite-invalid',
    });

    task.scope = { protected: ['test/**'] };
    await writeSuite(dir, 'reference', JSON.stringify(data));
    await expect(loadTaskSuite(dir, 'reference')).rejects.toMatchObject({
      code: 'eval.suite-invalid',
    });
  });

  it('rejects blank userPath, non-positive timeout and unsafe prompt paths', async () => {
    const dir = await root();
    const data = validSuite();
    const task = (data.tasks as Array<Record<string, unknown>>)[0]!;
    task.userPath = '';
    task.timeoutMs = 0;
    task.prompt = '../outside.md';
    await writeSuite(dir, 'reference', JSON.stringify(data));

    await expect(loadTaskSuite(dir, 'reference')).rejects.toMatchObject({
      code: 'eval.suite-invalid',
    });
  });

  it('rejects an escaping harness entrypoint', async () => {
    const dir = await root();
    const data = validSuite();
    (data.harness as Record<string, unknown>).entrypoint = '../outside.mjs';
    await writeSuite(dir, 'reference', JSON.stringify(data));

    await expect(loadTaskSuite(dir, 'reference')).rejects.toMatchObject({
      code: 'eval.suite-invalid',
    });
  });

  it('rejects a suite id with path traversal', async () => {
    const dir = await root();
    await mkdir(join(dir, 'evals/suites'), { recursive: true });

    await expect(loadTaskSuite(dir, '../reference')).rejects.toMatchObject({
      code: 'eval.suite-path',
    });
  });
});
