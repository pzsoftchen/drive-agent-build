import { afterEach, describe, expect, it } from 'vitest';
import { NOTES_GUIDE_FILES } from '../../src/init/practice-notes.ts';
import {
  chmod,
  lstat,
  mkdir,
  readFile,
  readlink,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parse } from 'yaml';
import { normalizeProject, runNormalize } from '../../src/commands/normalize.ts';
import type { CommandRunner } from '../../src/core/command.ts';
import { lstatOrNull } from '../../src/core/fs-atomic.ts';
import { hashSkillBody, parseSkillMarker } from '../../src/core/skill-marker.ts';
import { DAB_VERSION } from '../../src/core/version.ts';
import {
  applyNormalizeAdoption,
  prepareNormalizeAdoption,
} from '../../src/init/adoption.ts';
import { renderGateRunner } from '../../src/init/gate-runner-template.ts';
import {
  AUTHORING_SKILL_NAMES,
  renderAuthoringSkill,
  type AuthoringSkillName,
} from '../../src/init/skill-templates.ts';
import { ProjectManifestSchema } from '../../src/model/schemas.ts';
import { makeGlobalFixture } from '../helpers/global.ts';
import { makeInitializedProject } from '../helpers/initialized.ts';
import { makeProject, writeProjectFile, type ProjectFixture } from '../helpers/project.ts';
import { makeTempDir } from '../helpers/tmp.ts';

const goodRunner: CommandRunner = async () => ({
  stdout: '2.1.325 (Claude Code)\n',
  stderr: '',
  exitCode: 0,
});

const GATE_CONFIG = '.agents/gates.yaml';
const GATE_RUNNER = 'scripts/dab-check.mjs';
const GATE_SNAPSHOT = 'scripts/dab-gates.json';
const GATE_PATHS = [GATE_CONFIG, GATE_RUNNER, GATE_SNAPSHOT] as const;
const VALID_GATE_CONFIG = `version: 1
gates:
  source:
    mode: required
  code:
    commands:
      test:
        command: custom-test
        mode: required
  docs:
    mode: check
`;

const projects: ProjectFixture[] = [];
const dirs: string[] = [];
const homes: string[] = [];
const canDenyRead = process.platform !== 'win32'
  && typeof process.getuid === 'function'
  && process.getuid() !== 0;
const GOVERNED_SOURCE_CODES = ['path.conflict', 'practice.docs-path', 'practice.skill-path'];

async function projectFixture(): Promise<ProjectFixture> {
  const project = await makeProject();
  projects.push(project);
  return project;
}

async function initializedProject(): Promise<ProjectFixture> {
  const project = await makeInitializedProject();
  projects.push(project);
  return project;
}

async function globalFixture() {
  const fixture = await makeGlobalFixture();
  homes.push(fixture.home);
  return fixture;
}

async function tempDir(prefix = 'dab-adopt-'): Promise<string> {
  const dir = await makeTempDir(prefix);
  dirs.push(dir);
  return dir;
}

function agentSource(name: string, description: string): string {
  return `---\nname: ${name}\ndescription: ${description}\n---\n${name}.\n`;
}

function skillSource(name: string, description: string): string {
  return `---\nname: ${name}\ndescription: ${description}\n---\n${name}.\n`;
}

function capture(): {
  stdout: string[];
  stderr: string[];
  io: { stdout: (value: string) => void; stderr: (value: string) => void };
} {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    io: {
      stdout: (value) => stdout.push(value),
      stderr: (value) => stderr.push(value),
    },
  };
}

afterEach(async () => {
  await Promise.all(projects.splice(0).map((item) => rm(item.root, { recursive: true, force: true })));
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  await Promise.all(homes.splice(0).map((home) => rm(home, { recursive: true, force: true })));
});

describe('normalize adoption', () => {
  it('adopts a project with a missing manifest', async () => {
    const project = await projectFixture();
    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.scope).toBe('project');
    expect(await lstatOrNull(join(project.root, 'AGENTS.md'))).not.toBeNull();
    expect(await lstatOrNull(join(project.root, 'dab.yaml'))).not.toBeNull();
    expect(await lstatOrNull(join(project.root, '.agents/agents'))).not.toBeNull();
    expect(result.adoption?.phase).toBe('partial');
    expect(result.adoption?.sourceActions.length).toBeGreaterThan(0);
  });

  it('adopts a completely uninitialized project', async () => {
    const root = await tempDir('dab-adopt-empty-');
    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.scope).toBe('project');
    expect(result.adoption?.phase).toBe('uninitialized');
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).not.toBeNull();
    expect(await lstatOrNull(join(root, 'dab.yaml'))).not.toBeNull();
    expect(await lstatOrNull(join(root, '.agents/policies/project.yaml'))).not.toBeNull();
  });

  it('does not write during adoption dry-run', async () => {
    const project = await projectFixture();
    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
      dryRun: true,
    });

    expect(result.ok).toBe(true);
    expect(await lstatOrNull(join(project.root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(project.root, 'dab.yaml'))).toBeNull();
    expect(await lstatOrNull(join(project.root, '.agents/policies/project.yaml'))).toBeNull();
    expect(result.adoption?.sourcePlan?.files['AGENTS.md']).toBeDefined();
    expect(result.adoption?.sourceActions.length).toBeGreaterThan(0);
  });

  it('does not overwrite an existing invalid manifest', async () => {
    const project = await projectFixture();
    await writeProjectFile(project.root, 'dab.yaml', 'version: nope\n');

    await expect(
      normalizeProject({ cwd: project.root, home: dirname(project.root), runner: goodRunner }),
    ).rejects.toMatchObject({ code: 'config.invalid' });

    expect(await readFile(join(project.root, 'dab.yaml'), 'utf8')).toBe('version: nope\n');
    expect(await lstatOrNull(join(project.root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(project.root, '.agents/policies/project.yaml'))).toBeNull();
  });

  it('keeps the prepared manifest equal to the rendered dab.yaml', async () => {
    const project = await projectFixture();
    const preparation = await prepareNormalizeAdoption({
      cwd: project.root,
      home: dirname(project.root),
    });

    const rendered = preparation.sourcePlan?.files['dab.yaml'];
    expect(rendered).toBeDefined();
    const parsed = ProjectManifestSchema.parse(parse(rendered ?? ''));
    expect(parsed).toEqual(preparation.manifest);
    expect(parsed.scope).toBe('project');

    const home = await tempDir('dab-adopt-global-manifest-');
    await mkdir(join(home, '.agents'), { recursive: true });
    const globalPrep = await prepareNormalizeAdoption({
      cwd: join(home, '.agents'),
      home,
    });
    const globalRendered = globalPrep.sourcePlan?.files['.agents/dab.yaml'];
    expect(globalRendered).toBeDefined();
    const globalParsed = ProjectManifestSchema.parse(parse(globalRendered ?? ''));
    expect(globalParsed).toEqual(globalPrep.manifest);
    expect(globalParsed.scope).toBe('global');
  });

  it('does not overwrite a valid authored manifest', async () => {
    const root = await tempDir('dab-adopt-manifest-');
    const manifest = `# authored manifest
version: 2
scope: project
project:
  id: custom
  name: Custom
profile: feature
targets:
  - provider: claude-code
    enabled: true
    options:
      minVersion: 2.1.277
      instructions: symlink
paths:
  agents: .agents
  claude: .claude
`;
    await writeFile(join(root, 'dab.yaml'), manifest);

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.adoption?.phase).toBe('partial');
    const text = await readFile(join(root, 'dab.yaml'), 'utf8');
    expect(text).toContain('# authored manifest');
    expect(text).toContain('id: custom');
    expect(text).not.toContain('id: dab-');
    expect(await lstatOrNull(join(root, '.agents/policies/project.yaml'))).not.toBeNull();
    expect(result.adoption?.sourcePlan?.files['dab.yaml']).toBeUndefined();
    expect(result.adoption?.sourcePlan?.manifest.project.id).toBe('custom');
  });

  it('refuses project adoption at $HOME when ~/.agents is the global source', async () => {
    const home = await tempDir('dab-adopt-home-');
    await mkdir(join(home, '.agents'), { recursive: true });

    await expect(
      normalizeProject({ cwd: home, home, runner: goodRunner }),
    ).rejects.toMatchObject({ code: 'config.source-root-nested' });

    expect(await lstatOrNull(join(home, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(home, 'dab.yaml'))).toBeNull();
    expect(await lstatOrNull(join(home, '.agents/AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(home, '.agents/dab.yaml'))).toBeNull();
  });

  it('refuses source writes through an escaping .agents symlink', async () => {
    const root = await tempDir('dab-adopt-escape-');
    const outside = await tempDir('dab-adopt-outside-');
    await symlink(outside, join(root, '.agents'), 'dir');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics.map((item) => item.code)).toContain('path.symlink-escape');
    expect(await readdir(outside)).toEqual([]);
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'dab.yaml'))).toBeNull();
  });

  it('adopts a global source without writing $HOME root files', async () => {
    const home = await tempDir('dab-adopt-global-');
    await mkdir(join(home, '.agents'), { recursive: true });

    const result = await normalizeProject({
      cwd: join(home, '.agents'),
      home,
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.scope).toBe('global');
    expect(result.adoption?.phase).toBe('partial');
    expect(await lstatOrNull(join(home, '.agents/AGENTS.md'))).not.toBeNull();
    expect(await lstatOrNull(join(home, '.agents/dab.yaml'))).not.toBeNull();
    expect(await lstatOrNull(join(home, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(home, 'dab.yaml'))).toBeNull();
  });
});

