import { join } from 'node:path';
import { parseGateSnapshot } from './gate-artifacts.ts';
import type { Diagnostic } from './diagnostics.ts';
import { readTextFile } from './fs-atomic.ts';
import { compareVersions, parseVersion } from './version-compare.ts';

export interface DabVersionState {
  current: string;
  generated?: string;
  snapshot?: string;
}

const VERSION_FILE = 'dab.yaml';

/**
 * Validate the running DAB against the version recorded in the project.
 *
 * The manifest's generated version is authoritative; the gate snapshot is a
 * generated artifact that can be stale and is refreshed by normalize. A
 * missing or mismatched manifest version is a warning; `--strict` turns those
 * into a failure, as does the generated gate runner.
 */
export function checkDabVersion(input: DabVersionState): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  if (input.generated !== undefined
    && input.snapshot !== undefined
    && input.generated !== input.snapshot) {
    diagnostics.push({
      code: 'config.dab-version-conflict',
      severity: 'error',
      file: VERSION_FILE,
      message: `dab.yaml records DAB version ${input.generated}, but the gate snapshot records ${input.snapshot}`,
      hint: 'Run dab normalize with the matching DAB binary; do not edit only one generated version.',
    });
    return diagnostics;
  }
  if (input.generated === undefined) {
    diagnostics.push({
      code: 'config.dab-version-missing',
      severity: 'warning',
      file: VERSION_FILE,
      message: 'dab.yaml has no generated DAB version',
      hint: 'Run dab normalize to record the generated version.',
    });
  }

  const expected = input.generated ?? input.snapshot;
  if (expected === undefined) {
    return diagnostics;
  }

  const current = parseVersion(input.current);
  const generated = parseVersion(expected);
  if (current === undefined || generated === undefined) {
    diagnostics.push({
      code: 'config.dab-version-invalid',
      severity: 'error',
      file: VERSION_FILE,
      message: `cannot compare DAB version ${input.current} with generated version ${expected}`,
      hint: 'Use numeric DAB versions and rerun dab normalize with the matching binary.',
    });
    return diagnostics;
  }

  const comparison = compareVersions(current, generated);
  if (comparison < 0) {
    diagnostics.push({
      code: 'dab.version-older',
      severity: 'warning',
      file: VERSION_FILE,
      message: `running DAB ${input.current} is older than generated version ${expected}`,
      hint: 'Install a DAB version that matches or exceeds the generated version.',
    });
  } else if (comparison > 0) {
    diagnostics.push({
      code: 'dab.version-newer',
      severity: 'warning',
      file: VERSION_FILE,
      message: `running DAB ${input.current} is newer than generated version ${expected}`,
      hint: 'Run dab normalize to upgrade the generated artifacts.',
    });
  }

  return diagnostics;
}

/** Read the generated DAB version from the gate snapshot, if it parses. */
export async function readGateSnapshotVersion(root: string): Promise<string | undefined> {
  try {
    const text = await readTextFile(join(root, 'scripts', 'dab-gates.json'));
    const parsed = parseGateSnapshot(text);
    return parsed.ok ? parsed.snapshot.generated.dabVersion : undefined;
  } catch {
    return undefined;
  }
}
