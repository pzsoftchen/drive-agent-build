import { compareStrings } from '../core/compare.ts';
import type { AdoptionPhase } from '../init/adoption.ts';
import type { Scope } from '../model/scope.ts';

export type ChecklistStatus = 'ok' | 'missing' | 'warn' | 'error' | 'importable';

export interface ChecklistEntry {
  group: string;
  label: string;
  status: ChecklistStatus;
  detail?: string;
  file?: string;
  next?: string;
}

export type AgentActionKind = 'command' | 'skill' | 'edit' | 'manual';

export interface AgentAction {
  action: string;
  kind: AgentActionKind;
  command?: string;
  skill?: string;
  file?: string;
  reason: string;
  targets: string[];
  mutating: boolean;
  requiresApproval: boolean;
  blocked?: string;
}

export interface Checklist {
  scope: Scope;
  root: string;
  profile?: string;
  phase: AdoptionPhase;
  entries: ChecklistEntry[];
  score: { ok: number; total: number; percent: number };
  nextActions: string[];
  agentActions: AgentAction[];
}

export interface ChecklistInput {
  scope: Scope;
  root: string;
  profile?: string;
  phase: AdoptionPhase;
  entries: ChecklistEntry[];
}

/**
 * Canonical group order for human output. Groups missing from this list are
 * ordered after the known groups by their literal name so custom/future
 * groups still render deterministically.
 */
const GROUP_ORDER: readonly string[] = [
  'Instructions',
  'Documentation',
  'Agents',
  'Skills',
  'Verification',
  'Rules',
  'Policy',
  'Hooks',
  'Memory',
  'Notes',
  'Generated target',
  'Safety',
];

const STATUS_LABELS: Record<ChecklistStatus, string> = {
  ok: 'OK',
  missing: 'MISSING',
  warn: 'WARN',
  error: 'ERROR',
  importable: 'IMPORTABLE',
};

function groupRank(group: string): number {
  const index = GROUP_ORDER.indexOf(group);
  return index === -1 ? GROUP_ORDER.length : index;
}

function compareEntries(left: ChecklistEntry, right: ChecklistEntry): number {
  const rank = groupRank(left.group) - groupRank(right.group);
  if (rank !== 0) {
    return rank;
  }
  if (left.group !== right.group) {
    return compareStrings(left.group, right.group);
  }
  // Sorting is stable, so entries keep their relative order inside a group.
  return 0;
}

function entryKey(entry: ChecklistEntry): string {
  return JSON.stringify([
    entry.group,
    entry.label,
    entry.status,
    entry.detail ?? null,
    entry.file ?? null,
    entry.next ?? null,
  ]);
}

/**
 * Collapses rows that describe the same fact. Discovery and adoption planning
 * can both report the same broken authored skill, and each diagnostic maps to
 * a row; identical rows are duplicates while distinct rows stay. The first
 * occurrence keeps its position, and diagnostics are not affected.
 */
