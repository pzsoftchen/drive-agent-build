import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { governanceIgnoredPaths, governanceUncheckedPaths, resolveGateChangeConfig } from '../core/change-gate.ts';
import type { Diagnostic, DiagnosticSeverity } from '../core/diagnostics.ts';
import { readTextFile } from '../core/fs-atomic.ts';
import { resolveGateCommand } from '../core/gate-artifacts.ts';
import { resolveGateChangeBase } from '../init/change-base.ts';
import {
  GATE_CONFIG_PATH,
  GATE_RUNNER_PATH,
  GATE_SNAPSHOT_PATH,
  planGateArtifacts,
  type GateArtifactStatus,
} from '../init/gate-artifacts.ts';
import { selectGateStack } from '../init/gate-templates.ts';
import {
  GATE_COMMAND_NAMES,
  type GateCommandName,
  type GateConfig,
} from '../model/gates.ts';
import type { ScanResult } from '../init/scanner.ts';
import type { ChecklistEntry, ChecklistStatus } from './checklist.ts';

const NEXT_NORMALIZE = 'dab normalize';
const NEXT_EDIT_CONFIG = 'edit .agents/gates.yaml';
const NEXT_MANUAL_PATH = 'resolve the path conflict manually';
const CI_LABEL = 'CI';

type ArtifactKind = 'config' | 'runner' | 'snapshot';

interface ArtifactSpec {
  kind: ArtifactKind;
  path: string;
}

/** Artifact rows always render in this order for stable JSON and human output. */
const ARTIFACT_SPECS: readonly ArtifactSpec[] = [
  { kind: 'config', path: GATE_CONFIG_PATH },
  { kind: 'runner', path: GATE_RUNNER_PATH },
  { kind: 'snapshot', path: GATE_SNAPSHOT_PATH },
];

const ARTIFACT_BY_PATH = new Map(
  ARTIFACT_SPECS.map((spec) => [spec.path, spec] as const),
);

/**
 * Verification warnings that describe preserved or user-owned state instead
 * of a missing or stale DAB-managed artifact. `dab detect --strict` keeps them
 * informational; every other verification warning fails strict.
 */
export const VERIFICATION_NON_STRICT_WARNING_CODES: ReadonlySet<string> = new Set([
  'verification.runner-modified',
  'verification.runner-unversioned',
  'verification.runner-newer',
  'verification.snapshot-modified',
  'verification.snapshot-unversioned',
  'verification.snapshot-newer',
  'verification.ci-missing',
  // No commands were detected and none were authored: the runner reports the
  // same state as a warning, so detect must not turn it into a strict failure.
  'verification.commands-empty',
]);

const REQUIRED_SCANNED_COMMANDS: ReadonlySet<GateCommandName> = new Set([
  'test',
  'typecheck',
]);

/**
 * The gate loader reports `gate.*` codes for config parse/schema/read
 * failures. Detect reports them under the documented Verification group so no
 * authored-config error falls through to the generic Safety grouping.
 */
export function mapGateDiagnosticCode(code: string): string {
  return code.startsWith('gate.')
    ? `verification.${code.slice('gate.'.length)}`
    : code;
}

export interface VerificationCheckResult {
  entries: ChecklistEntry[];
  diagnostics: Diagnostic[];
}

interface ArtifactRow {
  status: ChecklistStatus;
  details: string[];
  next?: string;
  /** A plan diagnostic already describes this row. */
  fromDiagnostic: boolean;
}

const STATUS_RANK: Record<ChecklistStatus, number> = {
  importable: 0,
  ok: 1,
  missing: 2,
  warn: 2,
  error: 3,
};

function severityStatus(severity: DiagnosticSeverity): ChecklistStatus {
  switch (severity) {
    case 'error':
      return 'error';
    case 'warning':
      return 'warn';
    case 'info':
      return 'ok';
  }
}

function artifactNoun(kind: ArtifactKind): string {
  switch (kind) {
    case 'config':
      return 'gate configuration';
    case 'runner':
      return 'gate runner';
    case 'snapshot':
      return 'gate snapshot';
  }
}

