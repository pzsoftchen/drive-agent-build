import { ExitCode } from '../core/exit-codes.ts';
import { contractJson } from '../core/json.ts';
import { assertSupportedPlatform } from '../core/platform.ts';
import { evaluateSuite, type EvidenceReport } from '../eval/eval-suite.ts';

export interface EvalOptions {
  cwd: string;
  suiteId: string;
  compare?: 'baseline';
  writeBaseline?: boolean;
  json?: boolean;
  platform?: NodeJS.Platform;
  now?: () => Date;
}

export interface EvalIO {
  stdout: (value: string) => void;
  stderr: (value: string) => void;
}

export async function runEval(options: EvalOptions, io: EvalIO): Promise<number> {
  assertSupportedPlatform(options.platform);
  const result = await evaluateSuite({
    root: options.cwd,
    suiteId: options.suiteId,
    ...(options.compare === undefined ? {} : { compare: options.compare }),
    ...(options.writeBaseline === undefined ? {} : { writeBaseline: options.writeBaseline }),
    ...(options.now === undefined ? {} : { now: options.now }),
  });
  const report: EvidenceReport = result.report;
  const exitCode = report.incomplete.length === 0 ? ExitCode.Ok : ExitCode.Internal;
  if (options.json === true) {
    io.stdout(contractJson({
      ok: exitCode === ExitCode.Ok,
      exitCode,
      ...report,
      diagnostics: result.diagnostics,
    }));
  } else {
    io.stdout(`eval ${report.suiteId}\n`);
    for (const task of report.tasks) {
      io.stdout(
        `  ${task.taskId}: ${task.status}`
        + `${task.verificationStatus === undefined ? '' : ` (verification ${task.verificationStatus})`}\n`,
      );
      if (task.incompleteReasons !== undefined && task.incompleteReasons.length > 0) {
        io.stderr(`    ${task.incompleteReasons.join('; ')}\n`);
      }
    }
    if (report.incomplete.length > 0) {
      io.stdout(`  incomplete: ${report.incomplete.join(', ')}\n`);
    }
  }
  return exitCode;
}
