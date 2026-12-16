import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  ARCHIVE_MANIFEST_PATH,
  hashNoteFile,
  serializeArchiveManifest,
  verifyArchivedNotes,
} from '../../src/model/agent-notes-archive.ts';
import { makeTempDir } from '../helpers/tmp.ts';

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await makeTempDir('dab-agent-notes-archive-');
  dirs.push(dir);
  return dir;
}

async function write(root: string, relativePath: string, content: string): Promise<void> {
  await mkdir(dirname(join(root, relativePath)), { recursive: true });
  await writeFile(join(root, relativePath), content);
}

function archivedNote(options: { archived?: string; sections?: string[] } = {}): string {
  const archived = options.archived ?? '2026-12-16';
  const sections = options.sections ?? ['Problem', 'Decision', 'Alternatives considered', 'Consequences'];
  return `# Agent Note: Old decision

Status: implemented
Archived: ${archived}

${sections.map((section) => `## ${section}\n\nContent.\n`).join('\n')}`;
}

async function writeValidArchive(root: string, content = archivedNote()): Promise<{ path: string; manifest: string }> {
  const path = 'archived/architecture/2026-12-16-old.md';
  await write(root, ARCHIVE_MANIFEST_PATH, serializeArchiveManifest({
    version: 1,
    files: { [path]: hashNoteFile(content) },
  }));
  await write(root, `.agents/notes/${path}`, content);
  return { path, manifest: serializeArchiveManifest({ version: 1, files: { [path]: hashNoteFile(content) } }) };
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('verifyArchivedNotes', () => {
  it('accepts a frozen note matching manifest hashes', async () => {
    const root = await tempDir();
    await writeValidArchive(root);
    expect(await verifyArchivedNotes(root)).toEqual([]);
  });

  it('fails loud for changed, missing, unlisted and invalid-class archive files', async () => {
    const root = await tempDir();
    const { path } = await writeValidArchive(root);
    await write(root, `.agents/notes/${path}`, archivedNote({ sections: ['Problem', 'Decision', 'Consequences'] }));
    await write(root, '.agents/notes/archived/architecture/2026-12-17-extra.md', archivedNote());
    await write(root, '.agents/notes/archived/not-a-class/2026-12-17-extra.md', archivedNote());
    const codes = (await verifyArchivedNotes(root)).map((item) => item.code);
    expect(codes).toEqual(expect.arrayContaining([
      'note.archive-changed',
      'note.archive-unlisted',
      'note.archive-class',
    ]));
  });

  it('fails loud when a manifest entry is missing and when manifest is missing with archived notes', async () => {
    const root = await tempDir();
    await writeValidArchive(root);
    await rm(join(root, '.agents/notes/archived/architecture/2026-12-16-old.md'));
    expect((await verifyArchivedNotes(root)).map((item) => item.code)).toContain('note.archive-missing');

    const root2 = await tempDir();
    await write(root2, '.agents/notes/archived/architecture/2026-12-16-old.md', archivedNote());
    expect((await verifyArchivedNotes(root2)).map((item) => item.code)).toContain('note.archive-manifest');
  });

  it('reports path conflicts instead of skipping archive verification', async () => {
    const root = await tempDir();
    await write(root, '.agents/notes/archived', 'not a directory\n');
    expect(await verifyArchivedNotes(root)).toEqual([
      expect.objectContaining({ code: 'note.archive-path', severity: 'error' }),
    ]);

    const root2 = await tempDir();
    await write(root2, '.agents/notes', 'not a directory\n');
    expect(await verifyArchivedNotes(root2)).toEqual([
      expect.objectContaining({ code: 'note.archive-path', severity: 'error' }),
    ]);
  });

  it('rejects escaping symlinks and non-regular archived entries', async () => {
    const root = await tempDir();
    const outside = await tempDir();
    const rel = 'archived/architecture/2026-12-16-old.md';
    await write(root, '.agents/notes/archived/manifest.json', serializeArchiveManifest({
      version: 1,
      files: { [rel]: '0'.repeat(64) },
    }));
    await mkdir(join(root, '.agents/notes/archived/architecture'), { recursive: true });
    await writeFile(join(outside, 'outside.md'), archivedNote());
    await symlink(join(outside, 'outside.md'), join(root, `.agents/notes/${rel}`));
    expect((await verifyArchivedNotes(root)).map((item) => item.code)).toContain('note.archive-path');

    const root2 = await tempDir();
    const outside2 = await tempDir();
    await mkdir(join(root2, '.agents/notes'), { recursive: true });
    await symlink(outside2, join(root2, '.agents/notes/archived'), 'dir');
    expect((await verifyArchivedNotes(root2)).map((item) => item.code)).toContain('note.archive-path');
  });

  it('requires every archived file except AGENTS.md and manifest.json to be listed', async () => {
    const root = await tempDir();
    await write(root, ARCHIVE_MANIFEST_PATH, serializeArchiveManifest({ version: 1, files: {} }));
    await write(root, '.agents/notes/archived/architecture/README.md', 'ignored?\n');
    expect((await verifyArchivedNotes(root)).map((item) => item.code)).toContain('note.archive-unlisted');
  });

  it('reports a warning for an empty archive without manifest and validates archive metadata', async () => {
    const root = await tempDir();
    await write(root, '.agents/notes/archived/AGENTS.md', '# Archived\n');
    expect(await verifyArchivedNotes(root)).toEqual([
      expect.objectContaining({ code: 'note.archive-manifest', severity: 'warning' }),
    ]);

    const root2 = await tempDir();
    const content = archivedNote({ archived: 'not-a-date' });
    const path = 'archived/architecture/2026-12-16-old.md';
    await write(root2, ARCHIVE_MANIFEST_PATH, serializeArchiveManifest({
      version: 1,
      files: { [path]: hashNoteFile(content) },
    }));
    await write(root2, `.agents/notes/${path}`, content);
    expect((await verifyArchivedNotes(root2)).map((item) => item.code)).toContain('note.archive-format');
  });
});
