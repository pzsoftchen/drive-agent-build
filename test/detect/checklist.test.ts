import { describe, expect, it } from 'vitest';
import {
  buildChecklist,
  formatChecklist,
  type ChecklistEntry,
} from '../../src/detect/checklist.ts';

describe('buildChecklist', () => {
  it('scores OK entries over total and formats sections', () => {
    const checklist = buildChecklist({ scope: 'project', root: '/tmp/p', phase: 'uninitialized', entries: [
      { group: 'Instructions', label: 'AGENTS.md', status: 'missing' },
      { group: 'Agents', label: '.agents/agents/', status: 'missing' },
      { group: 'Agents', label: '.claude/agents/', status: 'importable', file: '.claude/agents/reviewer.md' },
    ] });
    expect(checklist.score).toEqual({ ok: 0, total: 3, percent: 0 });
    expect(formatChecklist(checklist)).toContain('[MISSING] AGENTS.md');
    expect(formatChecklist(checklist)).toContain('[IMPORTABLE] .claude/agents/');
  });

  it('renders Scope/Root/Profile and next actions', () => {
    const checklist = buildChecklist({ scope: 'global', root: '/home/u', phase: 'initialized', profile: 'feature', entries: [{ group: 'Agents', label: 'reviewer', status: 'ok' }] });
    const text = formatChecklist(checklist);
    expect(text).toContain('Scope: global');
    expect(text).toContain('Root: /home/u');
    expect(text).toContain('Profile: feature');
    expect(text).toContain('score: 1/1 (100%)');
  });

  it('counts only OK entries and rounds the percentage', () => {
    const checklist = buildChecklist({
      scope: 'project',
      root: '/tmp/p',
      phase: 'partial',
      entries: [
        { group: 'Agents', label: 'a', status: 'ok' },
        { group: 'Agents', label: 'b', status: 'ok' },
        { group: 'Agents', label: 'c', status: 'warn' },
        { group: 'Agents', label: 'd', status: 'missing' },
        { group: 'Agents', label: 'e', status: 'error' },
        { group: 'Agents', label: 'f', status: 'importable' },
      ],
    });
    expect(checklist.score).toEqual({ ok: 2, total: 6, percent: 33 });
  });

  it('orders groups canonically and preserves entry order inside a group', () => {
    const entries: ChecklistEntry[] = [
      { group: 'Skills', label: 'skill-b', status: 'ok' },
      { group: 'Agents', label: 'agent-a', status: 'ok' },
      { group: 'Skills', label: 'skill-a', status: 'ok' },
      { group: 'Instructions', label: 'AGENTS.md', status: 'ok' },
      { group: 'Documentation', label: 'docs/AGENTS.md', status: 'ok' },
      { group: 'Generated target', label: '.claude', status: 'ok' },
    ];
    const checklist = buildChecklist({
      scope: 'project',
      root: '/tmp/p',
      phase: 'initialized',
      entries,
    });

    expect(checklist.entries.map((entry) => entry.label)).toEqual([
      'AGENTS.md',
      'docs/AGENTS.md',
      'agent-a',
      'skill-b',
      'skill-a',
      '.claude',
    ]);
    expect(entries.map((entry) => entry.label)).toEqual([
      'skill-b',
      'agent-a',
      'skill-a',
      'AGENTS.md',
      'docs/AGENTS.md',
      '.claude',
    ]);
  });

  it('collects distinct next actions from non-OK entries only', () => {
    const checklist = buildChecklist({
      scope: 'project',
      root: '/tmp/p',
      phase: 'partial',
      entries: [
        { group: 'Instructions', label: 'AGENTS.md', status: 'missing', next: 'dab normalize' },
        { group: 'Agents', label: '.claude/agents/', status: 'importable', next: 'dab normalize --dry-run' },
        { group: 'Agents', label: '.agents/agents/', status: 'ok', next: 'not an action' },
        { group: 'Skills', label: '.agents/skills/', status: 'missing', next: 'dab normalize' },
      ],
    });
    expect(checklist.nextActions).toEqual(['dab normalize', 'dab normalize --dry-run']);
  });

  it('derives structured agent actions with approval and blocked metadata', () => {
    const checklist = buildChecklist({
      scope: 'project',
      root: '/tmp/p',
      phase: 'partial',
      entries: [
        { group: 'Instructions', label: 'AGENTS.md', status: 'missing', detail: 'missing', next: 'dab normalize' },
        { group: 'Documentation', label: 'docs/AGENTS.md', status: 'error', detail: 'path conflict', next: 'resolve the path conflict manually' },
        { group: 'Documentation', label: 'docs/link.md', status: 'warn', detail: 'broken link', next: 'fix the link' },
        { group: 'Skills', label: 'dab-agents-writing', status: 'warn', detail: 'TODO markers', next: 'use dab-agents-writing' },
        { group: 'Skills', label: 'superpowers', status: 'warn', detail: 'plugin missing', next: 'claude plugin install superpowers@claude-plugins-official' },
        { group: 'Skills', label: '.agents/skills', status: 'missing', detail: 'missing', next: 'dab normalize' },
        { group: 'Verification', label: '.agents/gates.yaml', status: 'error', detail: 'invalid gate config', next: 'edit .agents/gates.yaml' },
      ],
    });

    expect(checklist.agentActions).toEqual([
      {
        action: 'dab normalize',
        kind: 'command',
        command: 'dab normalize --json',
        reason: 'missing; missing',
        targets: ['AGENTS.md', '.agents/skills'],
        mutating: true,
        requiresApproval: true,
      },
      {
        action: 'resolve the path conflict manually',
        kind: 'manual',
        reason: 'path conflict',
        targets: ['docs/AGENTS.md'],
        mutating: true,
        requiresApproval: true,
        blocked: 'path conflict must be resolved manually',
      },
      {
        action: 'fix the link',
        kind: 'manual',
        reason: 'broken link',
        targets: ['docs/link.md'],
        mutating: true,
        requiresApproval: true,
      },
      {
        action: 'use dab-agents-writing',
        kind: 'skill',
        skill: 'dab-agents-writing',
        reason: 'TODO markers',
        targets: ['dab-agents-writing'],
        mutating: false,
        requiresApproval: false,
      },
      {
        action: 'claude plugin install superpowers@claude-plugins-official',
        kind: 'command',
        command: 'claude plugin install superpowers@claude-plugins-official',
        reason: 'plugin missing',
        targets: ['superpowers'],
        mutating: true,
        requiresApproval: true,
      },
      {
        action: 'edit .agents/gates.yaml',
        kind: 'edit',
        file: '.agents/gates.yaml',
        reason: 'invalid gate config',
        targets: ['.agents/gates.yaml'],
        mutating: true,
        requiresApproval: true,
      },
    ]);
  });

  it('does not require approval for routine normalize once initialized', () => {
    const checklist = buildChecklist({
      scope: 'project',
      root: '/tmp/p',
      phase: 'initialized',
      entries: [
        { group: 'Skills', label: '.agents/skills', status: 'missing', next: 'dab normalize' },
      ],
    });

    expect(checklist.agentActions).toContainEqual(expect.objectContaining({
      action: 'dab normalize',
      mutating: true,
      requiresApproval: false,
    }));
  });

  it('requires approval for initialized gate config normalization', () => {
    const checklist = buildChecklist({
      scope: 'project',
      root: '/tmp/p',
      phase: 'initialized',
      entries: [
        { group: 'Verification', label: '.agents/gates.yaml', status: 'missing', next: 'dab normalize' },
      ],
    });

    expect(checklist.agentActions).toContainEqual(expect.objectContaining({
      action: 'dab normalize',
      requiresApproval: true,
    }));
  });

  it('requires approval for global normalize', () => {
    const checklist = buildChecklist({
      scope: 'global',
      root: '/tmp/home/.agents',
      phase: 'initialized',
      entries: [
        { group: 'Skills', label: '.agents/skills', status: 'missing', next: 'dab normalize' },
      ],
    });

    expect(checklist.agentActions).toContainEqual(expect.objectContaining({
      action: 'dab normalize',
      requiresApproval: true,
    }));
  });

  it('requires approval for importable entries', () => {
    const checklist = buildChecklist({
      scope: 'project',
      root: '/tmp/p',
      phase: 'initialized',
      entries: [
        { group: 'Agents', label: '.claude/agents/extra.md', status: 'importable', next: 'dab normalize' },
      ],
    });

    expect(checklist.agentActions).toContainEqual(expect.objectContaining({
      action: 'dab normalize',
      requiresApproval: true,
    }));
  });

  it('requires approval for init and blocks unknown actions', () => {
    const checklist = buildChecklist({
      scope: 'project',
      root: '/tmp/p',
      phase: 'uninitialized',
      entries: [
        { group: 'Instructions', label: 'AGENTS.md', status: 'missing', next: 'dab init' },
        { group: 'Safety', label: 'custom check', status: 'warn', next: 'do something unknown' },
      ],
    });

    expect(checklist.agentActions).toContainEqual(expect.objectContaining({
      action: 'dab init',
      kind: 'command',
      mutating: true,
      requiresApproval: true,
    }));
    expect(checklist.agentActions).toContainEqual(expect.objectContaining({
      action: 'do something unknown',
      kind: 'manual',
      mutating: false,
      requiresApproval: true,
      blocked: 'no structured command is available; ask the developer before acting',
    }));
  });

  it('requires approval for normalize before adoption', () => {
    const checklist = buildChecklist({
      scope: 'project',
      root: '/tmp/p',
      phase: 'uninitialized',
      entries: [
        { group: 'Skills', label: '.agents/skills', status: 'missing', next: 'dab normalize' },
      ],
    });

    expect(checklist.agentActions).toContainEqual(expect.objectContaining({
      action: 'dab normalize',
      requiresApproval: true,
    }));
  });

  it('requires approval for normalize --fix even after initialization', () => {
    const checklist = buildChecklist({
      scope: 'project',
      root: '/tmp/p',
      phase: 'initialized',
      entries: [
        { group: 'Skills', label: '.agents/skills', status: 'missing', next: 'dab normalize --fix' },
      ],
    });

    expect(checklist.agentActions).toContainEqual(expect.objectContaining({
      action: 'dab normalize --fix',
      command: 'dab normalize --fix --json',
      mutating: true,
      requiresApproval: true,
    }));
  });

  it('allows normalized dry runs without approval', () => {
    const checklist = buildChecklist({
      scope: 'project',
      root: '/tmp/p',
      phase: 'partial',
      entries: [
        { group: 'Skills', label: '.agents/skills', status: 'missing', next: 'dab normalize --dry-run' },
      ],
    });

    expect(checklist.agentActions).toContainEqual(expect.objectContaining({
      action: 'dab normalize --dry-run',
      command: 'dab normalize --dry-run --json',
      mutating: false,
      requiresApproval: false,
    }));
  });

  it('collapses identical rows and keeps distinct rows with the same label', () => {
    const checklist = buildChecklist({
      scope: 'project',
      root: '/tmp/p',
      phase: 'initialized',
      entries: [
        {
          group: 'Skills',
          label: '.agents/skills/broken/SKILL.md',
          status: 'error',
          detail: 'invalid skill frontmatter: broken',
        },
        {
          group: 'Skills',
          label: '.agents/skills/broken/SKILL.md',
          status: 'error',
          detail: 'invalid skill frontmatter: broken',
        },
        {
          group: 'Skills',
          label: '.agents/skills/broken/SKILL.md',
          status: 'error',
          detail: 'different detail',
        },
        {
          group: 'Skills',
          label: '.agents/skills/broken/SKILL.md',
          status: 'error',
          detail: 'invalid skill frontmatter: broken',
          file: '.agents/skills/broken/SKILL.md',
        },
      ],
    });

    expect(checklist.entries).toHaveLength(3);
    expect(checklist.score).toEqual({ ok: 0, total: 3, percent: 0 });
  });

  it('scores an empty checklist as zero percent', () => {
    const checklist = buildChecklist({
      scope: 'project',
      root: '/tmp/p',
      phase: 'uninitialized',
      entries: [],
    });
    expect(checklist.score).toEqual({ ok: 0, total: 0, percent: 0 });
    expect(formatChecklist(checklist)).toContain('score: 0/0 (0%)');
  });
});

describe('formatChecklist', () => {
  it('renders entry details, files, next steps and omits an absent profile', () => {
    const checklist = buildChecklist({
      scope: 'project',
      root: '/repo',
      phase: 'partial',
      entries: [{
        group: 'Skills',
        label: 'pdf-tools',
        status: 'importable',
        detail: '1 entry',
        file: '.claude/skills/pdf-tools/SKILL.md',
        next: 'dab normalize --dry-run',
      }],
    });

    const text = formatChecklist(checklist);
    expect(text).toContain(
      '[IMPORTABLE] pdf-tools (1 entry) [.claude/skills/pdf-tools/SKILL.md] -> dab normalize --dry-run',
    );
    expect(text).toContain('\nSkills\n');
    expect(text).not.toContain('Profile:');
    expect(text).toContain('next: dab normalize --dry-run');
  });
});