describe('normalize import adoption', () => {
  it('imports a Claude agent into .agents and replaces the target with a symlink', async () => {
    const project = await initializedProject();
    await writeFile(
      join(project.root, '.claude/agents/extra.md'),
      agentSource('extra', 'Extra.'),
    );

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(await readFile(join(project.root, '.agents/agents/extra.md'), 'utf8'))
      .toContain('name: extra');
    expect(await readlink(join(project.root, '.claude/agents/extra.md')))
      .toBe('../../.agents/agents/extra.md');
    expect(result.adoption?.backups.length).toBe(1);
    expect(result.adoption?.backups[0]).toMatch(/^\.dab\/backups\//);
    expect(result.adoption?.imports?.map((entry) => entry.target))
      .toEqual(['.agents/agents/extra.md']);
  });

  it('writes nothing when an import candidate is invalid', async () => {
    const project = await initializedProject();
    await writeFile(join(project.root, '.claude/agents/bad.md'), '---\nname: bad\n---\n');
    const settingsBefore = await readFile(join(project.root, '.claude/settings.json'), 'utf8');
    const manifestBefore = await readFile(join(project.root, 'dab.yaml'), 'utf8');

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.diagnostics.map((item) => item.code)).toContain('agent.invalid-frontmatter');
    expect(await lstatOrNull(join(project.root, '.agents/agents/bad.md'))).toBeNull();
    expect(await readFile(join(project.root, '.claude/settings.json'), 'utf8'))
      .toBe(settingsBefore);
    expect(await readFile(join(project.root, 'dab.yaml'), 'utf8')).toBe(manifestBefore);
    expect((await lstat(join(project.root, '.claude/agents/bad.md'))).isFile()).toBe(true);
    expect(result.adoption?.imports).toEqual([]);
    expect(result.adoption?.backups).toEqual([]);
  });

  it('writes no source when an uninitialized project has an invalid import', async () => {
    const root = await tempDir('dab-adopt-import-invalid-');
    await writeProjectFile(root, '.claude/agents/bad.md', '---\nname: bad\n---\n');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.adoption?.phase).toBe('uninitialized');
    expect(result.adoption?.sourceActions).toEqual([]);
    expect(result.diagnostics.map((item) => item.code)).toContain('agent.invalid-frontmatter');
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'dab.yaml'))).toBeNull();
    expect(await lstatOrNull(join(root, '.agents/AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, '.agents/agents/bad.md'))).toBeNull();
    expect(await lstatOrNull(join(root, '.claude/settings.json'))).toBeNull();
  });

  it('does not report an ok dry run when import candidates are invalid', async () => {
    const root = await tempDir('dab-adopt-import-dry-');
    await writeProjectFile(root, '.claude/agents/bad.md', '---\nname: bad\n---\n');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
      dryRun: true,
    });

    expect(result.dryRun).toBe(true);
    expect(result.ok).toBe(false);
    expect(result.diagnostics.map((item) => item.code)).toContain('agent.invalid-frontmatter');
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, '.agents/AGENTS.md'))).toBeNull();
  });

  it('previews uninitialized source and imports without writing', async () => {
    const root = await tempDir('dab-adopt-import-dry-ok-');
    await writeProjectFile(root, '.claude/agents/extra.md', agentSource('extra', 'Extra.'));

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
      dryRun: true,
    });

    expect(result.ok).toBe(true);
    expect(result.adoption?.phase).toBe('uninitialized');
    expect(result.adoption?.sourceActions.length).toBeGreaterThan(0);
    expect(result.adoption?.imports?.map((entry) => entry.target))
      .toEqual(['.agents/agents/extra.md']);
    // Dry runs report the planned backup path without creating it.
    expect(result.adoption?.backups).toHaveLength(1);
    expect(result.adoption?.backups[0])
      .toMatch(/^\.dab\/backups\/.*\/\.claude\/agents\/extra\.md$/);
    expect(await lstatOrNull(join(root, '.dab'))).toBeNull();
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, '.agents/agents/extra.md'))).toBeNull();
    expect((await lstat(join(root, '.claude/agents/extra.md'))).isFile()).toBe(true);
  });

  it('imports global agents and skills into a temp HOME', async () => {
    const fixture = await globalFixture();
    const home = fixture.home;
    const settings = '{"permissions":{}}\n';
    await writeProjectFile(home, '.claude/settings.json', settings);
    await writeProjectFile(home, '.claude/agents/reviewer.md', agentSource('reviewer', 'Reviews.'));
    await writeProjectFile(
      home,
      '.claude/skills/pdf-tools/SKILL.md',
      agentSource('pdf-tools', 'PDF.'),
    );

    const result = await normalizeProject({
      cwd: join(home, '.agents'),
      home,
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    // The authored .agents source wins; the .claude copy is imported as a link.
    expect(await readFile(join(home, '.agents/agents/reviewer.md'), 'utf8'))
      .toContain('description: Reviews changes.');
    expect(await readFile(join(home, '.agents/skills/pdf-tools/SKILL.md'), 'utf8'))
      .toContain('name: pdf-tools');
    expect(await readlink(join(home, '.claude/agents/reviewer.md')))
      .toBe('../../.agents/agents/reviewer.md');
    expect(await readlink(join(home, '.claude/skills/pdf-tools')))
      .toBe('../../.agents/skills/pdf-tools');
    expect(await readFile(join(home, '.claude/settings.json'), 'utf8')).toBe(settings);
    expect(await lstatOrNull(join(home, '.gitignore'))).toBeNull();
    expect(result.adoption?.backups.length).toBe(2);
  });

  it('keeps .claude untouched when a later target preflight fails', async () => {
    const project = await projectFixture();
    const extra = join(project.root, '.claude/agents/extra.md');
    await writeProjectFile(project.root, '.claude/agents/extra.md', agentSource('extra', 'Extra.'));
    await writeProjectFile(project.root, 'CLAUDE.md', '# user instructions\n');

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.diagnostics.map((item) => item.code)).toContain('claude-md.unmanaged');
    // Source adoption is idempotent and may run before the target preflight.
    expect(await lstatOrNull(join(project.root, 'AGENTS.md'))).not.toBeNull();
    expect(await lstatOrNull(join(project.root, 'dab.yaml'))).not.toBeNull();
    // No import and no backup happened: .claude stays a physical file.
    expect((await lstat(extra)).isFile()).toBe(true);
    expect(await lstatOrNull(join(project.root, '.agents/agents/extra.md'))).toBeNull();
    expect(result.adoption?.imports).toEqual([]);
    expect(result.adoption?.backups).toEqual([]);
    expect(await lstatOrNull(join(project.root, '.claude/settings.json'))).toBeNull();
  });

  it('does not re-import managed entries on the next normalize', async () => {
    const project = await initializedProject();
    await writeFile(
      join(project.root, '.claude/agents/extra.md'),
      agentSource('extra', 'Extra.'),
    );
    const options = {
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    };

    const first = await normalizeProject(options);
    expect(first.ok).toBe(true);
    expect(first.adoption?.backups.length).toBe(1);

    const second = await normalizeProject(options);
    expect(second.ok).toBe(true);
    expect(second.adoption?.imports).toEqual([]);
    expect(second.adoption?.backups).toEqual([]);
    expect(await readlink(join(project.root, '.claude/agents/extra.md')))
      .toBe('../../.agents/agents/extra.md');
  });

  it('previews imports in a dry run without writing', async () => {
    const project = await initializedProject();
    await writeFile(
      join(project.root, '.claude/agents/extra.md'),
      agentSource('extra', 'Extra.'),
    );

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
      dryRun: true,
    });

    expect(result.ok).toBe(true);
    expect(result.adoption?.imports?.map((entry) => entry.target))
      .toEqual(['.agents/agents/extra.md']);
    // Dry runs report the planned backup path without creating it.
    expect(result.adoption?.backups).toHaveLength(1);
    expect(result.adoption?.backups[0])
      .toMatch(/^\.dab\/backups\/.*\/\.claude\/agents\/extra\.md$/);
    expect(await lstatOrNull(join(project.root, '.dab'))).toBeNull();
    expect(await lstatOrNull(join(project.root, '.agents/agents/extra.md'))).toBeNull();
    expect((await lstat(join(project.root, '.claude/agents/extra.md'))).isFile()).toBe(true);
  });

  it('writes nothing when a fresh skill symlink escapes the root', async () => {
    const root = await tempDir('dab-adopt-import-escape-');
    const outside = await tempDir('dab-adopt-escape-outside-');
    await writeProjectFile(outside, 'secret.txt', 'secret\n');
    await writeProjectFile(root, '.claude/agents/extra.md', agentSource('extra', 'Extra.'));
    await writeProjectFile(root, '.claude/skills/bad/SKILL.md', skillSource('bad', 'Bad.'));
    await symlink(outside, join(root, '.claude/skills/bad/leak'));

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.diagnostics.map((item) => item.code))
      .toContain('adoption.source-symlink-escape');
    expect(result.adoption?.imports).toEqual([]);
    expect(result.adoption?.backups).toEqual([]);
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'dab.yaml'))).toBeNull();
    expect(await lstatOrNull(join(root, '.agents/AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, '.agents/agents/extra.md'))).toBeNull();
    expect(await lstatOrNull(join(root, '.agents/skills/bad'))).toBeNull();
    expect((await lstat(join(root, '.claude/agents/extra.md'))).isFile()).toBe(true);
    expect((await lstat(join(root, '.claude/skills/bad'))).isDirectory()).toBe(true);
    expect(await lstatOrNull(join(root, '.dab'))).toBeNull();
  });

  it('keeps .claude untouched when an initialized skill symlink escapes', async () => {
    const project = await initializedProject();
    const outside = await tempDir('dab-adopt-escape-outside-');
    await writeProjectFile(outside, 'secret.txt', 'secret\n');
    await writeFile(join(project.root, '.claude/agents/extra.md'), agentSource('extra', 'Extra.'));
    await writeProjectFile(project.root, '.claude/skills/bad/SKILL.md', skillSource('bad', 'Bad.'));
    await symlink(outside, join(project.root, '.claude/skills/bad/leak'));
    const settingsBefore = await readFile(join(project.root, '.claude/settings.json'), 'utf8');

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.diagnostics.map((item) => item.code))
      .toContain('adoption.source-symlink-escape');
    expect(result.adoption?.imports).toEqual([]);
    expect(result.adoption?.backups).toEqual([]);
    expect(await readFile(join(project.root, '.claude/settings.json'), 'utf8'))
      .toBe(settingsBefore);
    expect(await lstatOrNull(join(project.root, '.agents/agents/extra.md'))).toBeNull();
    expect(await lstatOrNull(join(project.root, '.agents/skills/bad'))).toBeNull();
    expect((await lstat(join(project.root, '.claude/agents/extra.md'))).isFile()).toBe(true);
  });

  it('replaces a physical agent over an existing source with --fix', async () => {
    const project = await initializedProject();
    const target = join(project.root, '.claude/agents/reviewer.md');
    const physical = agentSource('reviewer', 'Physical.');
    await rm(target);
    await writeFile(target, physical);

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
      fix: true,
    });

    expect(result.ok).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(await readlink(target)).toBe('../../.agents/agents/reviewer.md');
    expect(await readFile(join(project.root, '.agents/agents/reviewer.md'), 'utf8'))
      .toContain('description: Reviews changes.');
    const backup = result.adoption?.backups.find(
      (item) => item.endsWith('.claude/agents/reviewer.md'),
    );
    expect(backup).toMatch(/^\.dab\/backups\//);
    expect(await readFile(join(project.root, backup ?? ''), 'utf8')).toBe(physical);
    expect(result.backups.some((item) => item.endsWith('.claude/agents/reviewer.md')))
      .toBe(false);
  });

  it('replaces a physical skill over an existing source with --fix', async () => {
    const project = await initializedProject();
    const target = join(project.root, '.claude/skills/doc-sync');
    const physical = skillSource('doc-sync', 'Physical.');
    await rm(target, { recursive: true });
    await mkdir(target, { recursive: true });
    await writeFile(join(target, 'SKILL.md'), physical);

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
      fix: true,
    });

    expect(result.ok).toBe(true);
    expect(await readlink(target)).toBe('../../.agents/skills/doc-sync');
    expect(await readFile(join(project.root, '.agents/skills/doc-sync/SKILL.md'), 'utf8'))
      .toContain('description: Keeps docs paired.');
    const backup = result.adoption?.backups.find(
      (item) => item.endsWith('.claude/skills/doc-sync'),
    );
    expect(backup).toMatch(/^\.dab\/backups\//);
    expect(await readFile(join(project.root, backup ?? '', 'SKILL.md'), 'utf8'))
      .toBe(physical);
    expect(result.backups.some((item) => item.endsWith('.claude/skills/doc-sync')))
      .toBe(false);
  });

  it('imports physical global entries with --fix into a temp HOME', async () => {
    const fixture = await globalFixture();
    const home = fixture.home;
    const settings = '{"permissions":{}}\n';
    await writeProjectFile(home, '.claude/settings.json', settings);
    await writeProjectFile(home, '.claude/agents/reviewer.md', agentSource('reviewer', 'Physical.'));
    await writeProjectFile(
      home,
      '.claude/skills/doc-sync/SKILL.md',
      skillSource('doc-sync', 'Physical.'),
    );

    const result = await normalizeProject({
      cwd: join(home, '.agents'),
      home,
      runner: goodRunner,
      fix: true,
    });

    expect(result.ok).toBe(true);
    expect(await readlink(join(home, '.claude/agents/reviewer.md')))
      .toBe('../../.agents/agents/reviewer.md');
    expect(await readlink(join(home, '.claude/skills/doc-sync')))
      .toBe('../../.agents/skills/doc-sync');
    expect(await readFile(join(home, '.agents/agents/reviewer.md'), 'utf8'))
      .toContain('description: Reviews changes.');
    expect(await readFile(join(home, '.agents/skills/doc-sync/SKILL.md'), 'utf8'))
      .toContain('description: Keeps docs paired.');
    expect(await readFile(join(home, '.claude/settings.json'), 'utf8')).toBe(settings);
    expect(await lstatOrNull(join(home, '.gitignore'))).toBeNull();
  });

  it('blocks an import that duplicates an authored agent name', async () => {
    const project = await initializedProject();
    await writeFile(
      join(project.root, '.claude/agents/other-reviewer.md'),
      agentSource('reviewer', 'Duplicate.'),
    );

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.diagnostics.map((item) => item.code)).toContain('agent.duplicate-name');
    expect(await lstatOrNull(join(project.root, '.agents/agents/other-reviewer.md'))).toBeNull();
    expect((await lstat(join(project.root, '.claude/agents/other-reviewer.md'))).isFile())
      .toBe(true);
    expect(result.adoption?.imports).toEqual([]);
    expect(result.adoption?.backups).toEqual([]);
  });

  it('blocks an import that duplicates an authored skill name', async () => {
    const project = await initializedProject();
    await writeProjectFile(
      project.root,
      '.claude/skills/other-sync/SKILL.md',
      skillSource('doc-sync', 'Duplicate.'),
    );

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.diagnostics.map((item) => item.code)).toContain('skill.duplicate-name');
    expect(await lstatOrNull(join(project.root, '.agents/skills/other-sync'))).toBeNull();
    expect(result.adoption?.imports).toEqual([]);
  });

  it('writes no source when a partial project imports a duplicate name', async () => {
    const project = await projectFixture();
    await writeProjectFile(
      project.root,
      '.agents/agents/reviewer.md',
      agentSource('reviewer', 'Authored.'),
    );
    await writeProjectFile(
      project.root,
      '.claude/agents/other-reviewer.md',
      agentSource('reviewer', 'Duplicate.'),
    );

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.adoption?.phase).toBe('partial');
    expect(result.diagnostics.map((item) => item.code)).toContain('agent.duplicate-name');
    expect(await lstatOrNull(join(project.root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(project.root, 'dab.yaml'))).toBeNull();
    expect(await lstatOrNull(join(project.root, '.agents/agents/other-reviewer.md'))).toBeNull();
  });
});

