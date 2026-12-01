import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli.ts';
import { makeTempDir } from '../helpers/tmp.ts';

async function invoke(args: string[]): Promise<{ code: number; stderr: string }> {
  const root = await makeTempDir('dab-eval-cli-');
  let stderr = '';
  const code = await runCli(args, {
    cwd: root,
    stdout: () => undefined,
    stderr: (value) => { stderr += value; },
    env: {},
  });
  return { code, stderr };
}

describe('dab eval CLI', () => {
  it('requires a suite id', async () => {
    const result = await invoke(['eval']);

    expect(result.code).toBe(2);
    expect(result.stderr).toContain('--suite');
  });

  it('rejects unsupported comparisons', async () => {
    const result = await invoke(['eval', '--suite', 'reference', '--compare', 'other']);

    expect(result.code).toBe(2);
    expect(result.stderr).toContain('baseline');
  });
});
