import type { CommandRunner } from '../../core/command.ts';
import type { Diagnostic } from '../../core/diagnostics.ts';
import { runCommand } from '../../core/command.ts';

export const SUPERPOWERS_PLUGIN_ID = 'superpowers@claude-plugins-official';
export const SUPERPOWERS_INSTALL_COMMAND =
  `claude plugin install ${SUPERPOWERS_PLUGIN_ID}`;
export const SUPERPOWERS_ENABLE_COMMAND =
  `claude plugin enable ${SUPERPOWERS_PLUGIN_ID}`;

interface PluginEntry {
  id?: unknown;
  version?: unknown;
  enabled?: unknown;
}

function pluginName(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function isPluginEntry(value: unknown): value is PluginEntry {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Check the recommended Claude Code superpowers plugin through the public
 * plugin list command. Plugin state is machine-local, so an unavailable list
 * command is deliberately silent rather than a false "missing" warning.
 */
export async function checkSuperpowersPlugin(
  runner: CommandRunner = runCommand,
): Promise<Diagnostic[]> {
  let result;
  try {
    result = await runner('claude', ['plugin', 'list', '--json'], { timeoutMs: 5_000 });
  } catch {
    return [];
  }
  if (result.exitCode !== 0) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }

  const entries = parsed.filter(isPluginEntry);
  const installed = entries.find((entry) => pluginName(entry.id) === SUPERPOWERS_PLUGIN_ID);
  if (installed === undefined) {
    return [{
      code: 'plugin.superpowers-missing',
      severity: 'warning',
      message: 'recommended superpowers plugin is not installed',
      file: 'superpowers',
      hint: `Install the recommended plugin with \`${SUPERPOWERS_INSTALL_COMMAND}\`.`,
    }];
  }

  if (installed.enabled === false) {
    return [{
      code: 'plugin.superpowers-disabled',
      severity: 'warning',
      message: 'recommended superpowers plugin is installed but disabled',
      file: 'superpowers',
      hint: `Enable it with \`${SUPERPOWERS_ENABLE_COMMAND}\`.`,
    }];
  }

  const version = pluginName(installed.version);
  return [{
    code: 'plugin.superpowers',
    severity: 'info',
    message: version === undefined
      ? 'recommended superpowers plugin is installed'
      : `recommended superpowers plugin is installed (version ${version})`,
    file: 'superpowers',
  }];
}