describe('normalize source tree safety', () => {
  it('writes nothing when .agents aliases .claude', async () => {
    const root = await tempDir('dab-adopt-alias-');
    await mkdir(join(root, '.claude'), { recursive: true });
    await symlink('.claude', join(root, '.agents'), 'dir');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics.map((item) => item.code)).toContain('path.overlap');
    expect(await readdir(join(root, '.claude'))).toEqual([]);
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'dab.yaml'))).toBeNull();
  });

  it('writes nothing when .agents is a dangling alias of .claude', async () => {
    const root = await tempDir('dab-adopt-alias-dangling-');
    await symlink('.claude', join(root, '.agents'), 'dir');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics.map((item) => item.code)).toContain('path.overlap');
    // The minimal source write must not create the missing .claude target.
    expect(await lstatOrNull(join(root, '.claude'))).toBeNull();
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'dab.yaml'))).toBeNull();
  });

  it('blocks a dangling docs symlink with a governed diagnostic', async () => {
    const root = await tempDir('dab-adopt-docs-dangling-');
    await symlink('missing-shared-docs', join(root, 'docs'), 'dir');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics.map((item) => item.code)).toContain('path.symlink-escape');
    // Blocked-result contract: planned practice fields and diagnostics stay.
    expect(result.practices?.mode).toBe('adoption');
    expect(result.practices?.diagnostics.map((item) => item.code))
      .toContain('path.symlink-escape');
    expect(result.practices?.created).toEqual([]);
    // A blocked adoption writes nothing, so it must not claim gate creation.
    expect(result.practices?.gates?.created).toEqual([]);
    expect(result.practices?.gates?.updated).toEqual([]);
    expect(result.adoption?.sourceActions).toEqual([]);
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'dab.yaml'))).toBeNull();
    expect(await lstatOrNull(join(root, '.agents/AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'missing-shared-docs'))).toBeNull();
  });

  it('blocks a dangling .agents/skills symlink with a governed diagnostic', async () => {
    const root = await tempDir('dab-adopt-skills-dangling-');
    await mkdir(join(root, '.agents'), { recursive: true });
    await symlink('missing-skills', join(root, '.agents/skills'), 'dir');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics.map((item) => item.code)).toContain('path.symlink-escape');
    expect(result.practices?.mode).toBe('adoption');
    expect(result.practices?.diagnostics.map((item) => item.code))
      .toContain('path.symlink-escape');
    expect(result.adoption?.sourceActions).toEqual([]);
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'dab.yaml'))).toBeNull();
    expect(await lstatOrNull(join(root, '.agents/AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'missing-skills'))).toBeNull();
  });
});

describe('normalize managed projection drift', () => {
  it('repairs a drifted managed agent symlink without --fix', async () => {
    const project = await initializedProject();
    const target = join(project.root, '.claude/agents/reviewer.md');
    await rm(target);
    await symlink('../../elsewhere.md', target);

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(await readlink(target)).toBe('../../.agents/agents/reviewer.md');
    expect(result.adoption?.imports).toEqual([]);
    expect(result.adoption?.backups).toEqual([]);
  });

  it('repairs a drifted managed skill symlink without --fix', async () => {
    const project = await initializedProject();
    const target = join(project.root, '.claude/skills/doc-sync');
    await rm(target, { recursive: true });
    await symlink('../../elsewhere', target);

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(await readlink(target)).toBe('../../.agents/skills/doc-sync');
    expect(result.adoption?.imports).toEqual([]);
    expect(result.adoption?.backups).toEqual([]);
  });

  it('repairs drifted managed links with --fix without importing or backing them up', async () => {
    const project = await initializedProject();
    const target = join(project.root, '.claude/agents/reviewer.md');
    await rm(target);
    await symlink('../../elsewhere.md', target);

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
      fix: true,
    });

    expect(result.ok).toBe(true);
    expect(await readlink(target)).toBe('../../.agents/agents/reviewer.md');
    expect(result.adoption?.imports).toEqual([]);
    expect(result.adoption?.backups).toEqual([]);
    expect(result.backups.some((item) => item.endsWith('.claude/agents/reviewer.md')))
      .toBe(false);
  });

  it('removes a recorded agent projection when its source was removed and the link drifted', async () => {
    const project = await initializedProject();
    const target = join(project.root, '.claude/agents/reviewer.md');
    await rm(join(project.root, '.agents/agents/reviewer.md'));
    await rm(target);
    await symlink('../../elsewhere.md', target);

    const blocked = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(blocked.ok).toBe(false);
    const blockedCodes = blocked.diagnostics.map((item) => item.code);
    expect(blockedCodes).toContain('projection.unmanaged');
    expect(blockedCodes).not.toContain('adoption.unmanaged-symlink');

    const fixed = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
      fix: true,
    });

    expect(fixed.ok).toBe(true);
    expect(await lstatOrNull(target)).toBeNull();
    const backup = fixed.backups.find((item) => item.endsWith('.claude/agents/reviewer.md'));
    expect(backup).toMatch(/^\.dab\/backups\//);
  });

  it('removes a recorded skill projection when its source was removed and the link drifted', async () => {
    const project = await initializedProject();
    const target = join(project.root, '.claude/skills/doc-sync');
    await rm(join(project.root, '.agents/skills/doc-sync'), { recursive: true });
    await rm(target, { recursive: true });
    await symlink('../../elsewhere', target);

    const blocked = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(blocked.ok).toBe(false);
    const blockedCodes = blocked.diagnostics.map((item) => item.code);
    expect(blockedCodes).toContain('projection.unmanaged');
    expect(blockedCodes).not.toContain('adoption.unmanaged-symlink');

    const fixed = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
      fix: true,
    });

    expect(fixed.ok).toBe(true);
    expect(await lstatOrNull(target)).toBeNull();
    const backup = fixed.backups.find((item) => item.endsWith('.claude/skills/doc-sync'));
    expect(backup).toMatch(/^\.dab\/backups\//);
  });

  it('repairs an unmanaged agent symlink with --fix when an authored source exists', async () => {
    const project = await initializedProject();
    await writeProjectFile(
      project.root,
      '.agents/agents/extra.md',
      agentSource('extra', 'Authored.'),
    );
    const target = join(project.root, '.claude/agents/extra.md');
    await symlink('../../elsewhere.md', target);

    const blocked = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.diagnostics.map((item) => item.code)).toContain('projection.unmanaged');
    expect((await lstat(target)).isSymbolicLink()).toBe(true);

    const fixed = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
      fix: true,
    });

    expect(fixed.ok).toBe(true);
    expect(await readlink(target)).toBe('../../.agents/agents/extra.md');
    const backup = fixed.backups.find((item) => item.endsWith('.claude/agents/extra.md'));
    expect(backup).toMatch(/^\.dab\/backups\//);
  });

  it('repairs an unmanaged skill symlink with --fix when an authored source exists', async () => {
    const project = await initializedProject();
    await writeProjectFile(
      project.root,
      '.agents/skills/extra-skill/SKILL.md',
      skillSource('extra-skill', 'Authored.'),
    );
    const target = join(project.root, '.claude/skills/extra-skill');
    await symlink('../../elsewhere', target);

    const fixed = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
      fix: true,
    });

    expect(fixed.ok).toBe(true);
    expect(await readlink(target)).toBe('../../.agents/skills/extra-skill');
    const backup = fixed.backups.find((item) => item.endsWith('.claude/skills/extra-skill'));
    expect(backup).toMatch(/^\.dab\/backups\//);
  });
});

