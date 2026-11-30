import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { claudeCodeAdapter } from '../../src/adapter/claude-code/adapter.ts';
import { compilePolicy } from '../../src/adapter/claude-code/policy-compile.ts';
import { discoverProjections } from '../../src/adapter/claude-code/projection.ts';
import type { CommandRunner } from '../../src/core/command.ts';
import { discoverCommonFacts } from '../../src/model/facts.ts';
import { loadClaudeCodePolicy } from '../../src/model/policy.ts';
import type {
  ProjectManifest,
  TargetConfig,
} from '../../src/model/types.ts';
import { makeProject, writeProjectFile, type ProjectFixture } from '../helpers/project.ts';
import { neutralView } from './neutral-consumer.ts';

const projects: ProjectFixture[] = [];

afterEach(async () => {
  await Promise.all(projects.splice(0).map((item) => rm(item.root, { recursive: true, force: true })));
});

function pathsOf(project: ProjectFixture) {
  return {
    root: project.root,
    scope: 'project' as const,
    agents: join(project.root, '.agents'),
    claude: join(project.root, '.claude'),
    manifest: join(project.root, 'dab.yaml'),
    instructions: join(project.root, 'AGENTS.md'),
  };
}

const goodRunner: CommandRunner = async () => ({
  stdout: '2.1.325 (Claude Code)\n',
  stderr: '',
  exitCode: 0,
});

function agentSource(providerFields: boolean, providers?: readonly string[]): string {
  return [
    '---',
    'name: reviewer',
    'description: Reviews changes.',
    ...(providers === undefined ? [] : [`providers: [${providers.join(', ')}]`]),
    ...(providerFields
      ? ['tools: Read, Grep, Glob', 'model: sonnet', 'permissionMode: plan']
      : []),
    '---',
    'Review.',
    '',
  ].join('\n');
}

function skillSource(providerFields: boolean, providers?: readonly string[]): string {
  return [
    '---',
    'name: doc-sync',
    'description: Keeps docs paired.',
    ...(providers === undefined ? [] : [`providers: [${providers.join(', ')}]`]),
    ...(providerFields
      ? ['allowed-tools: Read, Edit', 'model: sonnet', 'context: inline']
      : []),
    '---',
    'Sync docs.',
    '',
  ].join('\n');
}

async function makeCommonOnlyProject(options: {
  providerFields?: boolean;
  providers?: readonly string[];
  adapterPolicy?: string;
} = {}): Promise<ProjectFixture> {
  const project = await makeProject('dab-cross-agent-');
  projects.push(project);
  await writeProjectFile(project.root, 'AGENTS.md', '# Project\n\nRead this first.\n');
  await writeProjectFile(
    project.root,
    '.agents/policies/project.yaml',
    'version: 1\ndefaultMode: default\n',
  );
  await writeProjectFile(
    project.root,
    '.agents/agents/reviewer.md',
    agentSource(options.providerFields === true, options.providers),
  );
  await writeProjectFile(
    project.root,
    '.agents/skills/doc-sync/SKILL.md',
    skillSource(options.providerFields === true, options.providers),
  );
  await writeProjectFile(project.root, '.agents/rules/testing.md', 'Run tests.\n');
  await writeProjectFile(
    project.root,
    '.agents/hooks/protect-generated/hook.yaml',
    'id: protect-generated\nevent: pre_tool\nmatcher: Edit|Write\nentry: run.mjs\nrunner: node\ntimeout: 10\norder: 10\n',
  );
  await writeProjectFile(
    project.root,
    '.agents/hooks/protect-generated/run.mjs',
    'process.exit(0);\n',
  );
  if (options.adapterPolicy !== undefined) {
    await writeProjectFile(
      project.root,
      '.agents/adapters/claude-code.yaml',
      options.adapterPolicy,
    );
  }
  return project;
}

function manifestFor(target: TargetConfig): ProjectManifest {
  return {
    version: 2,
    scope: 'project',
    project: { id: 'demo', name: 'Demo' },
    profile: 'generic',
    docs: { language: 'en' },
    targets: [target],
    paths: { agents: '.agents', claude: '.claude' },
  };
}