function dedupeEntries(entries: readonly ChecklistEntry[]): ChecklistEntry[] {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    const key = entryKey(entry);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function actionReason(entries: readonly ChecklistEntry[]): string {
  return entries
    .map((entry) => entry.detail ?? `${entry.status}: ${entry.label}`)
    .join('; ');
}

function actionTargets(entries: readonly ChecklistEntry[]): string[] {
  return [...new Set(entries.map((entry) => entry.label))];
}

const ROUTINE_NORMALIZE_GROUPS = new Set(['Skills', 'Documentation']);

function normalizeNeedsApproval(
  action: string,
  entries: readonly ChecklistEntry[],
  phase: AdoptionPhase,
  scope: Scope,
): boolean {
  if (action.includes('--dry-run')) {
    return false;
  }
  if (scope !== 'project' || phase !== 'initialized' || action.includes('--fix')) {
    return true;
  }
  if (entries.length === 0
    || entries.some((entry) => entry.status === 'importable' || entry.status === 'error')) {
    return true;
  }
  return entries.some((entry) => !ROUTINE_NORMALIZE_GROUPS.has(entry.group));
}

function agentAction(
  action: string,
  entries: readonly ChecklistEntry[],
  phase: AdoptionPhase,
  scope: Scope,
): AgentAction {
  const common = {
    action,
    reason: actionReason(entries),
    targets: actionTargets(entries),
  };
  if (action === 'dab normalize' || action.startsWith('dab normalize ')) {
    const dryRun = action.includes('--dry-run');
    return {
      ...common,
      kind: 'command',
      command: action.endsWith('--json') ? action : `${action} --json`,
      mutating: !dryRun,
      requiresApproval: normalizeNeedsApproval(action, entries, phase, scope),
    };
  }
  if (action === 'dab init') {
    return {
      ...common,
      kind: 'command',
      command: 'dab init',
      mutating: true,
      requiresApproval: true,
    };
  }
  if (action.startsWith('use ')) {
    return {
      ...common,
      kind: 'skill',
      skill: action.slice('use '.length),
      mutating: false,
      requiresApproval: false,
    };
  }
  if (action.startsWith('edit ')) {
    return {
      ...common,
      kind: 'edit',
      file: action.slice('edit '.length),
      mutating: true,
      requiresApproval: true,
    };
  }
  if (/^claude plugin (?:install|enable) /.test(action)) {
    return {
      ...common,
      kind: 'command',
      command: action,
      mutating: true,
      requiresApproval: true,
    };
  }
  if (action === 'resolve the path conflict manually') {
    return {
      ...common,
      kind: 'manual',
      mutating: true,
      requiresApproval: true,
      blocked: 'path conflict must be resolved manually',
    };
  }
  if (action === 'fix the link') {
    return {
      ...common,
      kind: 'manual',
      mutating: true,
      requiresApproval: true,
    };
  }
  return {
    ...common,
    kind: 'manual',
    mutating: false,
    requiresApproval: true,
    blocked: 'no structured command is available; ask the developer before acting',
  };
}

function buildAgentActions(
  entries: readonly ChecklistEntry[],
  phase: AdoptionPhase,
  scope: Scope,
): AgentAction[] {
  const grouped = new Map<string, ChecklistEntry[]>();
  for (const entry of entries) {
    if (entry.status === 'ok' || entry.next === undefined) {
      continue;
    }
    const group = grouped.get(entry.next);
    if (group === undefined) {
      grouped.set(entry.next, [entry]);
    } else {
      group.push(entry);
    }
  }
  return [...grouped.entries()].map(([action, group]) =>
    agentAction(action, group, phase, scope));
}

/**
 * Builds a read-only detect checklist. The score counts only `ok` entries;
 * every other status (including `importable`) is not OK. Next actions are the
 * distinct `next` values of non-OK entries in rendered order.
 */
export function buildChecklist(input: ChecklistInput): Checklist {
  const entries = dedupeEntries(input.entries).sort(compareEntries);
  const total = entries.length;
  const ok = entries.filter((entry) => entry.status === 'ok').length;
  const percent = total === 0 ? 0 : Math.round((ok / total) * 100);

  const nextActions: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (entry.status === 'ok' || entry.next === undefined || seen.has(entry.next)) {
      continue;
    }
    seen.add(entry.next);
    nextActions.push(entry.next);
  }

  return {
    scope: input.scope,
    root: input.root,
    ...(input.profile === undefined ? {} : { profile: input.profile }),
    phase: input.phase,
    entries,
    score: { ok, total, percent },
    nextActions,
    agentActions: buildAgentActions(entries, input.phase, input.scope),
  };
}

function formatEntry(entry: ChecklistEntry): string {
  let line = `  [${STATUS_LABELS[entry.status]}] ${entry.label}`;
  if (entry.detail !== undefined) {
    line += ` (${entry.detail})`;
  }
  if (entry.file !== undefined) {
    line += ` [${entry.file}]`;
  }
  if (entry.next !== undefined) {
    line += ` -> ${entry.next}`;
  }
  return line;
}

/**
 * Renders the human checklist. The result ends with a newline so callers can
 * pass it straight to stdout.
 */
export function formatChecklist(checklist: Checklist): string {
  const lines = [
    `Scope: ${checklist.scope}`,
    `Root: ${checklist.root}`,
  ];
  if (checklist.profile !== undefined) {
    lines.push(`Profile: ${checklist.profile}`);
  }

  let group: string | undefined;
  for (const entry of checklist.entries) {
    if (entry.group !== group) {
      lines.push('', entry.group);
      group = entry.group;
    }
    lines.push(formatEntry(entry));
  }

  lines.push('', `score: ${checklist.score.ok}/${checklist.score.total} (${checklist.score.percent}%)`);
  for (const action of checklist.nextActions) {
    lines.push(`next: ${action}`);
  }
  return `${lines.join('\n')}\n`;
}