describe('normalize practice layer', () => {
  const skillNames = AUTHORING_SKILL_NAMES;

  it('adopts docs and authoring skills for an uninitialized project', async () => {
    const root = await tempDir('dab-practice-adopt-');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.practices?.mode).toBe('adoption');
    expect(result.practices?.profile).toBe('generic');
    expect(result.practices?.created).toEqual(
      expect.arrayContaining(['docs/AGENTS.md', 'docs/architecture.md']),
    );
    expect(result.practices?.skills.created).toHaveLength(AUTHORING_SKILL_NAMES.length);
    expect(result.practices?.language.value).toBe('en');
    expect(result.practices?.directories).toEqual(
      expect.arrayContaining(skillNames.map((name) => `.agents/skills/${name}`)),
    );
    expect(await lstatOrNull(join(root, 'docs/AGENTS.md'))).not.toBeNull();
    expect(await lstatOrNull(join(root, 'docs/architecture.md'))).not.toBeNull();
    expect(await lstatOrNull(join(root, '.agents/skills/dab-doc-writing/SKILL.md')))
      .not.toBeNull();
    expect(result.adoption?.sourceActions).toEqual(expect.arrayContaining([
      'create docs/AGENTS.md',
      'create .agents/skills/dab-doc-writing/SKILL.md',
    ]));
  });

  it('adopts docs and authoring skills for a partial project', async () => {
    const project = await projectFixture();

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.adoption?.phase).toBe('partial');
    expect(result.practices?.mode).toBe('adoption');
    expect(result.practices?.created).toEqual(
      expect.arrayContaining(['docs/AGENTS.md', 'docs/architecture.md']),
    );
    expect(result.practices?.skills.created).toHaveLength(AUTHORING_SKILL_NAMES.length);
    expect(result.adoption?.sourceActions).toContain('create docs/AGENTS.md');
    expect(await lstatOrNull(join(project.root, 'docs/AGENTS.md'))).not.toBeNull();
  });

  it('policy-skips docs but still installs skills when the bilingual rule exists', async () => {
    const root = await tempDir('dab-practice-policy-');
    await writeProjectFile(root, '.agents/rules/docs-bilingual.md', 'paired docs');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.practices?.policySkipped.sort())
      .toEqual(['docs/AGENTS.md', 'docs/architecture.md']);
    expect(result.practices?.created).toEqual(expect.arrayContaining([...NOTES_GUIDE_FILES]));
    expect(result.practices?.created).not.toContain('docs/AGENTS.md');
    expect(result.practices?.skills.created).toHaveLength(AUTHORING_SKILL_NAMES.length);
    expect(result.diagnostics.some(
      (item) => item.code === 'practice.docs-bilingual-policy' && item.severity === 'warning',
    )).toBe(true);
    expect(await lstatOrNull(join(root, 'docs/AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, '.agents/skills/dab-doc-writing/SKILL.md')))
      .not.toBeNull();
  });

  it('adds Documentation links to a root AGENTS.md written by adoption', async () => {
    const root = await tempDir('dab-practice-adopt-agents-');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(await readFile(join(root, 'AGENTS.md'), 'utf8')).toContain(
      '## Documentation\n\n- [docs/AGENTS.md](docs/AGENTS.md)\n- [docs/architecture.md](docs/architecture.md)',
    );
  });

  it('does not let a dangling docs symlink block policy-skipped docs, skills or targets', async () => {
    const root = await tempDir('dab-practice-policy-dangling-');
    const outside = await tempDir('dab-practice-policy-outside-');
    await writeProjectFile(root, '.agents/rules/docs-bilingual.md', 'paired docs');
    await symlink(join(outside, 'missing-docs'), join(root, 'docs'), 'dir');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.practices?.policySkipped.sort())
      .toEqual(['docs/AGENTS.md', 'docs/architecture.md']);
    expect(result.practices?.skills.created).toHaveLength(AUTHORING_SKILL_NAMES.length);
    expect(await lstatOrNull(join(root, '.agents/skills/dab-doc-writing/SKILL.md')))
      .not.toBeNull();
    expect((await lstat(join(root, '.claude/CLAUDE.md'))).isSymbolicLink()).toBe(true);
    expect((await lstat(join(root, '.claude/skills/dab-doc-writing'))).isSymbolicLink())
      .toBe(true);
    expect(await lstatOrNull(join(outside, 'missing-docs'))).toBeNull();
  });

  it('preserves existing docs under the bilingual rule without policy-skipping them', async () => {
    const root = await tempDir('dab-practice-policy-existing-');
    await writeProjectFile(root, '.agents/rules/docs-bilingual.md', 'paired docs');
    await writeProjectFile(root, 'docs/AGENTS.md', '# Authored docs\n');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.practices?.skipped).toContain('docs/AGENTS.md');
    expect(result.practices?.policySkipped).toEqual(['docs/architecture.md']);
    const policyWarnings = result.diagnostics.filter(
      (item) => item.code === 'practice.docs-bilingual-policy',
    );
    expect(policyWarnings).toHaveLength(1);
    expect(policyWarnings[0]?.file).toBe('docs/architecture.md');
    expect(await readFile(join(root, 'docs/AGENTS.md'), 'utf8')).toBe('# Authored docs\n');
    expect(await lstatOrNull(join(root, 'docs/architecture.md'))).toBeNull();
    expect(await readFile(join(root, 'AGENTS.md'), 'utf8')).not.toContain('## Documentation');
  });

  it('governs a regular file at .agents/rules during adoption with zero writes', async () => {
    const root = await tempDir('dab-practice-rules-file-');
    await mkdir(join(root, '.agents'), { recursive: true });
    await writeFile(join(root, '.agents/rules'), 'not a directory\n');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics.some(
      (item) => item.severity === 'error'
        && item.file?.startsWith('.agents/rules')
        && (item.code === 'practice.docs-path' || item.code === 'path.conflict'),
    )).toBe(true);
    expect(await readFile(join(root, '.agents/rules'), 'utf8')).toBe('not a directory\n');
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'dab.yaml'))).toBeNull();
    expect(await lstatOrNull(join(root, 'docs'))).toBeNull();
  });

  it('governs a regular file at .agents/skills during adoption with zero writes', async () => {
    const root = await tempDir('dab-practice-skills-file-');
    await mkdir(join(root, '.agents'), { recursive: true });
    await writeFile(join(root, '.agents/skills'), 'not a directory\n');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics.some(
      (item) => item.severity === 'error'
        && item.file?.startsWith('.agents/skills')
        && (item.code === 'practice.skill-path' || item.code === 'path.conflict'),
    )).toBe(true);
    expect(await readFile(join(root, '.agents/skills'), 'utf8')).toBe('not a directory\n');
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'dab.yaml'))).toBeNull();
    expect(await lstatOrNull(join(root, 'docs'))).toBeNull();
  });

  it('governs a regular file at .agents/rules in converge mode with zero writes', async () => {
    const project = await initializedProject();
    await rm(join(project.root, '.agents/rules'), { recursive: true, force: true });
    await writeFile(join(project.root, '.agents/rules'), 'not a directory\n');
    const settings = await readFile(join(project.root, '.claude/settings.json'), 'utf8');

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics.some(
      (item) => item.severity === 'error'
        && item.file?.startsWith('.agents/rules')
        && (item.code === 'practice.docs-path' || item.code === 'path.conflict'),
    )).toBe(true);
    expect(await readFile(join(project.root, '.agents/rules'), 'utf8'))
      .toBe('not a directory\n');
    expect(await lstatOrNull(join(project.root, 'docs/AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(project.root, '.agents/skills/dab-doc-writing')))
      .toBeNull();
    expect(await readFile(join(project.root, '.claude/settings.json'), 'utf8'))
      .toBe(settings);
  });

  it('governs a regular file at .agents/skills in converge mode with zero writes', async () => {
    const project = await initializedProject();
    await rm(join(project.root, '.agents/skills'), { recursive: true, force: true });
    await writeFile(join(project.root, '.agents/skills'), 'not a directory\n');
    const settings = await readFile(join(project.root, '.claude/settings.json'), 'utf8');

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics.some(
      (item) => item.severity === 'error'
        && item.file?.startsWith('.agents/skills')
        && (item.code === 'practice.skill-path' || item.code === 'path.conflict'),
    )).toBe(true);
    expect(await readFile(join(project.root, '.agents/skills'), 'utf8'))
      .toBe('not a directory\n');
    expect(await lstatOrNull(join(project.root, 'docs/AGENTS.md'))).toBeNull();
    expect(await readFile(join(project.root, '.claude/settings.json'), 'utf8'))
      .toBe(settings);
  });

  it('governs a regular file at .agents/hooks during adoption with zero writes', async () => {
    const root = await tempDir('dab-practice-hooks-file-');
    await mkdir(join(root, '.agents'), { recursive: true });
    await writeFile(join(root, '.agents/hooks'), 'not a directory\n');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'path.conflict',
        severity: 'error',
        file: '.agents/hooks',
      }),
    ]));
    expect(result.practices?.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'path.conflict', file: '.agents/hooks' }),
    ]));
    expect(await readFile(join(root, '.agents/hooks'), 'utf8')).toBe('not a directory\n');
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'dab.yaml'))).toBeNull();
    expect(await lstatOrNull(join(root, 'docs'))).toBeNull();
  });

  it('governs a regular file at .agents/hooks in converge mode with zero writes', async () => {
    const project = await initializedProject();
    await rm(join(project.root, '.agents/hooks'), { recursive: true, force: true });
    await writeFile(join(project.root, '.agents/hooks'), 'not a directory\n');
    const settings = await readFile(join(project.root, '.claude/settings.json'), 'utf8');

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'path.conflict',
        severity: 'error',
        file: '.agents/hooks',
      }),
    ]));
    expect(await readFile(join(project.root, '.claude/settings.json'), 'utf8')).toBe(settings);
    expect(await lstatOrNull(join(project.root, 'docs/AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(project.root, '.agents/skills/dab-doc-writing'))).toBeNull();
  });

  it('governs a dangling .agents/hooks symlink with zero writes', async () => {
    const root = await tempDir('dab-practice-hooks-dangling-');
    await mkdir(join(root, '.agents'), { recursive: true });
    await symlink('missing-hooks', join(root, '.agents/hooks'), 'dir');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'path.conflict',
        severity: 'error',
        file: '.agents/hooks',
      }),
    ]));
    expect((await lstat(join(root, '.agents/hooks'))).isSymbolicLink()).toBe(true);
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'dab.yaml'))).toBeNull();
  });

  it('governs a regular file at .agents/agents with zero writes', async () => {
    const root = await tempDir('dab-practice-agents-file-');
    await mkdir(join(root, '.agents'), { recursive: true });
    await writeFile(join(root, '.agents/agents'), 'not a directory\n');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'path.conflict',
        severity: 'error',
        file: '.agents/agents',
      }),
    ]));
    expect(await readFile(join(root, '.agents/agents'), 'utf8')).toBe('not a directory\n');
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'dab.yaml'))).toBeNull();
  });

  it('governs a regular file at .agents/policies with zero writes', async () => {
    const root = await tempDir('dab-practice-policies-file-');
    await mkdir(join(root, '.agents'), { recursive: true });
    await writeFile(join(root, '.agents/policies'), 'not a directory\n');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'path.conflict',
        severity: 'error',
        file: '.agents/policies',
      }),
    ]));
    expect(await readFile(join(root, '.agents/policies'), 'utf8')).toBe('not a directory\n');
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'dab.yaml'))).toBeNull();
  });

  it('governs a regular file at .agents/notes with zero writes', async () => {
    const root = await tempDir('dab-practice-notes-file-');
    await mkdir(join(root, '.agents'), { recursive: true });
    await writeFile(join(root, '.agents/notes'), 'not a directory\n');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'path.conflict',
        severity: 'error',
        file: '.agents/notes',
      }),
    ]));
    expect(result.practices?.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'path.conflict', file: '.agents/notes' }),
    ]));
    expect(await readFile(join(root, '.agents/notes'), 'utf8')).toBe('not a directory\n');
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'dab.yaml'))).toBeNull();
  });

  it('governs a dangling .agents/notes symlink with zero writes', async () => {
    const root = await tempDir('dab-practice-notes-dangling-');
    await mkdir(join(root, '.agents'), { recursive: true });
    await symlink('missing-notes', join(root, '.agents/notes'), 'dir');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'path.conflict',
        severity: 'error',
        file: '.agents/notes',
      }),
    ]));
    expect((await lstat(join(root, '.agents/notes'))).isSymbolicLink()).toBe(true);
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'dab.yaml'))).toBeNull();
  });

  it('fails loudly on an unreadable user skill directory', async () => {
    if (!canDenyRead) {
      return;
    }
    const project = await initializedProject();
    const broken = join(project.root, '.agents/skills/broken');
    await mkdir(broken, { recursive: true });
    await writeFile(
      join(broken, 'SKILL.md'),
      '---\nname: broken\ndescription: Broken.\n---\nBody.\n',
    );
    const projected = join(project.root, '.claude/skills/doc-sync');
    const before = await readlink(projected);
    await chmod(broken, 0o000);
    try {
      const result = await normalizeProject({
        cwd: project.root,
        home: dirname(project.root),
        runner: goodRunner,
      });

      expect(result.ok).toBe(false);
      expect(result.exitCode).toBe(3);
      expect(result.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({
          code: 'skill.unreadable',
          severity: 'error',
          file: '.agents/skills/broken',
        }),
      ]));
      expect(result.diagnostics.some((item) => item.code === 'skill.unreadable')).toBe(true);
      // The valid sibling keeps its projection; the unreadable skill is never
      // planned or projected.
      expect(await readlink(projected)).toBe(before);
      expect(await lstatOrNull(join(project.root, '.claude/skills/broken'))).toBeNull();
    } finally {
      await chmod(broken, 0o755);
    }
  });

  it('links an existing root AGENTS.md from converged docs', async () => {
    const project = await initializedProject();

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(await readFile(join(project.root, 'docs/AGENTS.md'), 'utf8'))
      .toContain('- [AGENTS.md](../AGENTS.md)');
  });

  it('omits the root AGENTS.md link when converge has no AGENTS.md', async () => {
    const project = await initializedProject();
    await rm(join(project.root, 'AGENTS.md'), { force: true });

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    const docs = await readFile(join(project.root, 'docs/AGENTS.md'), 'utf8');
    expect(docs).toContain('- Root `AGENTS.md`');
    expect(docs).not.toContain('](../AGENTS.md)');
  });

  it.each(['hooks', 'rules', 'notes'])(
    'governs an unreadable .agents/%s directory with zero writes',
    async (parent) => {
      if (!canDenyRead) {
        return;
      }
      const root = await tempDir('dab-practice-source-access-');
      const directory = join(root, '.agents', parent);
      await mkdir(directory, { recursive: true });
      await chmod(directory, 0o000);
      try {
        const result = await normalizeProject({
          cwd: root,
          home: dirname(root),
          runner: goodRunner,
        });

        expect(result.ok).toBe(false);
        expect(result.exitCode).toBe(3);
        expect(result.diagnostics.some(
          (item) => item.severity === 'error'
            && item.file === `.agents/${parent}`
            && GOVERNED_SOURCE_CODES.includes(item.code),
        )).toBe(true);
        expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
        expect(await lstatOrNull(join(root, 'dab.yaml'))).toBeNull();
        expect(await lstatOrNull(join(root, 'docs'))).toBeNull();
      } finally {
        await chmod(directory, 0o755);
      }
    },
  );

  it.each(['hooks', 'rules', 'notes'])(
    'governs an unreadable .agents/%s directory in converge mode with zero writes',
    async (parent) => {
      if (!canDenyRead) {
        return;
      }
      const project = await initializedProject();
      const directory = join(project.root, '.agents', parent);
      const settings = await readFile(join(project.root, '.claude/settings.json'), 'utf8');
      await mkdir(directory, { recursive: true });
      await chmod(directory, 0o000);
      try {
        const result = await normalizeProject({
          cwd: project.root,
          home: dirname(project.root),
          runner: goodRunner,
        });

        expect(result.ok).toBe(false);
        expect(result.exitCode).toBe(3);
        expect(result.diagnostics.some(
          (item) => item.severity === 'error'
            && item.file === `.agents/${parent}`
            && GOVERNED_SOURCE_CODES.includes(item.code),
        )).toBe(true);
        expect(await readFile(join(project.root, '.claude/settings.json'), 'utf8'))
          .toBe(settings);
        expect(await lstatOrNull(join(project.root, 'docs/AGENTS.md'))).toBeNull();
      } finally {
        await chmod(directory, 0o755);
      }
    },
  );

  it('governs a regular file at global .agents/notes with zero writes', async () => {
    const fixture = await globalFixture();
    await rm(join(fixture.agents, 'notes'), { recursive: true, force: true });
    await writeFile(join(fixture.agents, 'notes'), 'not a directory\n');

    const result = await normalizeProject({
      cwd: fixture.agents,
      home: fixture.home,
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.scope).toBe('global');
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'path.conflict',
        severity: 'error',
        file: '.agents/notes',
      }),
    ]));
    expect(await lstatOrNull(join(fixture.home, '.claude/CLAUDE.md'))).toBeNull();
  });

  it.each(['hooks', 'rules', 'notes'])(
    'governs an unreadable global .agents/%s directory with zero writes',
    async (parent) => {
      if (!canDenyRead) {
        return;
      }
      const fixture = await globalFixture();
      const directory = join(fixture.agents, parent);
      await mkdir(directory, { recursive: true });
      await chmod(directory, 0o000);
      try {
        const result = await normalizeProject({
          cwd: fixture.agents,
          home: fixture.home,
          runner: goodRunner,
        });

        expect(result.ok).toBe(false);
        expect(result.exitCode).toBe(3);
        expect(result.scope).toBe('global');
        expect(result.diagnostics.some(
          (item) => item.severity === 'error'
            && item.file === `.agents/${parent}`
            && GOVERNED_SOURCE_CODES.includes(item.code),
        )).toBe(true);
        expect(await lstatOrNull(join(fixture.home, '.claude/CLAUDE.md'))).toBeNull();
      } finally {
        await chmod(directory, 0o755);
      }
    },
  );

  it('governs a regular file at global .agents/hooks with zero writes', async () => {
    const fixture = await globalFixture();
    await rm(join(fixture.agents, 'hooks'), { recursive: true, force: true });
    await writeFile(join(fixture.agents, 'hooks'), 'not a directory\n');

    const result = await normalizeProject({
      cwd: fixture.agents,
      home: fixture.home,
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.scope).toBe('global');
    expect(result.practices).toBeUndefined();
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'path.conflict',
        severity: 'error',
        file: '.agents/hooks',
      }),
    ]));
    expect(await readFile(join(fixture.agents, 'hooks'), 'utf8')).toBe('not a directory\n');
    expect(await lstatOrNull(join(fixture.home, '.claude/CLAUDE.md'))).toBeNull();
  });

  it('converges missing docs on an initialized project', async () => {
    const project = await initializedProject();

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.practices?.mode).toBe('converge');
    // The authored manifest profile is preserved.
    expect(result.practices?.profile).toBe('feature');
    expect(result.practices?.created).toContain('docs/AGENTS.md');
    expect(result.practices?.skills.created).toHaveLength(AUTHORING_SKILL_NAMES.length);
    expect(await lstatOrNull(join(project.root, 'docs/AGENTS.md'))).not.toBeNull();
    // Practice writes during the same run are discovered and projected.
    expect(await readlink(join(project.root, '.claude/skills/dab-doc-writing')))
      .toBe('../../.agents/skills/dab-doc-writing');
  });

  it('never overwrites existing docs and skills and is idempotent', async () => {
    const root = await tempDir('dab-practice-existing-');
    const authoredSkill = '---\nname: dab-doc-writing\ndescription: Authored.\n---\nAuthored.\n';
    await writeProjectFile(root, 'docs/AGENTS.md', 'authored');
    await writeProjectFile(root, '.agents/skills/dab-doc-writing/SKILL.md', authoredSkill);

    const first = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
      fix: true,
    });

    expect(first.ok).toBe(true);
    expect(await readFile(join(root, 'docs/AGENTS.md'), 'utf8')).toBe('authored');
    expect(await readFile(join(root, '.agents/skills/dab-doc-writing/SKILL.md'), 'utf8'))
      .toBe(authoredSkill);
    expect(first.practices?.created).not.toContain('docs/AGENTS.md');
    expect(first.practices?.skipped).toContain('docs/AGENTS.md');
    expect(first.practices?.skills.skipped).toContain('.agents/skills/dab-doc-writing');
    expect(first.practices?.skills.created).toHaveLength(AUTHORING_SKILL_NAMES.length - 1);

    const second = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(second.practices?.created).toEqual([]);
    expect(await readFile(join(root, 'docs/AGENTS.md'), 'utf8')).toBe('authored');
    expect(await readFile(join(root, '.agents/skills/dab-doc-writing/SKILL.md'), 'utf8'))
      .toBe(authoredSkill);
  });

  it('plans adoption in a dry run without writing', async () => {
    const root = await tempDir('dab-practice-dry-adopt-');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
      dryRun: true,
    });

    expect(result.ok).toBe(true);
    expect(result.practices?.created).toEqual(
      expect.arrayContaining(['docs/AGENTS.md', 'docs/architecture.md']),
    );
    expect(result.practices?.skills.created).toHaveLength(AUTHORING_SKILL_NAMES.length);
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'docs/AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, '.agents/skills/dab-doc-writing/SKILL.md'))).toBeNull();
  });

  it('plans convergence in a dry run without writing', async () => {
    const project = await initializedProject();
    const settings = await readFile(join(project.root, '.claude/settings.json'), 'utf8');

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
      dryRun: true,
    });

    expect(result.ok).toBe(true);
    expect(result.practices?.mode).toBe('converge');
    expect(result.practices?.created).toContain('docs/AGENTS.md');
    expect(result.practices?.skills.created).toHaveLength(AUTHORING_SKILL_NAMES.length);
    expect(await lstatOrNull(join(project.root, 'docs/AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(project.root, '.agents/skills/dab-doc-writing'))).toBeNull();
    expect(await readFile(join(project.root, '.claude/settings.json'), 'utf8'))
      .toBe(settings);
  });

  it('blocks all writes when the practice plan conflicts', async () => {
    const project = await initializedProject();
    await writeProjectFile(project.root, 'docs', 'not a directory');
    const settings = await readFile(join(project.root, '.claude/settings.json'), 'utf8');

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.practices?.mode).toBe('converge');
    expect(result.practices?.diagnostics.map((item) => item.code))
      .toContain('path.conflict');
    expect(result.practices?.created).toEqual([]);
    // Planned directories stay visible even though nothing was written.
    expect(result.practices?.directories).toEqual(expect.arrayContaining(
      skillNames.map((name) => `.agents/skills/${name}`),
    ));
    expect(await readFile(join(project.root, 'docs'), 'utf8')).toBe('not a directory');
    expect(await readFile(join(project.root, '.claude/settings.json'), 'utf8'))
      .toBe(settings);
    expect(await lstatOrNull(join(project.root, '.agents/skills/dab-doc-writing')))
      .toBeNull();
  });

  it('omits practices for global scope', async () => {
    const fixture = await globalFixture();

    const result = await normalizeProject({
      cwd: join(fixture.home, '.agents'),
      home: fixture.home,
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.practices).toBeUndefined();
    expect(await lstatOrNull(join(fixture.home, 'docs'))).toBeNull();
    expect(await lstatOrNull(join(fixture.home, '.agents/skills/dab-doc-writing')))
      .toBeNull();
  });

  it('imports a physical .claude authoring skill instead of planning the template', async () => {
    const project = await initializedProject();
    const physical = '---\nname: dab-doc-writing\ndescription: User copy.\n---\nUser copy.\n';
    await writeProjectFile(
      project.root,
      '.claude/skills/dab-doc-writing/SKILL.md',
      physical,
    );

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(await readFile(
      join(project.root, '.agents/skills/dab-doc-writing/SKILL.md'),
      'utf8',
    )).toBe(physical);
    expect(result.adoption?.imports?.map((entry) => entry.target))
      .toContain('.agents/skills/dab-doc-writing');
    expect(result.adoption?.importActions).toEqual(expect.arrayContaining([
      'import .claude/skills/dab-doc-writing -> .agents/skills/dab-doc-writing',
    ]));
    expect(result.practices?.skills.created)
      .not.toContain('.agents/skills/dab-doc-writing/SKILL.md');
    expect(result.practices?.skills.created).toHaveLength(AUTHORING_SKILL_NAMES.length - 1);
    expect(await readlink(join(project.root, '.claude/skills/dab-doc-writing')))
      .toBe('../../.agents/skills/dab-doc-writing');
  });

  it('keeps an existing authored skill when .claude has a physical copy', async () => {
    const project = await initializedProject();
    const authored = '---\nname: dab-doc-writing\ndescription: Authored.\n---\nAuthored.\n';
    const physical = '---\nname: dab-doc-writing\ndescription: Physical.\n---\nPhysical.\n';
    await writeProjectFile(
      project.root,
      '.agents/skills/dab-doc-writing/SKILL.md',
      authored,
    );
    await writeProjectFile(
      project.root,
      '.claude/skills/dab-doc-writing/SKILL.md',
      physical,
    );

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(await readFile(
      join(project.root, '.agents/skills/dab-doc-writing/SKILL.md'),
      'utf8',
    )).toBe(authored);
    expect(await readlink(join(project.root, '.claude/skills/dab-doc-writing')))
      .toBe('../../.agents/skills/dab-doc-writing');
    expect(result.practices?.skills.created)
      .not.toContain('.agents/skills/dab-doc-writing/SKILL.md');
    expect(result.practices?.skills.skipped).toContain('.agents/skills/dab-doc-writing');
    expect(result.adoption?.backups.length).toBe(1);
  });

  it('does not write practice files when an initialized import is invalid', async () => {
    const project = await initializedProject();
    await writeFile(join(project.root, '.claude/agents/bad.md'), '---\nname: bad\n---\n');
    const settings = await readFile(join(project.root, '.claude/settings.json'), 'utf8');

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics.map((item) => item.code)).toContain('agent.invalid-frontmatter');
    expect(result.practices?.mode).toBe('converge');
    expect(result.practices?.created).toEqual(
      expect.arrayContaining(['docs/AGENTS.md', 'docs/architecture.md']),
    );
    expect(result.practices?.skills.created).toHaveLength(AUTHORING_SKILL_NAMES.length);
    expect(await lstatOrNull(join(project.root, 'docs'))).toBeNull();
    expect(await lstatOrNull(join(project.root, '.agents/skills/dab-doc-writing')))
      .toBeNull();
    expect(await readFile(join(project.root, '.claude/settings.json'), 'utf8'))
      .toBe(settings);
  });

  it('does not write practice files when no target is enabled', async () => {
    const project = await initializedProject();
    const manifestPath = join(project.root, 'dab.yaml');
    const manifest = await readFile(manifestPath, 'utf8');
    await writeFile(manifestPath, manifest.replace('enabled: true', 'enabled: false'));

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics.map((item) => item.code)).toContain('target.none');
    expect(result.practices?.mode).toBe('converge');
    expect(result.practices?.created).toEqual(
      expect.arrayContaining(['docs/AGENTS.md', 'docs/architecture.md']),
    );
    expect(result.practices?.skills.created).toHaveLength(AUTHORING_SKILL_NAMES.length);
    expect(await lstatOrNull(join(project.root, 'docs'))).toBeNull();
    expect(await lstatOrNull(join(project.root, '.agents/skills/dab-doc-writing')))
      .toBeNull();
  });

  it('keeps planned practice fields when an import blocks adoption', async () => {
    const root = await tempDir('dab-practice-import-block-');
    await writeProjectFile(root, '.claude/agents/bad.md', '---\nname: bad\n---\n');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.practices?.mode).toBe('adoption');
    expect(result.practices?.created).toEqual(
      expect.arrayContaining(['docs/AGENTS.md', 'docs/architecture.md']),
    );
    expect(result.practices?.skills.created).toHaveLength(AUTHORING_SKILL_NAMES.length);
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'docs/AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, '.agents/skills/dab-doc-writing'))).toBeNull();
  });

  it('prints language and practice create lines once in human output', async () => {
    const project = await initializedProject();
    const captured = capture();

    const code = await runNormalize(
      { cwd: project.root, home: dirname(project.root), runner: goodRunner },
      captured.io,
    );

    expect(code).toBe(0);
    const output = captured.stdout.join('');
    expect(output.match(/Language: en \(source: [^)]+\)/g)).toHaveLength(1);
    expect(output).toContain('create docs/AGENTS.md');
    expect(output).toContain('create .agents/skills/dab-doc-writing/SKILL.md');
  });
});

