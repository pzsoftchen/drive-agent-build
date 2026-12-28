import { formatGateRunnerMarker } from '../core/gate-artifacts.ts';
import { sha256 } from '../core/hash.ts';

/**
 * Stable runner body. Keep this text free of project-specific commands and of
 * DAB version strings: only the marker line changes between DAB releases, so
 * an unmodified runner is provably current through its body hash.
 *
 * This is a plain script rather than a generated command list. It reads
 * `scripts/dab-gates.json`, runs the source gate first, then every configured
 * code and docs command without short-circuiting.
 */
export const GATE_RUNNER_BODY = `import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const COMMAND_NAMES = ['test', 'typecheck', 'lint', 'build'];
const MODES = ['required', 'check', 'advisory', 'off'];
const CHANGE_CHECKS = ['tests', 'docs', 'notes'];
const CHANGE_PATH_GROUPS = ['code', 'tests', 'docs', 'notes'];
const BACKSLASH = String.fromCharCode(92);
const DAB_PACKAGE = '@saydone/dab';
const MIN_NODE_VERSION = '20.17.0';
const ALT_NODE_VERSION = '22.5.0';
const MIN_NODE_PARTS = [20, 17, 0];
const NODE_REQUIREMENT = 'Node.js >= ' + MIN_NODE_VERSION + ' or >= ' + ALT_NODE_VERSION
  + ' with path.matchesGlob';
const SNAPSHOT_FILE = fileURLToPath(new URL('./dab-gates.json', import.meta.url));
const PROJECT_ROOT = dirname(dirname(SNAPSHOT_FILE));
const MAX_OUTPUT = 4000;
// Commands keep a 4 KB tail for display, but a name-only diff can legitimately
// list tens of thousands of paths in a monorepo, so git reads are not truncated.
const MAX_GIT_OUTPUT = 64 * 1024 * 1024;
const SAFE_TOKENS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_.,:=+/@%-';
const HEX = '0123456789abcdef';
const WINDOWS_WRAPPERS = [
  ['./mvnw', 'mvnw.cmd'],
  ['./gradlew', 'gradlew.bat'],
];

let jsonMode = false;

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value, allowed) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      return false;
    }
  }
  return true;
}

function isMode(value) {
  return typeof value === 'string' && MODES.includes(value);
}

function isHex64(value) {
  if (typeof value !== 'string' || value.length !== 64) {
    return false;
  }
  for (let index = 0; index < value.length; index += 1) {
    if (!HEX.includes(value[index])) {
      return false;
    }
  }
  return true;
}

function isDabVersion(value) {
  return typeof value === 'string' && /^\\d+(?:\\.\\d+)+$/.test(value);
}

function nodeVersionProblem() {
  const version = String(process.versions.node || '');
  const parts = version.split('.').map(function (part) {
    return Number.parseInt(part, 10);
  });
  if (parts.length < 3 || parts.some(function (part) { return !Number.isFinite(part); })) {
    return 'cannot determine Node.js version; generated gate runner requires ' + NODE_REQUIREMENT;
  }
  for (let index = 0; index < MIN_NODE_PARTS.length; index += 1) {
    if (parts[index] > MIN_NODE_PARTS[index]) {
      break;
    }
    if (parts[index] < MIN_NODE_PARTS[index]) {
      return 'generated gate runner requires ' + NODE_REQUIREMENT + ' (found ' + version + ')';
    }
  }
  if (typeof posix.matchesGlob !== 'function') {
    return 'generated gate runner requires ' + NODE_REQUIREMENT
      + ' (path.matchesGlob unavailable on ' + version + ')';
  }
  return undefined;
}

function canonicalGates(gates) {
  const commands = {};
  for (const name of COMMAND_NAMES) {
    if (!Object.prototype.hasOwnProperty.call(gates.code.commands, name)) {
      continue;
    }
    const entry = gates.code.commands[name];
    const resolved = {
      command: Array.isArray(entry.command) ? entry.command.slice() : entry.command,
      mode: entry.mode,
    };
    if (entry.needs !== undefined) {
      resolved.needs = entry.needs;
    }
    if (entry.timeoutMs !== undefined) {
      resolved.timeoutMs = entry.timeoutMs;
    }
    commands[name] = resolved;
  }
  const docs = { mode: gates.docs.mode };
  if (gates.docs.command !== undefined) {
    docs.command = gates.docs.command;
  }
  const canonical = { source: { mode: 'required' }, code: { commands: commands }, docs: docs };
  if (gates.change !== undefined) {
    canonical.change = {
      mode: gates.change.mode,
      checks: gates.change.checks.slice(),
      base: gates.change.base,
      paths: {
        code: gates.change.paths.code.slice(),
        tests: gates.change.paths.tests.slice(),
        docs: gates.change.paths.docs.slice(),
        notes: gates.change.paths.notes.slice(),
      },
      ignore: gates.change.ignore.slice(),
    };
  }
  return canonical;
}

function isNonBlankString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isStringList(value, allowEmpty) {
  if (!Array.isArray(value)) {
    return false;
  }
  if (!allowEmpty && value.length === 0) {
    return false;
  }
  for (const item of value) {
    if (!isNonBlankString(item)) {
      return false;
    }
  }
  return true;
}

function changeProblem(change) {
  if (!isRecord(change)) {
    return 'gates.change must be an object';
  }
  if (!hasOnlyKeys(change, ['mode', 'checks', 'base', 'paths', 'ignore'])) {
    return 'gates.change contains unknown keys';
  }
  if (!isMode(change.mode)) {
    return 'gates.change.mode is invalid';
  }
  if (!Array.isArray(change.checks)) {
    return 'gates.change.checks is invalid';
  }
  for (const check of change.checks) {
    if (!CHANGE_CHECKS.includes(check)) {
      return 'invalid change check: ' + check;
    }
  }
  if (change.mode !== 'off' && change.checks.length === 0) {
    return 'gates.change.checks must not be empty unless mode is off';
  }
  if (!isNonBlankString(change.base)) {
    return 'gates.change.base is invalid';
  }
  if (!isRecord(change.paths) || !hasOnlyKeys(change.paths, CHANGE_PATH_GROUPS)) {
    return 'gates.change.paths is invalid';
  }
  for (const group of CHANGE_PATH_GROUPS) {
    if (!isStringList(change.paths[group], false)) {
      return 'gates.change.paths.' + group + ' is invalid';
    }
  }
  if (!isStringList(change.ignore, true)) {
    return 'gates.change.ignore is invalid';
  }
  return undefined;
}

function gatesProblem(gates) {
  if (!isRecord(gates)) {
    return 'gates must be an object';
  }
  if (!hasOnlyKeys(gates, ['source', 'code', 'docs', 'change'])) {
    return 'gates has unknown keys';
  }
  if (!isRecord(gates.source) || !hasOnlyKeys(gates.source, ['mode']) || gates.source.mode !== 'required') {
    return 'gates.source.mode must be required';
  }
  if (!isRecord(gates.code) || !hasOnlyKeys(gates.code, ['commands']) || !isRecord(gates.code.commands)) {
    return 'gates.code.commands must be an object';
  }
  for (const name of Object.keys(gates.code.commands)) {
    if (!COMMAND_NAMES.includes(name)) {
      return 'unknown code command: ' + name;
    }
    const entry = gates.code.commands[name];
    if (!isRecord(entry) || !hasOnlyKeys(entry, ['command', 'mode', 'needs', 'timeoutMs'])) {
      return 'invalid code command entry: ' + name;
    }
    if (!Object.prototype.hasOwnProperty.call(entry, 'command')) {
      return 'code command has no command field: ' + name;
    }
    if (entry.command !== null && typeof entry.command !== 'string') {
      if (!Array.isArray(entry.command) || entry.command.length === 0) {
        return 'code command must be a string, non-empty string array or null: ' + name;
      }
      for (const command of entry.command) {
        if (typeof command !== 'string' || command.length === 0) {
          return 'code command array must contain non-empty strings: ' + name;
        }
      }
    } else if (entry.command !== null && entry.command.length === 0) {
      return 'code command must be a string, non-empty string array or null: ' + name;
    }
    if (!isMode(entry.mode)) {
      return 'invalid code command mode: ' + name;
    }
    if (entry.needs !== undefined && (typeof entry.needs !== 'string' || entry.needs.length === 0)) {
      return 'invalid code command needs: ' + name;
    }
    if (entry.timeoutMs !== undefined && (!Number.isInteger(entry.timeoutMs) || entry.timeoutMs <= 0)) {
      return 'invalid code command timeoutMs: ' + name;
    }
  }
  if (!isRecord(gates.docs) || !hasOnlyKeys(gates.docs, ['mode', 'command'])) {
    return 'gates.docs is invalid';
  }
  if (!isMode(gates.docs.mode)) {
    return 'gates.docs.mode is invalid';
  }
  if (gates.docs.command !== undefined && (typeof gates.docs.command !== 'string' || gates.docs.command.length === 0)) {
    return 'gates.docs.command is invalid';
  }
  if (gates.change !== undefined) {
    const problem = changeProblem(gates.change);
    if (problem !== undefined) {
      return problem;
    }
  }
  return undefined;
}

function hashGates(gates) {
  return createHash('sha256').update(JSON.stringify(canonicalGates(gates))).digest('hex');
}

function loadSnapshot() {
  let text;
  try {
    text = readFileSync(SNAPSHOT_FILE, 'utf8');
  } catch (error) {
    return { error: 'cannot read scripts/dab-gates.json: ' + error.message };
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return { error: 'scripts/dab-gates.json is not valid JSON' };
  }
  if (!isRecord(value)) {
    return { error: 'scripts/dab-gates.json is not a JSON object' };
  }
  if (value.version !== 1) {
    return { error: 'unsupported gate snapshot version' };
  }
  const generated = value.generated;
  if (!isRecord(generated)
    || !isDabVersion(generated.dabVersion)
    || !isHex64(generated.sha256)) {
    return { error: 'gate snapshot generated metadata is invalid (dabVersion must be semver)' };
  }
  const problem = gatesProblem(value.gates);
  if (problem !== undefined) {
    return { error: 'gate snapshot is invalid: ' + problem };
  }
  if (hashGates(value.gates) !== generated.sha256) {
    return { error: 'gate snapshot gates hash does not match generated.sha256' };
  }
  return { gates: canonicalGates(value.gates), dabVersion: generated.dabVersion };
}

function normalizeCommand(command) {
  if (process.platform !== 'win32') {
    return command;
  }
  for (const pair of WINDOWS_WRAPPERS) {
    const posix = pair[0];
    const windows = pair[1];
    if (command === posix) {
      return windows;
    }
    if (command.startsWith(posix + ' ') || command.startsWith(posix + '\\t')) {
      return windows + command.slice(posix.length);
    }
  }
  return command;
}

function shellQuote(value) {
  let safe = value.length > 0;
  for (const character of value) {
    if (!SAFE_TOKENS.includes(character)) {
      safe = false;
      break;
    }
  }
  if (safe) {
    return value;
  }
  if (process.platform === 'win32') {
    return '"' + value + '"';
  }
  let escaped = '';
  for (const character of value) {
    if (character === '"' || character === '$' || character.charCodeAt(0) === 92 || character.charCodeAt(0) === 96) {
      escaped += String.fromCharCode(92);
    }
    escaped += character;
  }
  return '"' + escaped + '"';
}

// DAB_BIN is an executable path, not a shell snippet; it is quoted as one
// argument and always runs with the project root as cwd.
function resolveDab(expectedVersion) {
  const fromEnv = process.env.DAB_BIN;
  if (typeof fromEnv === 'string' && fromEnv.trim().length > 0) {
    return shellQuote(fromEnv);
  }
  const binaryName = process.platform === 'win32' ? 'dab.cmd' : 'dab';
  const local = join(PROJECT_ROOT, 'node_modules', '.bin', binaryName);
  if (existsSync(local)) {
    return shellQuote(local);
  }
  if (isDabVersion(expectedVersion)) {
    return 'npx --yes ' + DAB_PACKAGE + '@' + expectedVersion;
  }
  return undefined;
}

function readDabVersion(command) {
  const probe = spawnSync(command + ' --version', {
    shell: true,
    encoding: 'utf8',
    cwd: PROJECT_ROOT,
  });
  if (probe.status !== 0) {
    return undefined;
  }
  const first = String(probe.stdout || '').trim().split(/\\s+/)[0];
  return isDabVersion(first) ? first : undefined;
}

function errorMessage(error) {
  if (error !== null && typeof error === 'object' && typeof error.message === 'string') {
    return error.message;
  }
  return String(error);
}

function summarize(stdout, stderr) {
  const text = (stdout + stderr).trim();
  if (text.length <= MAX_OUTPUT) {
    return text;
  }
  return text.slice(text.length - MAX_OUTPUT);
}

function appendTail(current, chunk) {
  const next = current + chunk;
  if (next.length <= MAX_OUTPUT) {
    return next;
  }
  return next.slice(next.length - MAX_OUTPUT);
}

function runCommand(command, timeoutMs) {
  return new Promise(function (resolve) {
    const started = Date.now();
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timer;
    const finish = function (value) {
      if (settled) {
        return;
      }
      settled = true;
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      value.durationMs = Date.now() - started;
      value.stdout = stdout;
      value.stderr = stderr;
      resolve(value);
    };
    let child;
    const detached = timeoutMs !== undefined && timeoutMs > 0 && process.platform !== 'win32';
    try {
      child = spawn(command, {
        shell: true,
        cwd: PROJECT_ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: detached,
      });
    } catch (error) {
      finish({ error: error });
      return;
    }
    const killTree = function (signal) {
      if (child.pid === undefined) {
        return;
      }
      if (process.platform === 'win32') {
        child.kill(signal);
        return;
      }
      try {
        process.kill(-child.pid, signal);
      } catch {
        try {
          child.kill(signal);
        } catch {
          // The process may already have exited; close still settles it.
        }
      }
    };
    if (timeoutMs !== undefined && timeoutMs > 0) {
      timer = setTimeout(function () {
        killTree('SIGTERM');
        const killTimer = setTimeout(function () {
          killTree('SIGKILL');
        }, 250);
        killTimer.unref();
        finish({ timedOut: true, exitCode: 124 });
      }, timeoutMs);
    }
    child.stdout.on('data', function (chunk) {
      stdout = appendTail(stdout, chunk.toString());
      if (!jsonMode) {
        process.stdout.write(chunk);
      }
    });
    child.stderr.on('data', function (chunk) {
      stderr = appendTail(stderr, chunk.toString());
      if (!jsonMode) {
        process.stderr.write(chunk);
      }
    });
    child.on('error', function (error) {
      finish({ error: error });
    });
    child.on('close', function (code) {
      finish({ exitCode: code === null ? 1 : code });
    });
  });
}

function result(fields) {
  const item = {
    gate: fields.gate,
    status: fields.status,
    durationMs: fields.durationMs,
  };
  if (fields.name !== undefined) {
    item.name = fields.name;
  }
  if (fields.mode !== undefined) {
    item.mode = fields.mode;
  }
  if (fields.command !== undefined) {
    item.command = fields.command;
  }
  if (fields.exitCode !== undefined) {
    item.exitCode = fields.exitCode;
  }
  if (fields.message !== undefined) {
    item.message = fields.message;
  }
  if (fields.output !== undefined && fields.output.length > 0) {
    item.output = fields.output;
  }
  return item;
}

async function runGateCommand(gate, name, command, mode, needs, timeoutMs) {
  if (command === null) {
    return result({
      gate: gate,
      name: name,
      mode: mode,
      status: 'CONFIG',
      durationMs: 0,
      message: needs === undefined ? 'command needs project configuration' : needs,
    });
  }
  const normalized = normalizeCommand(command);
  const outcome = await runCommand(normalized, timeoutMs);
  if (outcome.timedOut === true) {
    return result({
      gate: gate,
      name: name,
      mode: mode,
      command: normalized,
      status: 'TIMEOUT',
      exitCode: 124,
      durationMs: outcome.durationMs,
      output: summarize(outcome.stdout, outcome.stderr),
    });
  }
  if (outcome.error !== undefined) {
    return result({
      gate: gate,
      name: name,
      mode: mode,
      command: normalized,
      status: 'ERROR',
      durationMs: outcome.durationMs,
      message: 'command could not start: ' + errorMessage(outcome.error),
    });
  }
  const succeeded = outcome.exitCode === 0;
  const status = succeeded ? 'PASS' : (mode === 'required' ? 'FAIL' : 'WARN');
  return result({
    gate: gate,
    name: name,
    mode: mode,
    command: normalized,
    status: status,
    exitCode: outcome.exitCode,
    durationMs: outcome.durationMs,
    output: summarize(outcome.stdout, outcome.stderr),
  });
}

async function runGate(gate, name, command, mode, needs, timeoutMs) {
  if (mode === 'off') {
    return [result({
      gate: gate,
      name: name,
      mode: mode,
      status: 'SKIP',
      durationMs: 0,
      message: 'gate is disabled by mode: off',
    })];
  }
  if (command === null) {
    return [await runGateCommand(gate, name, command, mode, needs, timeoutMs)];
  }
  const commands = Array.isArray(command) ? command : [command];
  const started = Date.now();
  const results = [];
  for (let index = 0; index < commands.length; index += 1) {
    const remaining = timeoutMs === undefined
      ? undefined
      : timeoutMs - (Date.now() - started);
    if (remaining !== undefined && remaining <= 0) {
      results.push(result({
        gate: gate,
        name: commands.length === 1 ? name : name + '[' + index + ']',
        mode: mode,
        status: 'SKIP',
        durationMs: 0,
        message: 'timeout budget exhausted',
      }));
      continue;
    }
    const item = await runGateCommand(
      gate,
      commands.length === 1 ? name : name + '[' + index + ']',
      commands[index],
      mode,
      needs,
      remaining,
    );
    results.push(item);
    if (item.status === 'TIMEOUT') {
      for (let rest = index + 1; rest < commands.length; rest += 1) {
        results.push(result({
          gate: gate,
          name: name + '[' + rest + ']',
          mode: mode,
          status: 'SKIP',
          durationMs: 0,
          message: 'timeout budget exhausted',
        }));
      }
      break;
    }
  }
  return results;
}

function toPosixPath(value) {
  let path = process.platform === 'win32' ? value.split(BACKSLASH).join('/') : value;
  if (path.startsWith('./')) {
    path = path.slice(2);
  }
  return path;
}

const DOT_SENTINEL = '\\u0001';

function dotAwareGlobPath(value) {
  return value.split('/').map(function (segment) {
    return segment.startsWith('.') ? DOT_SENTINEL + segment : segment;
  }).join('/');
}

function matchesChangePath(path, pattern) {
  return posix.matchesGlob(path, pattern)
    || posix.matchesGlob(dotAwareGlobPath(path), dotAwareGlobPath(pattern));
}

function matchesAny(path, patterns) {
  for (const pattern of patterns) {
    if (matchesChangePath(path, toPosixPath(pattern))) {
      return true;
    }
  }
  return false;
}

function classifyChangePaths(paths, change) {
  const changes = { code: [], tests: [], docs: [], notes: [], ignored: [], other: [] };
  for (const raw of paths) {
    const path = toPosixPath(raw);
    if (path.length === 0) {
      continue;
    }
    if (matchesAny(path, change.ignore)) {
      changes.ignored.push(path);
    } else if (matchesAny(path, change.paths.tests)) {
      changes.tests.push(path);
    } else if (matchesAny(path, change.paths.notes)) {
      changes.notes.push(path);
    } else if (matchesAny(path, change.paths.docs)) {
      changes.docs.push(path);
    } else if (matchesAny(path, change.paths.code)) {
      changes.code.push(path);
    } else {
      changes.other.push(path);
    }
  }
  return changes;
}

function displayUnclassified(paths) {
  const shown = paths.slice(0, 5).map(function (path) {
    return JSON.stringify(path);
  });
  const suffix = paths.length > shown.length
    ? ' and ' + (paths.length - shown.length) + ' more'
    : '';
  return shown.join(', ') + suffix;
}

function readGit(args) {
  const outcome = spawnSync('git', args, {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
    maxBuffer: MAX_GIT_OUTPUT,
  });
  if (outcome.error !== undefined && outcome.error !== null) {
    return { error: errorMessage(outcome.error) };
  }
  if (outcome.status !== 0) {
    const stderr = (outcome.stderr || '').replace(/\\r/g, '').trim();
    const stdout = (outcome.stdout || '').replace(/\\r/g, '').trim();
    return { error: stderr || stdout || ('git exited with code ' + outcome.status) };
  }
  return { stdout: outcome.stdout || '' };
}

function collectChangePaths(change) {
  const override = process.env.DAB_CHANGE_BASE;
  let base = change.base;
  if (override !== undefined) {
    const trimmed = override.trim();
    if (trimmed.length === 0) {
      return { paths: [], error: 'DAB_CHANGE_BASE is empty' };
    }
    base = trimmed;
  }
  // Keep an option-like base a revision: without '--', git parses it as an
  // option and can return a merge base, turning a bad config into a false PASS.
  const mergeBaseResult = readGit(['merge-base', '--', base, 'HEAD']);
  if (mergeBaseResult.error !== undefined) {
    return {
      paths: [],
      error: "cannot resolve change base '" + base + "': " + mergeBaseResult.error,
    };
  }
  const mergeBase = mergeBaseResult.stdout.replace(/\\r/g, '').trim();
  if (mergeBase.length === 0) {
    return {
      paths: [],
      error: "cannot resolve change base '" + base + "': git merge-base produced no commit",
    };
  }
  const diffs = [
    {
      label: 'committed changes',
      args: [
        'diff', '--name-only', '-z', '--diff-filter=ACMR', '--relative',
        mergeBase + '...HEAD',
      ],
    },
    {
      label: 'staged changes',
      args: [
        'diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR', '--relative',
      ],
    },
    {
      label: 'unstaged changes',
      args: [
        'diff', '--name-only', '-z', '--diff-filter=ACMR', '--relative',
      ],
    },
    {
      label: 'untracked changes',
      args: ['ls-files', '--others', '--exclude-standard', '-z'],
    },
  ];
  const names = [];
  for (const diff of diffs) {
    const outcome = readGit(diff.args);
    if (outcome.error !== undefined) {
      return { paths: [], error: 'cannot read ' + diff.label + ': ' + outcome.error };
    }
    for (const name of outcome.stdout.split('\\0')) {
      if (name.length > 0) {
        names.push(name);
      }
    }
  }
  return { paths: Array.from(new Set(names)).sort() };
}

function runChangeGate(change) {
  if (change === undefined) {
    return result({
      gate: 'change',
      status: 'SKIP',
      durationMs: 0,
      message: 'change gate is not configured',
    });
  }
  if (change.mode === 'off') {
    return result({
      gate: 'change',
      mode: 'off',
      status: 'SKIP',
      durationMs: 0,
      message: 'change gate is disabled by mode: off',
    });
  }
  const started = Date.now();
  const collected = collectChangePaths(change);
  const durationMs = Date.now() - started;
  if (collected.error !== undefined) {
    return result({
      gate: 'change',
      mode: change.mode,
      command: 'git diff',
      status: 'CONFIG',
      durationMs: durationMs,
      message: 'cannot evaluate change gate: ' + collected.error,
    });
  }
  const changes = classifyChangePaths(collected.paths, change);
  const hasCode = changes.code.length > 0;
  const configured = [];
  for (const check of CHANGE_CHECKS) {
    if (change.checks.includes(check)) {
      configured.push(check);
    }
  }
  const missing = hasCode
    ? configured.filter(function (check) {
      return changes[check].length === 0;
    })
    : [];
  const parts = [];
  if (missing.length > 0) {
    parts.push('missing ' + missing.join(', ') + ' changes for code changes');
  }
  if (changes.other.length > 0) {
    parts.push(
      'unclassified changes: ' + displayUnclassified(changes.other)
      + '; add them to change.paths or change.ignore',
    );
  }
  if (parts.length > 0) {
    return result({
      gate: 'change',
      mode: change.mode,
      command: 'git diff',
      status: change.mode === 'required' ? 'FAIL' : 'WARN',
      exitCode: 0,
      durationMs: durationMs,
      message: parts.join('; '),
    });
  }
  return result({
    gate: 'change',
    mode: change.mode,
    command: 'git diff',
    status: 'PASS',
    exitCode: 0,
    durationMs: durationMs,
    message: hasCode
      ? 'code changes include configured ' + configured.join(', ') + ' changes'
      : 'no code changes; change checks skipped',
  });
}

async function runSourceGate(expectedVersion) {
  const dab = resolveDab(expectedVersion);
  if (dab === undefined) {
    return result({
      gate: 'source',
      mode: 'required',
      status: 'ERROR',
      durationMs: 0,
      message: 'DAB binary not found; install the pinned @saydone/dab version or set DAB_BIN',
    });
  }
  if (readDabVersion(dab) === undefined) {
    return result({
      gate: 'source',
      mode: 'required',
      status: 'CONFIG',
      durationMs: 0,
      message: 'DAB binary version cannot be read; install a working pinned binary or set DAB_BIN',
    });
  }
  const command = dab + ' detect --strict';
  const outcome = await runCommand(command);
  if (outcome.error !== undefined) {
    return result({
      gate: 'source',
      mode: 'required',
      command: command,
      status: 'ERROR',
      durationMs: outcome.durationMs,
      message: 'source gate could not start: ' + errorMessage(outcome.error),
    });
  }
  return result({
    gate: 'source',
    mode: 'required',
    command: command,
    status: outcome.exitCode === 0 ? 'PASS' : 'FAIL',
    exitCode: outcome.exitCode,
    durationMs: outcome.durationMs,
    output: summarize(outcome.stdout, outcome.stderr),
  });
}

async function runConfiguredGates(gates, results) {
  const names = COMMAND_NAMES.filter(function (name) {
    return Object.prototype.hasOwnProperty.call(gates.code.commands, name);
  });
  if (names.length === 0) {
    results.push(result({
      gate: 'code',
      status: 'WARN',
      durationMs: 0,
      message: 'no code commands are configured; run dab normalize or add commands to .agents/gates.yaml',
    }));
  }
  for (const name of names) {
    const entry = gates.code.commands[name];
    results.push(...await runGate('code', name, entry.command, entry.mode, entry.needs, entry.timeoutMs));
  }

  if (gates.docs.mode === 'off') {
    results.push(result({
      gate: 'docs',
      mode: 'off',
      status: 'SKIP',
      durationMs: 0,
      message: 'docs gate is disabled by mode: off',
    }));
  } else if (gates.docs.command === undefined) {
    // Design 6.1: no project docs command is SKIP, never a failure; generated
    // docs and practice content are already covered by the source gate.
    results.push(result({
      gate: 'docs',
      mode: gates.docs.mode,
      status: 'SKIP',
      durationMs: 0,
      message: 'no docs command configured; generated docs are covered by the source gate',
    }));
  } else {
    results.push(...await runGate('docs', undefined, gates.docs.command, gates.docs.mode, undefined));
  }

  // The change gate is the last dimension and never short-circuits the others.
  // An absent section is an old snapshot and stays off.
  results.push(runChangeGate(gates.change));
}

function resolveExitCode(results, strict) {
  let code = 0;
  for (const item of results) {
    if (item.status === 'ERROR') {
      code = 2;
      continue;
    }
    if (item.status === 'CONFIG') {
      // Any CONFIG means a required command is unresolved or the snapshot is
      // invalid; it is a configuration failure, never a pass or a warning.
      code = 2;
      continue;
    }
    if (item.status === 'FAIL' || item.status === 'TIMEOUT') {
      code = Math.max(code, 1);
      continue;
    }
    if (item.status === 'WARN' && strict) {
      code = Math.max(code, 1);
    }
  }
  return code;
}

function topStatus(results, strict) {
  if (results.some((item) => (
    item.status === 'FAIL'
    || item.status === 'CONFIG'
    || item.status === 'ERROR'
    || item.status === 'TIMEOUT'
    || (strict && item.status === 'WARN')
  ))) {
    return 'fail';
  }
  if (results.every((item) => item.status === 'SKIP')) {
    return 'skip';
  }
  if (results.some((item) => item.status === 'WARN')) {
    return 'pass-with-warnings';
  }
  return 'pass';
}

function jsonGate(item, strict) {
  const mode = item.mode === undefined ? null : item.mode;
  return {
    id: item.name === undefined ? item.gate : item.gate + '.' + item.name,
    status: item.status.toLowerCase(),
    required: item.mode === 'required',
    mode: mode,
    enforced: item.mode === 'required' || (strict && mode !== null && mode !== 'off'),
    command: item.command === undefined ? null : item.command,
    exitCode: item.exitCode === undefined ? null : item.exitCode,
    durationMs: item.durationMs,
    warnings: item.status === 'WARN'
      ? [{
          gate: item.gate,
          name: item.name === undefined ? null : item.name,
          mode: mode,
          message: item.message === undefined ? null : item.message,
        }]
      : [],
  };
}

function printResult(item) {
  const label = item.name === undefined ? item.gate : item.gate + '.' + item.name;
  let line = 'GATE ' + label + ' ' + item.status;
  if (item.command !== undefined) {
    line += ' (' + item.command + ')';
  }
  // The change gate's WARN/FAIL is synthetic, not a command exit; showing
  // 'exit 0' would contradict the status. JSON keeps exitCode for stability.
  if (item.exitCode !== undefined && item.gate !== 'change') {
    line += ' exit ' + item.exitCode;
  }
  line += ' ' + item.durationMs + 'ms';
  process.stdout.write(line + '\\n');
  if (item.message !== undefined) {
    process.stdout.write('  ' + item.message + '\\n');
  }
}

async function main() {
  const args = process.argv.slice(2);
  let strict = false;
  for (const argument of args) {
    if (argument === '--json') {
      jsonMode = true;
    } else if (argument === '--strict') {
      strict = true;
    } else {
      process.stderr.write('dab-check: unknown argument: ' + argument + '\\n');
      process.exitCode = 2;
      return;
    }
  }

  const results = [];
  const nodeProblem = nodeVersionProblem();
  if (nodeProblem !== undefined) {
    results.push(result({
      gate: 'config',
      name: 'node',
      mode: 'required',
      status: 'CONFIG',
      durationMs: 0,
      message: nodeProblem,
    }));
  } else {
    const loaded = loadSnapshot();

    results.push(await runSourceGate(
      loaded.error === undefined ? loaded.dabVersion : undefined,
    ));
    if (loaded.error !== undefined) {
      results.push(result({
        gate: 'config',
        name: 'snapshot',
        mode: 'required',
        status: 'CONFIG',
        durationMs: 0,
        message: loaded.error + '; run dab normalize',
      }));
    } else {
      await runConfiguredGates(loaded.gates, results);
    }
  }

  const exitCode = resolveExitCode(results, strict);
  const status = topStatus(results, strict);
  if (jsonMode) {
    const payload = {
      schemaVersion: 1,
      status: status,
      gates: results.map((item) => jsonGate(item, strict)),
      ok: exitCode === 0,
    };
    process.stdout.write(JSON.stringify(payload, null, 2) + '\\n');
  } else {
    for (const item of results) {
      printResult(item);
    }
    const label = status === 'pass-with-warnings' ? 'PASS (warnings)' : status.toUpperCase();
    process.stdout.write('GATE RESULT ' + label + ' exit ' + exitCode + '\\n');
  }
  process.exitCode = exitCode;
}

main().catch(function (error) {
  process.stderr.write('dab-check: ' + errorMessage(error) + '\\n');
  process.exitCode = 2;
});
`;

export function renderGateRunner(version: string): string {
  const marker = formatGateRunnerMarker({
    version,
    sha256: sha256(GATE_RUNNER_BODY),
  });
  return `${marker}\n${GATE_RUNNER_BODY}`;
}