function nextForCode(code: string): string | undefined {
  if (code === 'verification.artifact-path') {
    return NEXT_MANUAL_PATH;
  }
  if (code.endsWith('-missing') || code.endsWith('-stale')) {
    return NEXT_NORMALIZE;
  }
  if (
    code === 'verification.config-invalid'
    || code === 'verification.config-unreadable'
    || code === 'verification.config-yaml'
  ) {
    return NEXT_EDIT_CONFIG;
  }
  return undefined;
}

function hintForCode(code: string): string | undefined {
  if (code.endsWith('-missing')) {
    return 'Run dab normalize to create the missing gate artifact.';
  }
  if (code.endsWith('-stale')) {
    return 'Run dab normalize to refresh the unmodified generated artifact.';
  }
  if (
    code.endsWith('-modified')
    || code.endsWith('-unversioned')
    || code.endsWith('-newer')
  ) {
    return 'Review the file manually; dab normalize preserves modified, unversioned and newer artifacts.';
  }
  if (code === 'verification.artifact-path') {
    return 'Resolve the path conflict manually; DAB never writes through it.';
  }
  if (code.startsWith('verification.config-') || code === 'verification.starter-invalid') {
    return 'Fix .agents/gates.yaml; DAB never overwrites the authored file.';
  }
  return undefined;
}

function stateCode(kind: ArtifactKind, status: GateArtifactStatus): string | undefined {
  switch (status) {
    case 'current':
      return undefined;
    case 'missing':
      return `verification.${kind}-missing`;
    case 'stale':
      return kind === 'config'
        ? 'verification.config-invalid'
        : `verification.${kind}-stale`;
    case 'modified':
      return kind === 'config'
        ? 'verification.config-invalid'
        : `verification.${kind}-modified`;
    case 'unversioned':
      return kind === 'config'
        ? 'verification.config-invalid'
        : `verification.${kind}-unversioned`;
    case 'newer':
      return kind === 'config'
        ? 'verification.config-invalid'
        : `verification.${kind}-newer`;
  }
}

function stateMessage(
  spec: ArtifactSpec,
  status: GateArtifactStatus,
  version: string,
): string {
  const path = spec.path;
  const noun = artifactNoun(spec.kind);
  switch (status) {
    case 'current':
      return spec.kind === 'config' ? 'version 1' : `version ${version}`;
    case 'missing':
      return `${noun} is missing: ${path}`;
    case 'stale':
      return spec.kind === 'snapshot'
        ? `gate snapshot is stale and does not match ${GATE_CONFIG_PATH}`
        : `${noun} is older than DAB ${version}`;
    case 'modified':
      return `${noun} was modified and is preserved: ${path}`;
    case 'unversioned':
      return `${noun} has no managed marker and is preserved: ${path}`;
    case 'newer':
      return `${noun} was generated by a newer DAB and is preserved: ${path}`;
  }
}

function mergeRow(
  rows: Map<string, ArtifactRow>,
  path: string,
  status: ChecklistStatus,
  detail: string | undefined,
  next: string | undefined,
  fromDiagnostic: boolean,
): void {
  const current = rows.get(path);
  if (current === undefined) {
    rows.set(path, {
      status,
      details: detail === undefined ? [] : [detail],
      ...(next === undefined ? {} : { next }),
      fromDiagnostic,
    });
    return;
  }
  if (STATUS_RANK[status] > STATUS_RANK[current.status]) {
    current.status = status;
  }
  if (detail !== undefined && !current.details.includes(detail)) {
    current.details.push(detail);
  }
  if (current.next === undefined && next !== undefined) {
    current.next = next;
  }
  if (fromDiagnostic) {
    current.fromDiagnostic = true;
  }
}

const CI_FILE_CANDIDATES = [
  '.gitlab-ci.yml',
  '.gitlab-ci.yaml',
  'Jenkinsfile',
  '.travis.yml',
  'azure-pipelines.yml',
  'azure-pipelines.yaml',
  'bitbucket-pipelines.yml',
  '.drone.yml',
  'appveyor.yml',
  '.circleci/config.yml',
  '.buildkite/pipeline.yml',
  '.woodpecker.yml',
] as const;