describe('normalize managed skills', () => {
  const docWriting = 'dab-doc-writing' as const;
  const allSkills = AUTHORING_SKILL_NAMES;

  function managedFile(name: AuthoringSkillName): string {
    return `.agents/skills/${name}/SKILL.md`;
  }

  function legacyBody(name: AuthoringSkillName, version = '0.1.0'): Promise<string> {
    return renderAuthoringSkill(name, version).then(
      (text) => text.replace(/ sha256=[0-9a-f]{64}/, ''),
    );
  }

  async function writeManaged(
    root: string,
    name: AuthoringSkillName,
    content: string,
  ): Promise<string> {
    const file = managedFile(name);
    await writeProjectFile(root, file, content);
    return file;
  }

  function expectCurrentManaged(text: string): void {
    const marker = parseSkillMarker(text);
    expect(marker?.version).toBe(DAB_VERSION);
    expect(marker?.sha256).toBe(hashSkillBody(text));
  }

  it('creates a managed skill exactly once when its directory exists without SKILL.md', async () => {
    const root = await tempDir('dab-managed-create-');
    await mkdir(join(root, '.agents/skills', docWriting), { recursive: true });

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.practices?.mode).toBe('adoption');
    const created = result.practices?.skills.created ?? [];
    expect([...created].sort()).toEqual(allSkills.map(managedFile).sort());
    // Each skill is created by exactly one writer.
    expect(new Set(created).size).toBe(created.length);
    const actions = result.adoption?.sourceActions ?? [];
    expect(actions.filter((action) => action === `create skill ${managedFile(docWriting)}`))
      .toHaveLength(1);
    // The directory without SKILL.md is managed, never planned by the authoring pack.
    expect(actions).not.toContain(`create ${managedFile(docWriting)}`);
    for (const name of allSkills.filter((item) => item !== docWriting)) {
      expect(actions.filter((action) => action === `create ${managedFile(name)}`))
        .toHaveLength(1);
      expect(actions).not.toContain(`create skill ${managedFile(name)}`);
    }
    const text = await readFile(join(root, managedFile(docWriting)), 'utf8');
    expectCurrentManaged(text);
  });

  it('migrates a legacy managed skill during adoption', async () => {
    const root = await tempDir('dab-managed-legacy-');
    const file = await writeManaged(root, docWriting, await legacyBody(docWriting));

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.practices?.skills.migrated).toEqual([file]);
    expect(result.practices?.skills.legacy).toEqual([]);
    expect(result.adoption?.sourceActions).toContain(`migrate skill ${file}`);
    expectCurrentManaged(await readFile(join(root, file), 'utf8'));
  });

  it('plans a legacy migration in an adoption dry run without writing', async () => {
    const root = await tempDir('dab-managed-legacy-dry-');
    const legacy = await legacyBody(docWriting);
    const file = await writeManaged(root, docWriting, legacy);

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
      dryRun: true,
    });

    expect(result.ok).toBe(true);
    expect(result.dryRun).toBe(true);
    expect(result.practices?.mode).toBe('adoption');
    expect(result.practices?.skills.migrated).toEqual([file]);
    expect(result.practices?.skills.legacy).toEqual([]);
    expect(result.actions).toContain(`migrate skill ${file}`);
    expect(await readFile(join(root, file), 'utf8')).toBe(legacy);
    expect(await lstatOrNull(join(root, 'docs/AGENTS.md'))).toBeNull();
  });

  it('preserves a managed skill edited between planning and applying', async () => {
    const root = await tempDir('dab-managed-concurrent-');
    const stale = await renderAuthoringSkill(docWriting, '0.1.0');
    const file = await writeManaged(root, docWriting, stale);
    for (const name of allSkills.filter((item) => item !== docWriting)) {
      await writeManaged(root, name, await renderAuthoringSkill(name, DAB_VERSION));
    }
    const preparation = await prepareNormalizeAdoption({
      cwd: root,
      home: dirname(root),
    });
    const edited = `${stale}\nLocal edit after planning.\n`;
    await writeFile(join(root, file), edited);

    const applied = await applyNormalizeAdoption(
      { ...preparation, claudePlan: undefined },
      { dryRun: false, backupRoot: join(root, '.dab/backups/test') },
    );

    expect(await readFile(join(root, file), 'utf8')).toBe(edited);
    expect(applied.managed?.updated).toEqual([]);
    expect(applied.managed?.concurrent).toEqual([file]);
    expect(applied.managed?.skipped).toContain(file);
    expect(applied.managed?.actions).toContain(
      `skip skill ${file} (concurrent-change)`,
    );
    expect(applied.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'practice.skill-concurrent-change',
        severity: 'warning',
        file,
      }),
    ]));
  });

  it('preserves a modified legacy skill and still completes other practice writes', async () => {
    const root = await tempDir('dab-managed-legacy-fork-');
    const legacy = `${await legacyBody(docWriting)}\nLocal note.\n`;
    const file = await writeManaged(root, docWriting, legacy);

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.practices?.skills.legacy).toEqual([file]);
    expect(result.practices?.skills.skipped).toContain(file);
    expect(result.practices?.skills.migrated).toEqual([]);
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'practice.skill-legacy',
        severity: 'warning',
        file,
      }),
    ]));
    expect(result.adoption?.sourceActions).toContain(`skip skill ${file} (legacy)`);
    expect(await readFile(join(root, file), 'utf8')).toBe(legacy);
    // Warnings never block the other practice files.
    expect(result.practices?.created).toContain('docs/AGENTS.md');
    expect(await lstatOrNull(join(root, 'docs/AGENTS.md'))).not.toBeNull();
  });

  it('reports a mismatched marker separately from unversioned skills', async () => {
    const root = await tempDir('dab-managed-mismatch-');
    // Keep the body/frontmatter valid for the directory and change only the
    // marker name, so discovery never sees a duplicate skill name.
    const mismatched = (await renderAuthoringSkill(docWriting, DAB_VERSION)).replace(
      'dab-skill: dab-doc-writing@',
      'dab-skill: dab-other-skill@',
    );
    const file = await writeManaged(root, docWriting, mismatched);

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.practices?.skills.markerMismatch).toEqual([file]);
    expect(result.practices?.skills.unversioned).toEqual([]);
    expect(result.practices?.skills.skipped).toContain(file);
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'practice.skill-marker-mismatch',
        severity: 'warning',
        file,
      }),
    ]));
    expect(result.adoption?.sourceActions)
      .toContain(`skip skill ${file} (marker-mismatch)`);
  });

  it('updates a stale managed skill on an initialized project', async () => {
    const project = await initializedProject();
    const stale = await renderAuthoringSkill(docWriting, '0.1.0');
    const file = await writeManaged(project.root, docWriting, stale);

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.practices?.mode).toBe('converge');
    expect(result.practices?.skills.updated).toEqual([file]);
    expect(result.practices?.skills.created).toHaveLength(AUTHORING_SKILL_NAMES.length - 1);
    expect(result.adoption?.sourceActions).toContain(`update skill ${file}`);
    expectCurrentManaged(await readFile(join(project.root, file), 'utf8'));
  });

  it('preserves a newer managed skill on an initialized project', async () => {
    const project = await initializedProject();
    const newer = await renderAuthoringSkill(docWriting, '9.9.9');
    const file = await writeManaged(project.root, docWriting, newer);

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.practices?.skills.newer).toEqual([file]);
    expect(result.practices?.skills.updated).toEqual([]);
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'practice.skill-newer',
        severity: 'warning',
        file,
      }),
    ]));
    expect(result.adoption?.sourceActions).toContain(`skip skill ${file} (newer)`);
    expect(await readFile(join(project.root, file), 'utf8')).toBe(newer);
  });

  it('preserves a modified managed skill and completes targets', async () => {
    const project = await initializedProject();
    const modified = `${await renderAuthoringSkill(docWriting, DAB_VERSION)}\nLocal note.\n`;
    const file = await writeManaged(project.root, docWriting, modified);

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.practices?.skills.modified).toEqual([file]);
    expect(result.practices?.skills.updated).toEqual([]);
    expect(result.practices?.skills.skipped).toContain(file);
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'practice.skill-modified',
        severity: 'warning',
        file,
      }),
    ]));
    expect(result.adoption?.sourceActions).toContain(`skip skill ${file} (modified)`);
    expect(await readFile(join(project.root, file), 'utf8')).toBe(modified);
    // The other missing authoring skills and Claude targets still converge.
    expect(result.practices?.skills.created).toHaveLength(AUTHORING_SKILL_NAMES.length - 1);
    expect(result.targets).toHaveLength(1);
    expect(await lstatOrNull(join(project.root, '.claude/settings.json'))).not.toBeNull();
  });

  it('plans a stale update in a dry run without writing', async () => {
    const project = await initializedProject();
    const stale = await renderAuthoringSkill(docWriting, '0.1.0');
    const file = await writeManaged(project.root, docWriting, stale);
    const settings = await readFile(join(project.root, '.claude/settings.json'), 'utf8');

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
      dryRun: true,
    });

    expect(result.ok).toBe(true);
    expect(result.dryRun).toBe(true);
    expect(result.practices?.skills.updated).toEqual([file]);
    expect(result.actions).toContain(`update skill ${file}`);
    expect(await readFile(join(project.root, file), 'utf8')).toBe(stale);
    expect(await lstatOrNull(join(project.root, '.agents/skills/dab-architecture-writing')))
      .toBeNull();
    expect(await readFile(join(project.root, '.claude/settings.json'), 'utf8'))
      .toBe(settings);
  });

  it('blocks all writes when a managed skill path is not a regular file', async () => {
    const project = await initializedProject();
    const file = managedFile(docWriting);
    await mkdir(join(project.root, file), { recursive: true });
    const settings = await readFile(join(project.root, '.claude/settings.json'), 'utf8');

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'practice.skill-path',
        severity: 'error',
        file,
      }),
    ]));
    expect(result.practices?.skills.created).not.toContain(file);
    expect(await lstatOrNull(join(project.root, 'docs/AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(project.root, '.agents/skills/dab-architecture-writing')))
      .toBeNull();
    expect(await readFile(join(project.root, '.claude/settings.json'), 'utf8'))
      .toBe(settings);
  });

  it('does not run managed skills for global scope', async () => {
    const fixture = await globalFixture();
    const stale = await renderAuthoringSkill(docWriting, '0.1.0');
    const file = await writeManaged(fixture.home, docWriting, stale);

    const result = await normalizeProject({
      cwd: join(fixture.home, '.agents'),
      home: fixture.home,
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.scope).toBe('global');
    expect(result.practices).toBeUndefined();
    expect(await readFile(join(fixture.home, file), 'utf8')).toBe(stale);
  });
});

