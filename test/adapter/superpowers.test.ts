import { describe, expect, it } from 'vitest';
import type { CommandRunner } from '../../src/core/command.ts';
import {
  checkSuperpowersPlugin,
  SUPERPOWERS_PLUGIN_ID,
} from '../../src/adapter/claude-code/superpowers.ts';

function pluginRunner(value: unknown, exitCode = 0): CommandRunner {
  return async () => ({
    stdout: typeof value === 'string' ? value : JSON.stringify(value),
    stderr: '',
    exitCode,
  });
}

describe('checkSuperpowersPlugin', () => {
  it('reports an installed and enabled plugin as informational', async () => {
    const diagnostics = await checkSuperpowersPlugin(pluginRunner([
      { id: SUPERPOWERS_PLUGIN_ID, version: '7.0.2', enabled: true },
    ]));

    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: 'plugin.superpowers',
        severity: 'info',
        file: 'superpowers',
      }),
    ]);
    expect(diagnostics[0]?.message).toContain('7.0.2');
  });

  it('warns with an install command when the plugin is absent', async () => {
    const diagnostics = await checkSuperpowersPlugin(pluginRunner([]));

    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: 'plugin.superpowers-missing',
        severity: 'warning',
        file: 'superpowers',
      }),
    ]);
    expect(diagnostics[0]?.hint).toContain(
      'claude plugin install superpowers@claude-plugins-official',
    );
  });

  it('warns with an enable command when the plugin is disabled', async () => {
    const diagnostics = await checkSuperpowersPlugin(pluginRunner([
      { id: SUPERPOWERS_PLUGIN_ID, version: '7.0.2', enabled: false },
    ]));

    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: 'plugin.superpowers-disabled',
        severity: 'warning',
        file: 'superpowers',
      }),
    ]);
    expect(diagnostics[0]?.hint).toContain(
      'claude plugin enable superpowers@claude-plugins-official',
    );
  });

  it('does not report a missing plugin when the plugin list command fails', async () => {
    const diagnostics = await checkSuperpowersPlugin(pluginRunner([], 1));

    expect(diagnostics).toEqual([]);
  });

  it('does not report a missing plugin when the plugin list is unreadable', async () => {
    const diagnostics = await checkSuperpowersPlugin(pluginRunner('not-json'));

    expect(diagnostics).toEqual([]);
  });

  it('ignores non-object plugin entries without crashing', async () => {
    const diagnostics = await checkSuperpowersPlugin(pluginRunner([
      null,
      'unexpected',
      { id: SUPERPOWERS_PLUGIN_ID, version: '7.0.2', enabled: true },
    ]));

    expect(diagnostics).toEqual([
      expect.objectContaining({ code: 'plugin.superpowers', severity: 'info' }),
    ]);
  });

  it('uses the exact plugin list command and timeout', async () => {
    const calls: Array<{ args: string[]; timeoutMs?: number }> = [];
    const runner: CommandRunner = async (_cmd, args, opts) => {
      calls.push({ args, timeoutMs: opts?.timeoutMs });
      return { stdout: '[]', stderr: '', exitCode: 0 };
    };

    await checkSuperpowersPlugin(runner);

    expect(calls).toEqual([{ args: ['plugin', 'list', '--json'], timeoutMs: 5_000 }]);
  });
});
