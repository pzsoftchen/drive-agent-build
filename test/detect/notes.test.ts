import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { detectProject } from '../../src/commands/detect.ts';
import { initializeProject } from '../../src/commands/init.ts';
import { normalizeProject } from '../../src/commands/normalize.ts';
import { lstatOrNull } from '../../src/core/fs-atomic.ts';
import type { CommandRunner } from '../../src/core/command.ts';
import { populateProject } from '../helpers/initialized.ts';
import { makeProject } from '../helpers/project.ts';
import { verifyProjectNotes } from '../../src/detect/notes.ts';
import { makeTempDir } from '../helpers/tmp.ts';

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await makeTempDir('dab-detect-notes-');
  dirs.push(dir);
  return dir;
}

function note(options: {
  status?: string;
  sections?: string[];
  title?: string;
} = {}): string {
  const sections = options.sections ?? [
    'Problem',
    'Decision',
    'Alternatives considered',
    'Consequences',
  ];
  return `# Agent Note: ${options.title ?? 'Example decision'}

Status: ${options.status ?? 'implemented'}

${sections.map((section) => `## ${section}\n\nContent.\n`).join('\n')}`;
}

async function write(root: string, relativePath: string, content: string): Promise<void> {
  await mkdir(dirname(join(root, relativePath)), { recursive: true });
  await writeFile(join(root, relativePath), content);
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('verifyProjectNotes', () => {
  it('accepts an implemented English note in a lifecycle/class folder', async () => {
    const root = await tempDir();
    await write(
      root,
      '.agents/notes/implemented/architecture/2026-12-16-example.md',
      note(),
    );
    expect(await verifyProjectNotes(root)).toEqual([]);
  });

  it('accepts a Chinese implemented note with Chinese section headings', async () => {
    const root = await tempDir();
    await write(
      root,
      '.agents/notes/implemented/bug-fix/2026-12-16-example.md',
      note({
        title: '示例修复',
        sections: ['问题', '决策', '曾考虑的替代方案', '后果'],
      }),
    );
    expect(await verifyProjectNotes(root)).toEqual([]);
  });

  it('rejects a flat note and explains the lifecycle/class path', async () => {
    const root = await tempDir();
    await write(root, '.agents/notes/2026-12-16-example.md', note());
    const diagnostics = await verifyProjectNotes(root);
    expect(diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'note.class',
        severity: 'error',
        file: '.agents/notes/2026-12-16-example.md',
      }),
    ]));
  });

  it('rejects unknown classes, lifecycles and date-less names', async () => {
    const root = await tempDir();
    await write(root, '.agents/notes/implemented/not-a-class/2026-12-16-example.md', note());
    await write(root, '.agents/notes/draft/architecture/2026-12-16-example.md', note());
    await write(root, '.agents/notes/implemented/architecture/0001-example.md', note());
    const codes = (await verifyProjectNotes(root)).map((item) => item.code);
    expect(codes).toContain('note.class');
    expect(codes).toContain('note.filename');
  });

  it('requires matching status and lifecycle sections', async () => {
    const root = await tempDir();
    await write(
      root,
      '.agents/notes/proposed/architecture/2026-12-16-example.md',
      note({ status: 'implemented' }),
    );
    await write(
      root,
      '.agents/notes/implemented/architecture/2026-12-17-example.md',
      note({ sections: ['Problem', 'Decision', 'Consequences'] }),
    );
    const codes = (await verifyProjectNotes(root)).map((item) => item.code);
    expect(codes).toContain('note.status');
    expect(codes).toContain('note.section');
  });

  it('skips guides, translations and gitkeep while validating frozen archives', async () => {
    const root = await tempDir();
    await write(root, '.agents/notes/README.md', '# Agent Notes\n');
    await write(root, '.agents/notes/AGENTS.md', '# Instructions\n');
    await write(root, '.agents/notes/implemented/architecture/.gitkeep', '');
    await write(root, '.agents/notes/implemented/architecture/2026-12-16-example.zh.md', 'translated');
    expect(await verifyProjectNotes(root)).toEqual([]);

    await write(root, '.agents/notes/archived/architecture/2026-12-16-old.md', 'old format');
    expect((await verifyProjectNotes(root)).map((item) => item.code)).toContain('note.archive-manifest');
  });
});


const goodRunner: CommandRunner = async () => ({
  stdout: '2.1.325 (Claude Code)\n',
  stderr: '',
  exitCode: 0,
});

