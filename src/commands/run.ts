import type { CommandRunner } from '../core/command.ts';
import { ExitCode } from '../core/exit-codes.ts';
import { contractJson } from '../core/json.ts';
import { assertSupportedPlatform } from '../core/platform.ts';
import { recordTaskRun } from '../eval/run-record.ts';

export interface RunOptions {
  cwd: string;
  suiteId: string;
  taskId: string;
  json?: boolean;
  platform?: NodeJS.Platform;
  runner?: CommandRunner;
}

export interface RunIO {
  stdout: (value: string) => void;
  stderr: (value: string) => void;
}

export async function runRun(options: RunOptions, io: RunIO): Promise<number> {
  assertSupportedPlatform(options.platform);
  const result = await recordTaskRun({
    cwd: options.cwd,
    suiteId: options.suiteId,
    taskId: options.taskId,
    ...(options.runner === undefined ? {} : { runner: options.runner }),
  });
  const exitCode = result.status === 'recorded'
    ? ExitCode.Ok
    : result.validationFailed
      ? ExitCode.Validation
      : ExitCode.Internal;
  if (options.json === true) {
    io.stdout(contractJson({
      ok: exitCode === ExitCode.Ok,
      exitCode,
      runId: result.runId,
      runDir: result.runDir,
      status: result.status,
      validationFailed: result.validationFailed,
      summary: result.summary,
      verificationStatus: result.verificationStatus,
      featureCoverage: result.featureCoverage,
      features: result.features,
      scopeViolations: result.scopeViolations,
      protectedChanges: result.protectedChanges,
      setupChanges: result.setupChanges,
      evidence: result.summary.evidence,
      environment: result.environment,
      diagnostics: result.diagnostics,
    }));
  } else {
    io.stdout(`run ${result.runId} ${result.status}\n`);
    io.stdout(`  directory: ${result.runDir}\n`);
    io.stdout(`  attempts: ${result.summary.attempts}\n`);
    io.stdout(`  verification: ${result.verificationStatus}\n`);
    io.stdout(`  scope violations: ${result.scopeViolations.length}\n`);
    if (result.diagnostics.length > 0) {
      for (const diagnostic of result.diagnostics) {
        io.stderr(`  ${diagnostic.severity}: ${diagnostic.message}\n`);
      }
    }
  }
  return exitCode;
}