const WORKFLOW_DIR = '.github/workflows';
const RUNNER_REFERENCE = /dab-check|@saydone\/dab|dab detect/;
const AUTOMATED_TRIGGERS = new Set(['push', 'pull_request', 'merge_group']);

async function fileReferencesRunner(root: string, relative: string): Promise<boolean> {
  try {
    return RUNNER_REFERENCE.test(await readTextFile(join(root, relative)));
  } catch {
    // CI wiring is advisory: an unreadable provider file simply does not
    // prove the runner is wired. The missing report stays a warning.
    return false;
  }
}

/**
 * Find a CI provider file that invokes the generated runner. The check is
 * provider-neutral: GitHub Actions is one candidate among several, and no CI
 * file is required or generated.
 */
interface CiWiring {
  file: string;
  state: 'automated' | 'manual-only' | 'unparseable';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function workflowTriggerState(text: string): CiWiring['state'] {
  let parsed: unknown;
  try {
    parsed = parseYaml(text);
  } catch {
    return 'unparseable';
  }
  if (!isRecord(parsed) || !Object.prototype.hasOwnProperty.call(parsed, 'on')) {
    return 'manual-only';
  }
  const on = parsed.on;
  let triggers: string[];
  if (typeof on === 'string') {
    triggers = [on];
  } else if (Array.isArray(on)) {
    triggers = on.filter((item): item is string => typeof item === 'string');
  } else if (isRecord(on)) {
    triggers = Object.keys(on);
  } else {
    triggers = [];
  }
  return triggers.some((trigger) => AUTOMATED_TRIGGERS.has(trigger))
    ? 'automated'
    : 'manual-only';
}

async function findCiWiring(root: string): Promise<CiWiring | undefined> {
  for (const file of CI_FILE_CANDIDATES) {
    if (await fileReferencesRunner(root, file)) {
      return { file, state: 'automated' };
    }
  }

  let names: string[];
  try {
    names = (await readdir(join(root, WORKFLOW_DIR), { withFileTypes: true }))
      .filter((entry) => entry.isFile() && /\.ya?ml$/.test(entry.name))
      .map((entry) => entry.name)
      .sort();
  } catch {
    names = [];
  }
  let candidate: CiWiring | undefined;
  for (const name of names) {
    const relative = `${WORKFLOW_DIR}/${name}`;
    if (!(await fileReferencesRunner(root, relative))) {
      continue;
    }
    let text: string;
    try {
      text = await readTextFile(join(root, relative));
    } catch {
      continue;
    }
    const wiring = { file: relative, state: workflowTriggerState(text) };
    if (wiring.state === 'automated') {
      return wiring;
    }
    candidate ??= wiring;
  }
  return candidate;
}

function commandNeedsConfig(
  entries: ChecklistEntry[],
  diagnostics: Diagnostic[],
  name: GateCommandName,
  needs: string | undefined,
): void {
  const detail = needs ?? 'command requires project configuration';
  diagnostics.push({
    code: 'verification.command-needs-config',
    severity: 'warning',
    message: `gate command ${name} requires project configuration: ${detail}`,
    file: GATE_CONFIG_PATH,
    hint: 'Edit .agents/gates.yaml with a command, Xcode scheme/destination, or Fastlane command, then run dab normalize.',
  });
  entries.push({
    group: 'Verification',
    label: `code.${name}`,
    status: 'warn',
    detail,
    next: NEXT_EDIT_CONFIG,
  });
}

/**
 * Check authored commands against the scanner.
 *
 * `mode: off` is an explicit waiver and matches the runner's SKIP before the
 * unresolved-command check. The scanner-selected required dimensions are
 * `test` and `typecheck`; dropping one while keeping advisory commands is a
 * wiring error, because the runner would silently stop checking it.
 */
function commandEntries(
  config: GateConfig,
  scan: ScanResult,
  diagnostics: Diagnostic[],
): ChecklistEntry[] {
  const entries: ChecklistEntry[] = [];
  const commands = config.gates.code.commands;
  const selection = selectGateStack(scan);
  const detected = selection.kind === 'commands' ? selection.commands : {};
  const configured = GATE_COMMAND_NAMES.filter((name) => commands[name] !== undefined);

  if (configured.length === 0) {
    if (selection.kind === 'needs-config') {
      // The scanner cannot infer a test command (Xcode, Maven/Gradle
      // ambiguity). An empty config must not turn that into a silent pass.
      commandNeedsConfig(entries, diagnostics, 'test', selection.needs);
      return entries;
    }
    const detectedNames = GATE_COMMAND_NAMES.filter(
      (name) => (detected[name] ?? '').trim().length > 0,
    );
    if (detectedNames.length === 0) {
      // An empty command set is allowed only when the scanner found nothing to
      // run. Report it with the runner's WARN parity instead of passing
      // silently, and keep it non-strict like the runner's warning.
      diagnostics.push({
        code: 'verification.commands-empty',
        severity: 'warning',
        message: 'no code commands are configured and none were detected',
        file: GATE_CONFIG_PATH,
        hint: 'Add test/build commands to .agents/gates.yaml.',
      });
      entries.push({
        group: 'Verification',
        label: 'code',
        status: 'warn',
        detail: 'no code commands detected; add test/build commands to .agents/gates.yaml',
      });
      return entries;
    }
    const message =
      `no code commands are configured; scanner-detected commands are not wired: ${
        detectedNames.join(', ')
      }`;
    diagnostics.push({
      code: 'verification.command-missing',
      severity: 'error',
      message,
      file: GATE_CONFIG_PATH,
      hint: 'Add the detected commands to .agents/gates.yaml; detect never treats a missing required command as a pass.',
    });
    entries.push({
      group: 'Verification',
      label: 'code',
      status: 'error',
      detail: message,
      next: NEXT_EDIT_CONFIG,
    });
    return entries;
  }

  for (const name of GATE_COMMAND_NAMES) {
    const command = commands[name];
    if (command !== undefined) {
      if (command.mode === 'off') {
        // The runner returns SKIP before checking whether the command is null,
        // so an off entry is a waiver for any command state.
        entries.push({
          group: 'Verification',
          label: `code.${name}`,
          status: 'ok',
          detail: 'SKIP: gate is disabled by mode: off',
        });
        continue;
      }
      if (command.command === null) {
        commandNeedsConfig(entries, diagnostics, name, command.needs);
        continue;
      }
      const resolved = resolveGateCommand(command).command;
      const detail = Array.isArray(resolved)
        ? `${resolved.length} commands: ${resolved.join(' | ')}`
        : (resolved ?? 'configured');
      entries.push({
        group: 'Verification',
        label: `code.${name}`,
        status: 'ok',
        detail,
      });
      continue;
    }

    const scanned = (detected[name] ?? '').trim();
    if (REQUIRED_SCANNED_COMMANDS.has(name) && scanned.length > 0) {
      const message =
        `required gate command ${name} is not configured; scanner detected: ${scanned}`;
      diagnostics.push({
        code: 'verification.command-missing',
        severity: 'error',
        message,
        file: GATE_CONFIG_PATH,
        hint: 'Add the detected command to .agents/gates.yaml, or set its mode to off as an explicit waiver; detect never treats a missing required command as a pass.',
      });
      entries.push({
        group: 'Verification',
        label: `code.${name}`,
        status: 'error',
        detail: message,
        next: NEXT_EDIT_CONFIG,
      });
      continue;
    }
    if (name === 'test' && selection.kind === 'needs-config') {
      commandNeedsConfig(entries, diagnostics, name, selection.needs);
    }
  }
  return entries;
}

/**
 * Report the optional change gate from the authored config. Detect never runs
 * git diff: local uncommitted state is a runner/CI concern, so this row only
 * proves the wiring and shows the resolved mode, checks and base. A config
 * without `change` is equivalent to off and stays non-strict.
 */
function changeEntry(config: GateConfig): {
  entry: ChecklistEntry;
  diagnostics: Diagnostic[];
} {
  const change = config.gates.change;
  if (change === undefined) {
    return {
      entry: {
        group: 'Verification',
        label: 'change',
        status: 'ok',
        detail: 'SKIP: change gate off',
      },
      diagnostics: [],
    };
  }
  const resolved = resolveGateChangeConfig(change);
  const checks = resolved.checks.length === 0 ? 'none' : resolved.checks.join(',');
  const governed = change.mode === 'off'
    ? []
    : governanceIgnoredPaths(change.ignore ?? []);
  const unchecked = change.mode === 'off'
    ? []
    : governanceUncheckedPaths(change.paths?.notes ?? [], {
      ignore: resolved.ignore,
      tests: resolved.paths.tests,
      docs: resolved.paths.docs,
    });
  const status = governed.length === 0 && unchecked.length === 0
    ? 'ok'
    : change.mode === 'required' ? 'error' : 'warn';
  const details = [`${resolved.mode}; ${checks}; base ${resolved.base}`];
  if (governed.length > 0) {
    details.push(`governance ignored: ${governed.join(', ')}`);
  }
  if (unchecked.length > 0) {
    details.push(`governance unchecked: ${unchecked.join(', ')}`);
  }
  const diagnostics: Diagnostic[] = [];
  if (governed.length > 0) {
    diagnostics.push({
      code: 'change.governance-ignored',
      severity: change.mode === 'required' ? 'error' : 'warning',
      file: '.agents/gates.yaml',
      message: `change.ignore hides DAB governance paths: ${governed.join(', ')}`,
      hint: 'Remove these paths from change.ignore and classify them in change.paths, or accept the governance risk explicitly.',
    });
  }
  if (unchecked.length > 0) {
    diagnostics.push({
      code: 'change.governance-unchecked',
      severity: change.mode === 'required' ? 'error' : 'warning',
      file: '.agents/gates.yaml',
      message: `change.paths.notes hides DAB governance paths: ${unchecked.join(', ')}`,
      hint: 'Move these paths from change.paths.notes to change.paths.code or change.paths.docs.',
    });
  }
  return {
    entry: {
      group: 'Verification',
      label: 'change',
      status,
      detail: details.join('; '),
      ...(status === 'ok' ? {} : { next: 'edit .agents/gates.yaml' }),
    },
    diagnostics,
  };
}

/**
 * Read-only inspection of `.agents/gates.yaml`, the generated runner and the
 * generated snapshot for the project-scope Verification checklist group.
 *
 * Artifact states and hashes come from `planGateArtifacts`, so detect,
 * init/normalize and the runner agree on what "modified", "stale" and "newer"
 * mean. Detect only reads: the plan is never applied, and `source` is not
 * executed here.
 */
export async function inspectVerification(input: {
  root: string;
  scan: ScanResult;
  version: string;
}): Promise<VerificationCheckResult> {
  const plan = await planGateArtifacts({
    root: input.root,
    scan: input.scan,
    version: input.version,
    changeBase: await resolveGateChangeBase(input.root),
  });
  const diagnostics: Diagnostic[] = [...input.scan.diagnostics];
  const rows = new Map<string, ArtifactRow>();
  const extraEntries: ChecklistEntry[] = [];

  for (const item of plan.diagnostics) {
    const diagnostic: Diagnostic = {
      ...item,
      code: mapGateDiagnosticCode(item.code),
    };
    diagnostics.push(diagnostic);
    const spec = diagnostic.file === undefined
      ? undefined
      : ARTIFACT_BY_PATH.get(diagnostic.file);
    if (spec === undefined) {
      // Do not hide a plan diagnostic that points outside the managed gate
      // artifacts; it still belongs to the Verification group.
      extraEntries.push({
        group: 'Verification',
        label: diagnostic.file ?? diagnostic.code,
        status: severityStatus(diagnostic.severity),
        detail: diagnostic.message,
      });
      continue;
    }
    mergeRow(
      rows,
      spec.path,
      severityStatus(diagnostic.severity),
      diagnostic.message,
      nextForCode(diagnostic.code),
      true,
    );
  }

  const states = new Map(plan.states.map((state) => [state.path, state.status] as const));
  for (const spec of ARTIFACT_SPECS) {
    const existing = rows.get(spec.path);
    if (existing?.fromDiagnostic === true) {
      continue;
    }
    // The plan always emits one state per artifact; a missing state means the
    // intended artifact was not inspected, so report it as missing.
    const status = states.get(spec.path) ?? 'missing';
    const code = stateCode(spec.kind, status);
    if (code === undefined) {
      mergeRow(
        rows,
        spec.path,
        'ok',
        stateMessage(spec, status, input.version),
        undefined,
        false,
      );
      continue;
    }
    const severity: DiagnosticSeverity = code === 'verification.config-invalid'
      ? 'error'
      : 'warning';
    const message = stateMessage(spec, status, input.version);
    diagnostics.push({
      code,
      severity,
      message,
      file: spec.path,
      ...(hintForCode(code) === undefined ? {} : { hint: hintForCode(code) }),
    });
    mergeRow(
      rows,
      spec.path,
      status === 'missing' ? 'missing' : severityStatus(severity),
      message,
      nextForCode(code),
      false,
    );
  }

  // The shared plan already loaded and validated the authored config; reuse
  // that exact object instead of a second read whose diagnostics could
  // diverge from the artifact states above.
  const commandRows = plan.config === undefined
    ? []
    : commandEntries(plan.config, input.scan, diagnostics);
  // An invalid authored config has no parsed change state; the config row
  // already reports the error, so no change row is invented for it.
  const changeInspection = plan.config === undefined
    ? undefined
    : changeEntry(plan.config);
  const changeRows = changeInspection === undefined ? [] : [changeInspection.entry];
  if (changeInspection !== undefined) {
    diagnostics.push(...changeInspection.diagnostics);
  }

  const ciWiring = await findCiWiring(input.root);
  let ciEntry: ChecklistEntry;
  if (ciWiring === undefined) {
    diagnostics.push({
      code: 'verification.ci-missing',
      severity: 'warning',
      message: 'no CI workflow calls scripts/dab-check.mjs',
      hint: 'Add `node scripts/dab-check.mjs --strict` to the project CI provider; DAB does not generate CI files.',
    });
    ciEntry = {
      group: 'Verification',
      label: CI_LABEL,
      status: 'warn',
      // The human checklist shows the detail, so the repair command belongs
      // here rather than only in the JSON diagnostics hint.
      detail: 'no CI call; add node scripts/dab-check.mjs --strict to a CI workflow',
      next: 'add node scripts/dab-check.mjs --strict to CI',
    };
  } else if (ciWiring.state === 'manual-only') {
    diagnostics.push({
      code: 'verification.ci-manual-only',
      severity: 'warning',
      file: ciWiring.file,
      message: `${ciWiring.file} calls DAB but has no push/pull_request/merge_group trigger`,
      hint: 'Add a push, pull_request or merge_group trigger so the DAB gate runs automatically.',
    });
    ciEntry = {
      group: 'Verification',
      label: CI_LABEL,
      status: 'warn',
      detail: `${ciWiring.file}; manual-only trigger`,
      next: `add a push, pull_request or merge_group trigger to ${ciWiring.file}`,
    };
  } else if (ciWiring.state === 'unparseable') {
    diagnostics.push({
      code: 'verification.ci-unparseable',
      severity: 'warning',
      file: ciWiring.file,
      message: `${ciWiring.file} calls DAB but its YAML cannot be parsed`,
      hint: 'Fix the workflow YAML and add a push, pull_request or merge_group trigger.',
    });
    ciEntry = {
      group: 'Verification',
      label: CI_LABEL,
      status: 'warn',
      detail: `${ciWiring.file}; workflow YAML is unparseable`,
      next: `fix the workflow YAML and trigger in ${ciWiring.file}`,
    };
  } else {
    ciEntry = {
      group: 'Verification',
      label: CI_LABEL,
      status: 'ok',
      detail: ciWiring.file,
    };
  }

  const entries: ChecklistEntry[] = [];
  for (const spec of ARTIFACT_SPECS) {
    const row = rows.get(spec.path);
    if (row === undefined) {
      continue;
    }
    entries.push({
      group: 'Verification',
      label: spec.path,
      status: row.status,
      ...(row.details.length === 0 ? {} : { detail: row.details.join('; ') }),
      ...(row.next === undefined ? {} : { next: row.next }),
    });
  }
  entries.push(...extraEntries, ...commandRows, ...changeRows, ciEntry);

  return { entries, diagnostics };
}
