import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli.ts';
import { makeTempDir } from '../helpers/tmp.ts';

async function invoke(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const root = await makeTempDir('dab-run-cli-');
  let stdout = '';
  let stderr = '';
  const code = await runCli(args, {
    cwd: root,
    stdout: (value) => { stdout += value; },
    stderr: (value) => { stderr += value; },
    env: {},
  });
  return { code, stdout, stderr };
}

describe('dab run CLI', () => {
  it('requires --record', async () => {
    const result = await invoke(['run', '--suite', 'reference', '--task', 'add-command']);

    expect(result.code).toBe(2);
    expect(result.stderr).toContain('--record');
  });

  it('requires suite and task', async () => {
    const result = await invoke(['run', '--record']);

    expect(result.code).toBe(2);
    expect(result.stderr).toContain('--suite');
  });

  it('returns a usage error for unknown options', async () => {
    const result = await invoke(['run', '--record', '--suite', 'reference', '--task', 'x', '--bogus']);

    expect(result.code).toBe(2);
    expect(result.stderr).toContain('unknown option');
  });
});