describe('normalize adoption dry-run plans', () => {
  it('previews import, backup and symlink actions for an initialized project', async () => {
    const project = await initializedProject();
    await writeFile(
      join(project.root, '.claude/agents/extra.md'),
      agentSource('extra', 'Extra.'),
    );

    const result = await normalizeProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
      dryRun: true,
    });

    expect(result.ok).toBe(true);
    expect(result.actions).toEqual(expect.arrayContaining([
      'import .claude/agents/extra.md -> .agents/agents/extra.md',
      'symlink .claude/agents/extra.md -> ../../.agents/agents/extra.md',
    ]));
    expect(
      result.actions.some((action) =>
        action.startsWith('backup .claude/agents/extra.md -> .dab/backups/')),
    ).toBe(true);
    expect(result.adoption?.backups).toHaveLength(1);
    expect(result.adoption?.backups[0])
      .toMatch(/^\.dab\/backups\/.*\/\.claude\/agents\/extra\.md$/);
    expect(await lstatOrNull(join(project.root, '.agents/agents/extra.md'))).toBeNull();
    expect((await lstat(join(project.root, '.claude/agents/extra.md'))).isFile()).toBe(true);
  });

  it('previews global skill imports with backup paths', async () => {
    const fixture = await globalFixture();
    const home = fixture.home;
    await writeProjectFile(
      home,
      '.claude/skills/pdf-tools/SKILL.md',
      skillSource('pdf-tools', 'PDF.'),
    );

    const result = await normalizeProject({
      cwd: join(home, '.agents'),
      home,
      runner: goodRunner,
      dryRun: true,
    });

    expect(result.ok).toBe(true);
    expect(result.actions).toEqual(expect.arrayContaining([
      'import .claude/skills/pdf-tools -> .agents/skills/pdf-tools',
      'symlink .claude/skills/pdf-tools -> ../../.agents/skills/pdf-tools',
    ]));
    expect(result.adoption?.backups).toHaveLength(1);
    expect(result.adoption?.backups[0])
      .toMatch(/^\.dab\/backups\/.*\/\.claude\/skills\/pdf-tools$/);
    expect((await lstat(join(home, '.claude/skills/pdf-tools'))).isDirectory()).toBe(true);
    expect(await lstatOrNull(join(home, '.agents/skills/pdf-tools'))).toBeNull();
  });

  it('prints adoption source, import and backup actions in human output', async () => {
    const project = await initializedProject();
    await writeFile(
      join(project.root, '.claude/agents/extra.md'),
      agentSource('extra', 'Extra.'),
    );
    const captured = capture();

    const code = await runNormalize(
      { cwd: project.root, home: dirname(project.root), runner: goodRunner },
      captured.io,
    );

    expect(code).toBe(0);
    const output = captured.stdout.join('');
    expect(output).toContain('import .claude/agents/extra.md -> .agents/agents/extra.md');
    expect(output).toContain('symlink .claude/agents/extra.md -> ../../.agents/agents/extra.md');
    expect(output).toContain('.dab/backups/');
    expect(output).toMatch(/backup \.claude\/agents\/extra\.md -> \.dab\/backups\//);
  });

  it('prints planned import actions and backup paths in a human dry run', async () => {
    const project = await initializedProject();
    await writeFile(
      join(project.root, '.claude/agents/extra.md'),
      agentSource('extra', 'Extra.'),
    );
    const captured = capture();

    const code = await runNormalize(
      {
        cwd: project.root,
        home: dirname(project.root),
        runner: goodRunner,
        dryRun: true,
      },
      captured.io,
    );

    expect(code).toBe(0);
    const output = captured.stdout.join('');
    expect(output).toContain('dab normalize (dry run)');
    expect(output).toContain('import .claude/agents/extra.md -> .agents/agents/extra.md');
    expect(output).toContain('symlink .claude/agents/extra.md -> ../../.agents/agents/extra.md');
    expect(output).toMatch(/backup \.claude\/agents\/extra\.md -> \.dab\/backups\//);
    expect((await lstat(join(project.root, '.claude/agents/extra.md'))).isFile()).toBe(true);
  });

  it('previews uninitialized import plans in actions and backup paths', async () => {
    const root = await tempDir('dab-adopt-dry-plan-');
    await writeProjectFile(root, '.claude/agents/extra.md', agentSource('extra', 'Extra.'));

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
      dryRun: true,
    });

    expect(result.ok).toBe(true);
    expect(result.actions).toEqual(expect.arrayContaining([
      'create AGENTS.md',
      'import .claude/agents/extra.md -> .agents/agents/extra.md',
      'symlink .claude/agents/extra.md -> ../../.agents/agents/extra.md',
    ]));
    expect(result.adoption?.backups).toHaveLength(1);
    expect(result.adoption?.backups[0])
      .toMatch(/^\.dab\/backups\/.*\/\.claude\/agents\/extra\.md$/);
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, '.agents/agents/extra.md'))).toBeNull();
  });
});

