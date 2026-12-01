import { spawn } from 'node:child_process';

export interface CommandOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  input?: string;
  maxOutputBytes?: number;
}

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export type CommandRunner = (
  cmd: string,
  args: string[],
  opts?: CommandOptions,
) => Promise<CommandResult>;

export const runCommand: CommandRunner = (cmd, args, opts = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: opts.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let stdoutTruncated = false;
    let stderrTruncated = false;
    let settled = false;
    let timer: NodeJS.Timeout | undefined;

    const appendBounded = (
      current: string,
      chunk: string,
      truncated: boolean,
    ): { value: string; truncated: boolean } => {
      const max = opts.maxOutputBytes;
      if (truncated) {
        return { value: current, truncated };
      }
      if (max === undefined || max <= 0) {
        return { value: current + chunk, truncated: false };
      }
      const currentBytes = Buffer.byteLength(current);
      if (currentBytes >= max) {
        return {
          value: `${current}\n… output truncated …\n`,
          truncated: true,
        };
      }
      const next = Buffer.from(chunk);
      const remaining = max - currentBytes;
      if (next.length <= remaining) {
        return { value: current + chunk, truncated: false };
      }
      return {
        value: `${current}${next.subarray(0, remaining).toString('utf8')}\n… output truncated …\n`,
        truncated: true,
      };
    };

    const finish = (result: CommandResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      resolve(result);
    };

    const fail = (error: Error): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      reject(error);
    };

    child.stdout?.on('data', (chunk: Buffer | string) => {
      const next = appendBounded(stdout, chunk.toString(), stdoutTruncated);
      stdout = next.value;
      stdoutTruncated = next.truncated;
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      const next = appendBounded(stderr, chunk.toString(), stderrTruncated);
      stderr = next.value;
      stderrTruncated = next.truncated;
    });
    child.on('error', (error) => fail(error));
    child.on('close', (code) => {
      finish({ stdout, stderr, exitCode: code ?? 1 });
    });

    if (opts.timeoutMs !== undefined && opts.timeoutMs > 0) {
      timer = setTimeout(() => {
        child.kill('SIGTERM');
        const killTimer = setTimeout(() => child.kill('SIGKILL'), 100);
        killTimer.unref();
        finish({
          stdout,
          stderr: `${stderr}${stderr.length > 0 ? '\n' : ''}command timed out after ${opts.timeoutMs}ms`,
          exitCode: 124,
        });
      }, opts.timeoutMs);
    }

    if (child.stdin !== null) {
      child.stdin.on('error', (error: NodeJS.ErrnoException) => {
        if (error.code !== 'EPIPE') {
          fail(error);
        }
      });
      try {
        child.stdin.end(opts.input ?? '');
      } catch (error) {
        fail(error instanceof Error ? error : new Error(String(error)));
      }
    }
  });