describe('cross-agent contract', () => {
  it('discovers common facts without a provider overlay', async () => {
    const project = await makeCommonOnlyProject();

    const facts = await discoverCommonFacts(project.root, pathsOf(project));

    expect(facts.agents.items.map((item) => item.name)).toContain('reviewer');
    expect(facts.skills.items.map((item) => item.name)).toContain('doc-sync');
    expect(facts.rules.items.map((item) => item.name)).toContain('testing');
    expect(facts.hooks.items.map((item) => item.spec.id)).toContain('protect-generated');
    expect(facts.policy.version).toBe(1);
    expect(facts.policyPath).toBe('.agents/policies/project.yaml');
  });

  it('projects a neutral view without provider-specific fields or target paths', async () => {
    const project = await makeCommonOnlyProject({ providerFields: true });
    const paths = pathsOf(project);
    const facts = await discoverCommonFacts(project.root, paths);

    const view = await neutralView(project.root, paths, facts, 'codex');

    expect(view.instructions).toMatchObject({
      path: 'AGENTS.md',
      text: '# Project\n\nRead this first.\n',
    });
    expect(view.agents).toEqual([
      {
        name: 'reviewer',
        description: 'Reviews changes.',
        body: expect.stringContaining('Review.'),
      },
    ]);
    expect(view.skills).toEqual([
      {
        name: 'doc-sync',
        description: 'Keeps docs paired.',
        body: expect.stringContaining('Sync docs.'),
      },
    ]);
    expect(view.rules).toEqual([
      { name: 'testing', paths: [], body: 'Run tests.\n' },
    ]);
    expect(view.hooks.map((hook) => hook.id)).toEqual(['protect-generated']);
    expect(view.policy.version).toBe(1);

    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain('tools');
    expect(serialized).not.toContain('model');
    expect(serialized).not.toContain('permissionMode');
    expect(serialized).not.toContain('allowed-tools');
    expect(serialized).not.toContain('.claude');
    expect(serialized).not.toContain('claude-code.yaml');
  });

  it('keeps the neutral view unchanged when provider fields change', async () => {
    const plain = await makeCommonOnlyProject();
    const withProviderFields = await makeCommonOnlyProject({ providerFields: true });

    const plainPaths = pathsOf(plain);
    const fieldsPaths = pathsOf(withProviderFields);
    const plainView = await neutralView(
      plain.root,
      plainPaths,
      await discoverCommonFacts(plain.root, plainPaths),
      'codex',
    );
    const fieldsView = await neutralView(
      withProviderFields.root,
      fieldsPaths,
      await discoverCommonFacts(withProviderFields.root, fieldsPaths),
      'codex',
    );

    expect(fieldsView).toEqual(plainView);
  });

  it('keeps adapter policy out of the neutral view but inside the Claude target', async () => {
    const adapterPolicy = 'version: 1\nprovider: claude-code\npermissions:\n  deny:\n    - Bash(sudo:*)\n';
    const project = await makeCommonOnlyProject({ adapterPolicy });
    const paths = pathsOf(project);
    const facts = await discoverCommonFacts(project.root, paths);

    const view = await neutralView(project.root, paths, facts, 'codex');
    expect(JSON.stringify(view)).not.toContain('Bash(sudo:*)');
    expect(JSON.stringify(view)).not.toContain('claude-code.yaml');

    const claudePolicy = await loadClaudeCodePolicy(paths);
    expect(claudePolicy.policy.permissions.deny).toContain('Bash(sudo:*)');
    const compiled = compilePolicy(facts.policy, claudePolicy.policy, facts.hooks.items);
    expect(compiled.effective.permissions.deny).toContain('Bash(sudo:*)');
  });

  it('keeps common facts available when the Claude adapter policy is missing', async () => {
    const project = await makeCommonOnlyProject();
    const paths = pathsOf(project);
    const facts = await discoverCommonFacts(project.root, paths);
    const target: TargetConfig = {
      provider: 'claude-code',
      enabled: true,
      options: {},
    };

    await expect(claudeCodeAdapter.normalize({
      paths,
      manifest: manifestFor(target),
      target,
      facts,
      fix: false,
      dryRun: true,
    })).rejects.toMatchObject({
      code: 'policy.missing',
      exitCode: 2,
    });
  });

  it('warns when provider-specific fields lack a providers declaration', async () => {
    const project = await makeCommonOnlyProject({ providerFields: true });
    const facts = await discoverCommonFacts(project.root, pathsOf(project));

    expect(facts.agents.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'agent.provider-field',
        severity: 'warning',
      }),
    ]));
    expect(facts.skills.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'skill.provider-field',
        severity: 'warning',
      }),
    ]));
  });

  it('accepts provider-specific fields when the fact declares providers', async () => {
    const project = await makeCommonOnlyProject({
      providerFields: true,
      providers: ['claude-code'],
    });
    const facts = await discoverCommonFacts(project.root, pathsOf(project));

    expect(
      facts.agents.diagnostics.filter((item) => item.code === 'agent.provider-field'),
    ).toEqual([]);
    expect(
      facts.skills.diagnostics.filter((item) => item.code === 'skill.provider-field'),
    ).toEqual([]);
  });

  it('warns when Claude-specific fields are scoped only to another provider', async () => {
    const project = await makeCommonOnlyProject({
      providerFields: true,
      providers: ['codex'],
    });
    const facts = await discoverCommonFacts(project.root, pathsOf(project));

    expect(facts.agents.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'agent.provider-field',
        severity: 'warning',
      }),
    ]));
    expect(facts.skills.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'skill.provider-field',
        severity: 'warning',
      }),
    ]));
  });

  it('warns when Claude-specific fields are shared with another provider', async () => {
    const project = await makeCommonOnlyProject({
      providerFields: true,
      providers: ['claude-code', 'codex'],
    });
    const facts = await discoverCommonFacts(project.root, pathsOf(project));

    expect(facts.agents.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'agent.provider-field',
        severity: 'warning',
      }),
    ]));
    expect(facts.skills.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'skill.provider-field',
        severity: 'warning',
      }),
    ]));
  });

  it('does not project facts scoped to another provider', async () => {
    const project = await makeCommonOnlyProject();
    await writeProjectFile(
      project.root,
      '.agents/agents/codex-only.md',
      '---\nname: codex-only\ndescription: Codex only.\nproviders: [codex]\n---\nCodex.\n',
    );
    const paths = pathsOf(project);
    const facts = await discoverCommonFacts(project.root, paths);

    const discovered = await discoverProjections(project.root, paths, {
      agents: facts.agents.items,
      skills: facts.skills.items,
      rules: facts.rules.items,
    });

    expect(discovered.projections.map((item) => item.target)).toEqual([
      '.claude/agents/reviewer.md',
      '.claude/skills/doc-sync',
      '.claude/rules/testing.md',
    ]);
  });

  it('filters provider-scoped facts per target in the neutral view', async () => {
    const project = await makeCommonOnlyProject();
    await writeProjectFile(
      project.root,
      '.agents/agents/codex-only.md',
      '---\nname: codex-only\ndescription: Codex only.\nproviders: [codex]\n---\nCodex.\n',
    );
    const paths = pathsOf(project);
    const facts = await discoverCommonFacts(project.root, paths);

    const claudeView = await neutralView(project.root, paths, facts, 'claude-code');
    const codexView = await neutralView(project.root, paths, facts, 'codex');

    expect(claudeView.agents.map((item) => item.name)).toEqual(['reviewer']);
    expect(codexView.agents.map((item) => item.name)).toEqual(['codex-only', 'reviewer']);
  });

  it('reports provider-scoped facts as not applicable to Claude', async () => {
    const project = await makeCommonOnlyProject({
      adapterPolicy: 'version: 1\nprovider: claude-code\n',
    });
    await writeProjectFile(
      project.root,
      '.agents/agents/codex-only.md',
      '---\nname: codex-only\ndescription: Codex only.\nproviders: [codex]\n---\nCodex.\n',
    );
    const paths = pathsOf(project);
    const facts = await discoverCommonFacts(project.root, paths);
    const target: TargetConfig = { provider: 'claude-code', enabled: true, options: {} };

    const outcome = await claudeCodeAdapter.detect({
      paths,
      manifest: manifestFor(target),
      target,
      facts,
      runner: goodRunner,
    });

    expect(outcome.statuses).toEqual(expect.arrayContaining([
      { kind: 'agent', name: 'reviewer', status: 'native' },
      { kind: 'agent', name: 'codex-only', status: 'not-applicable' },
    ]));
  });
});