describe('normalize managed gates', () => {
  it('adopts gates alongside practice files with one writer per path', async () => {
    const root = await tempDir('dab-gate-adopt-');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(true);
    expect(result.practices?.mode).toBe('adoption');
    expect([...(result.practices?.gates?.created ?? [])].sort())
      .toEqual([...GATE_PATHS].sort());
    expect(result.practices?.gates?.updated).toEqual([]);
    expect(result.practices?.gates?.modified).toEqual([]);
    expect((await lstat(join(root, 'scripts'))).isDirectory()).toBe(true);
    for (const path of GATE_PATHS) {
      expect(await lstatOrNull(join(root, path))).not.toBeNull();
      // The practice/source phase owns the create; the gate writer must not
      // plan the same file a second time.
      expect(result.actions.filter((action) => action === `create gate ${path}`))
        .toHaveLength(1);
      expect(result.actions).not.toContain(`create ${path}`);
      expect(
        result.adoption?.sourceActions.filter((action) => action.endsWith(` ${path}`)),
      ).toHaveLength(1);
    }
    expect(await readFile(join(root, GATE_CONFIG), 'utf8')).toContain('version: 1');
  });

  it('reports gate creation in an adoption dry run without writing', async () => {
    const root = await tempDir('dab-gate-adopt-dry-');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
      dryRun: true,
    });

    expect(result.ok).toBe(true);
    expect(result.dryRun).toBe(true);
    expect(result.practices?.mode).toBe('adoption');
    expect([...(result.practices?.gates?.created ?? [])].sort())
      .toEqual([...GATE_PATHS].sort());
    for (const path of GATE_PATHS) {
      expect(result.actions).toContain(`create gate ${path}`);
      expect(await lstatOrNull(join(root, path))).toBeNull();
    }
    expect(await lstatOrNull(join(root, 'scripts'))).toBeNull();
  });

  it('blocks adoption writes for an invalid gate config without creating scripts', async () => {
    const root = await tempDir('dab-gate-adopt-invalid-');
    await writeProjectFile(root, '.agents/gates.yaml', 'version: nope\n');

    const result = await normalizeProject({
      cwd: root,
      home: dirname(root),
      runner: goodRunner,
    });

    expect(result.ok).toBe(false);
    expect(result.exitCode).toBe(3);
    expect(result.adoption?.phase).toBe('partial');
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'gate.config-invalid',
        severity: 'error',
        file: GATE_CONFIG,
      }),
    ]));
    expect(result.practices?.gates?.created).toEqual([]);
    expect(await readFile(join(root, GATE_CONFIG), 'utf8')).toBe('version: nope\n');
    expect(await lstatOrNull(join(root, GATE_RUNNER))).toBeNull();
    expect(await lstatOrNull(join(root, GATE_SNAPSHOT))).toBeNull();
    expect(await lstatOrNull(join(root, 'scripts'))).toBeNull();
    expect(await lstatOrNull(join(root, 'AGENTS.md'))).toBeNull();
    expect(await lstatOrNull(join(root, 'dab.yaml'))).toBeNull();
  });

  it('plans one writer per gate path in the preparation', async () => {
    const root = await tempDir('dab-gate-one-writer-');

    const preparation = await prepareNormalizeAdoption({
      cwd: root,
      home: dirname(root),
    });

    expect(preparation.gates).toBeDefined();
    // The verification pack owns every missing file, so the gate plan must
    // carry no create action or content for them.
    expect(preparation.gates?.plan.actions.filter((action) => action.kind === 'create'))
      .toEqual([]);
    expect(Object.keys(preparation.gates?.plan.files ?? {})).toEqual([]);
    for (const path of GATE_PATHS) {
      expect(Object.keys(preparation.practicePlan?.files ?? {})).toContain(path);
    }
  });

  it('consumes suppressGateUpdates by preserving a stale runner', async () => {
    const staleRunner = renderGateRunner('0.0.1');

    async function prepareAndApply(suppress: boolean) {
      const root = await tempDir(suppress ? 'dab-gate-suppress-' : 'dab-gate-update-');
      await writeProjectFile(root, GATE_CONFIG, VALID_GATE_CONFIG);
      await writeProjectFile(root, GATE_RUNNER, staleRunner);
      const preparation = await prepareNormalizeAdoption({
        cwd: root,
        home: dirname(root),
        ...(suppress ? { suppressGateUpdates: true } : {}),
      });
      const applied = await applyNormalizeAdoption(
        { ...preparation, claudePlan: undefined },
        { dryRun: false, backupRoot: join(root, '.dab/backups/test') },
      );
      return { root, applied };
    }

    const updated = await prepareAndApply(false);
    expect(await readFile(join(updated.root, GATE_RUNNER), 'utf8'))
      .toBe(renderGateRunner(DAB_VERSION));
    expect(updated.applied.gates?.updated).toContain(GATE_RUNNER);

    const suppressed = await prepareAndApply(true);
    expect(await readFile(join(suppressed.root, GATE_RUNNER), 'utf8')).toBe(staleRunner);
    expect(suppressed.applied.gates?.updated).toEqual([]);
    expect(suppressed.applied.gates?.skipped).toContain(GATE_RUNNER);
    expect(suppressed.applied.actions).toContain(
      `skip gate ${GATE_RUNNER} (updates-suppressed)`,
    );
    // Suppression only skips updates: missing artifacts are still created from
    // the authored configuration.
    expect(suppressed.applied.gates?.created).toContain(GATE_SNAPSHOT);
    expect(await lstatOrNull(join(suppressed.root, GATE_SNAPSHOT))).not.toBeNull();
  });

  it('surfaces a concurrent gate update as a warning', async () => {
    const root = await tempDir('dab-gate-concurrent-');
    await writeProjectFile(root, GATE_CONFIG, VALID_GATE_CONFIG);
    await writeProjectFile(root, GATE_RUNNER, renderGateRunner('0.0.1'));
    const preparation = await prepareNormalizeAdoption({
      cwd: root,
      home: dirname(root),
    });
    const edited = `${renderGateRunner('0.0.1')}\n// local edit after planning\n`;
    await writeFile(join(root, GATE_RUNNER), edited);

    const applied = await applyNormalizeAdoption(
      { ...preparation, claudePlan: undefined },
      { dryRun: false, backupRoot: join(root, '.dab/backups/test') },
    );

    expect(await readFile(join(root, GATE_RUNNER), 'utf8')).toBe(edited);
    expect(applied.gates?.updated).toEqual([]);
    expect(applied.gates?.skipped).toContain(GATE_RUNNER);
    expect(applied.actions).toContain(`skip gate ${GATE_RUNNER} (concurrent-change)`);
    expect(applied.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'verification.artifact-concurrent-change',
        severity: 'warning',
        file: GATE_RUNNER,
      }),
    ]));
  });

  it('warns when a practice-owned gate file appears after planning', async () => {
    const root = await tempDir('dab-gate-practice-concurrent-');
    await writeProjectFile(root, GATE_CONFIG, VALID_GATE_CONFIG);
    const preparation = await prepareNormalizeAdoption({
      cwd: root,
      home: dirname(root),
    });
    const appeared = renderGateRunner('0.0.9');
    await writeProjectFile(root, GATE_RUNNER, appeared);

    const applied = await applyNormalizeAdoption(
      { ...preparation, claudePlan: undefined },
      { dryRun: false, backupRoot: join(root, '.dab/backups/test') },
    );

    expect(await readFile(join(root, GATE_RUNNER), 'utf8')).toBe(appeared);
    expect(applied.gates?.created).not.toContain(GATE_RUNNER);
    expect(applied.gates?.skipped).toContain(GATE_RUNNER);
    expect(applied.actions).toContain(`skip gate ${GATE_RUNNER} (concurrent-change)`);
    expect(applied.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'verification.artifact-concurrent-change',
        severity: 'warning',
        file: GATE_RUNNER,
      }),
    ]));
    // The concurrently created file never blocks creating the other artifacts.
    expect(applied.gates?.created).toContain(GATE_SNAPSHOT);
  });

  it('reports a path-conflict skip when a planned update becomes unsafe', async () => {
    const root = await tempDir('dab-gate-path-conflict-');
    const outside = await tempDir('dab-gate-path-outside-');
    await writeProjectFile(root, GATE_CONFIG, VALID_GATE_CONFIG);
    await writeProjectFile(root, GATE_RUNNER, renderGateRunner('0.0.1'));
    const preparation = await prepareNormalizeAdoption({
      cwd: root,
      home: dirname(root),
    });
    await rm(join(root, 'scripts'), { recursive: true });
    await symlink(outside, join(root, 'scripts'), 'dir');

    const applied = await applyNormalizeAdoption(
      { ...preparation, sourcePlan: undefined, claudePlan: undefined },
      { dryRun: false, backupRoot: join(root, '.dab/backups/test') },
    );

    expect(applied.gates?.updated).toEqual([]);
    expect(applied.gates?.skipped).toContain(GATE_RUNNER);
    expect(applied.actions).toContain(`skip gate ${GATE_RUNNER} (path-conflict)`);
    expect(applied.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'verification.artifact-path',
        severity: 'error',
        file: GATE_RUNNER,
      }),
    ]));
    expect(await readdir(outside)).toEqual([]);
  });

  it('returns no gate plan for global scope', async () => {
    const fixture = await globalFixture();

    const preparation = await prepareNormalizeAdoption({
      cwd: join(fixture.home, '.agents'),
      home: fixture.home,
    });

    expect(preparation.gates).toBeUndefined();
  });
});