const CLEAN_DOCS_AGENTS = `# Documentation guide

One place per fact. Write in English only.
`;

const CLEAN_ARCHITECTURE = `# Architecture

## Project facts

- Project: Demo

## System purpose

DAB verifies the practice layer.

## Composition

One module.

## Runtime flow

Detect reads authored files.

## Module boundaries

Single module.

## Extension points

None.

## Invariants

Tests pass.

## Verification

Run pnpm test.
`;

async function initializedProject() {
  const project = await makeProject('dab-detect-notes-project-');
  dirs.push(project.root);
  await populateProject(project);
  await normalizeProject({ cwd: project.root, runner: goodRunner });
  await writeFile(join(project.root, 'docs/AGENTS.md'), CLEAN_DOCS_AGENTS);
  await writeFile(join(project.root, 'docs/architecture.md'), CLEAN_ARCHITECTURE);
  return project;
}

describe('project Agent Note integration', () => {
  it('scaffolds notes guides, class directories and gitkeep during init', async () => {
    const root = await makeTempDir('dab-init-notes-project-');
    dirs.push(root);
    const result = await initializeProject({ cwd: root, runner: goodRunner });
    expect(result.ok).toBe(true);
    for (const file of [
      '.agents/notes/README.md',
      '.agents/notes/AGENTS.md',
      '.agents/notes/proposed/AGENTS.md',
      '.agents/notes/implemented/AGENTS.md',
      '.agents/notes/rejected/AGENTS.md',
      '.agents/notes/archived/AGENTS.md',
      '.agents/notes/archived/manifest.json',
      '.agents/notes/implemented/architecture/.gitkeep',
      '.agents/notes/implemented/bug-fix/.gitkeep',
      '.agents/notes/implemented/process/.gitkeep',
    ]) {
      expect(await lstatOrNull(join(root, file)), file).not.toBeNull();
    }
  });

  it('scaffolds lifecycle/class guides and gitkeep under .agents/notes', async () => {
    const project = await initializedProject();
    for (const file of [
      '.agents/notes/README.md',
      '.agents/notes/AGENTS.md',
      '.agents/notes/proposed/AGENTS.md',
      '.agents/notes/implemented/AGENTS.md',
      '.agents/notes/rejected/AGENTS.md',
      '.agents/notes/archived/AGENTS.md',
      '.agents/notes/archived/manifest.json',
      '.agents/notes/implemented/architecture/.gitkeep',
      '.agents/notes/implemented/bug-fix/.gitkeep',
      '.agents/notes/implemented/process/.gitkeep',
    ]) {
      expect(await lstatOrNull(join(project.root, file)), file).not.toBeNull();
    }
  });

  it('fails detect for a flat note and accepts it after moving to lifecycle/class', async () => {
    const project = await initializedProject();
    const flat = '.agents/notes/2026-12-16-flat.md';
    await write(project.root, flat, note());
    const before = await detectProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
    });
    expect(before.exitCode).toBe(3);
    expect(before.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'note.class', file: flat }),
    ]));

    await rm(join(project.root, flat));
    await write(
      project.root,
      '.agents/notes/implemented/feature/2026-12-16-flat.md',
      note(),
    );
    const after = await detectProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
      strict: true,
    });
    expect(after.diagnostics.filter((item) => item.code.startsWith('note.'))).toEqual([]);
    expect(after.exitCode).toBe(0);
  });

  it('reports missing note guides and normalize repairs them', async () => {
    const project = await initializedProject();
    await rm(join(project.root, '.agents/notes/README.md'));
    await rm(join(project.root, '.agents/notes/implemented/bug-fix'), { recursive: true, force: true });
    const dry = await normalizeProject({
      cwd: project.root,
      runner: goodRunner,
      dryRun: true,
    });
    expect(dry.practices?.created).toContain('.agents/notes/README.md');
    expect(dry.practices?.directories).toContain('.agents/notes/implemented/bug-fix');
    const before = await detectProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
      strict: true,
    });
    expect(before.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'practice.notes-missing',
        file: '.agents/notes/README.md',
      }),
    ]));
    expect(before.exitCode).toBe(3);

    await normalizeProject({ cwd: project.root, runner: goodRunner });
    expect(await lstatOrNull(join(project.root, '.agents/notes/README.md'))).not.toBeNull();
    const after = await detectProject({
      cwd: project.root,
      home: dirname(project.root),
      runner: goodRunner,
      strict: true,
    });
    expect(after.exitCode).toBe(0);
  });
});
