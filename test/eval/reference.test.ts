import { afterEach, describe, expect, it } from 'vitest';
import { cp } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { evaluateSuite } from '../../src/eval/eval-suite.ts';
import { recordTaskRun } from '../../src/eval/run-record.ts';
import { makeTempDir } from '../helpers/tmp.ts';

const exec = promisify(execFile);
const dirs: string[] = [];
const FIXTURE = join(process.cwd(), 'test/fixtures/eval-repo');

async function git(root: string, ...args: string[]): Promise<void> {
  await exec('git', args, { cwd: root });
}

afterEach(async () => {
  const { rm } = await import('node:fs/promises');
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('reference task evidence suite', () => {
  it('records and evaluates three deterministic reference tasks', async () => {
    const root = await makeTempDir('dab-eval-reference-');
    dirs.push(root);
    await cp(FIXTURE, root, { recursive: true });
    await git(root, 'init', '-b', 'main');
    await git(root, 'config', 'user.name', 'DAB Test');
    await git(root, 'config', 'user.email', 'dab-test@example.com');
    await git(root, 'config', 'commit.gpgsign', 'false');
    await git(root, 'add', '-A');
    await git(root, 'commit', '-m', 'fixture base');

    for (const taskId of ['add-command', 'fix-boundary', 'refactor-seam']) {
      const run = await recordTaskRun({ cwd: root, suiteId: 'reference', taskId });
      expect(run.status).toBe('recorded');
      expect(Object.values(run.featureCoverage)).toEqual(['covered']);
    }

    const written = await evaluateSuite({
      root,
      suiteId: 'reference',
      writeBaseline: true,
    });
    expect(written.report.incomplete).toEqual([]);
    const compared = await evaluateSuite({
      root,
      suiteId: 'reference',
      compare: 'baseline',
    });
    expect(compared.report.incomplete).toEqual([]);
    expect(compared.report.tasks.every((task) => task.status === 'complete')).toBe(true);
  }, 60_000);
});
