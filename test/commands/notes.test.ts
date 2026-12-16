import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { archiveNote, verifyNotes, runNotesArchive, runNotesVerify } from '../../src/commands/notes.ts';
import { lstatOrNull } from '../../src/core/fs-atomic.ts';
import { ARCHIVE_MANIFEST_PATH, hashNoteFile, serializeArchiveManifest } from '../../src/model/agent-notes-archive.ts';
import { makeTempDir } from '../helpers/tmp.ts';

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await makeTempDir('dab-notes-command-');
  dirs.push(dir);
  return dir;
}

async function write(root: string, relativePath: string, content: string): Promise<void> {
  await mkdir(dirname(join(root, relativePath)), { recursive: true });
  await writeFile(join(root, relativePath), content);
}

const NOTE = `# Agent Note: Example

Status: implemented

## Problem

Why.

## Decision

What.

## Alternatives considered

Others.

## Consequences

Result.
`;

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('notes archive command', () => {
  it('archives an implemented note, updates manifest and repairs active note links', async () => {
    const root = await tempDir();
    const source = 'implemented/feature/2026-12-16-example.md';
    const other = 'implemented/architecture/2026-12-16-other.md';
    await write(root, `.agents/notes/${source}`, NOTE);
    await write(root, `.agents/notes/${other}`, `${NOTE}\n[source](../feature/2026-12-16-example.md)\n`);
    const result = await archiveNote({ cwd: root, path: `.agents/notes/${source}`, date: '2026-12-17' });
    expect(result.ok).toBe(true);
    expect(result.target).toBe('.agents/notes/archived/feature/2026-12-16-example.md');
    expect(await lstatOrNull(join(root, `.agents/notes/${source}`))).toBeNull();
    const archived = await readFile(join(root, `.agents/notes/archived/feature/2026-12-16-example.md`), 'utf8');
    expect(archived).toContain('Status: implemented\nArchived: 2026-12-17');
    const updated = await readFile(join(root, `.agents/notes/${other}`), 'utf8');
    expect(updated).toContain('../../archived/feature/2026-12-16-example.md');
    const manifest = JSON.parse(await readFile(join(root, ARCHIVE_MANIFEST_PATH), 'utf8')) as { files: Record<string, string> };
    expect(manifest.files['archived/feature/2026-12-16-example.md']).toBe(hashNoteFile(archived));
  });

  it('dry-run plans without writing and rejects external inbound links', async () => {
    const root = await tempDir();
    const source = 'implemented/feature/2026-12-16-example.md';
    await write(root, `.agents/notes/${source}`, NOTE);
    const dry = await archiveNote({ cwd: root, path: `.agents/notes/${source}`, dryRun: true });
    expect(dry.ok).toBe(true);
    expect(dry.moved).toContain('.agents/notes/archived/feature/2026-12-16-example.md');
    expect(await lstatOrNull(join(root, `.agents/notes/${source}`))).not.toBeNull();
    expect(await lstatOrNull(join(root, ARCHIVE_MANIFEST_PATH))).toBeNull();

    await write(root, 'README.md', '[note](.agents/notes/implemented/feature/2026-12-16-example.md)\n');
    const refused = await archiveNote({ cwd: root, path: `.agents/notes/${source}` });
    expect(refused.ok).toBe(false);
    expect(refused.diagnostics.map((item) => item.code)).toContain('note.archive-inbound');
    expect(await lstatOrNull(join(root, `.agents/notes/${source}`))).not.toBeNull();
    expect(await lstatOrNull(join(root, ARCHIVE_MANIFEST_PATH))).toBeNull();
  });

  it('validates source, date, target existence and archive manifest before writing', async () => {
    const root = await tempDir();
    const source = 'implemented/feature/2026-12-16-example.md';
    await write(root, `.agents/notes/${source}`, NOTE);
    expect((await archiveNote({ cwd: root, path: 'implemented/architecture/2026-12-16-x.md' })).ok).toBe(false);
    expect((await archiveNote({ cwd: root, path: `.agents/notes/${source}`, date: '2026-12-15' })).diagnostics.map((i) => i.code)).toContain('note.archive-date');

    await write(root, `.agents/notes/archived/feature/2026-12-16-example.md`, NOTE.replace('Status: implemented', 'Status: implemented\nArchived: 2026-12-16'));
    const exists = await archiveNote({ cwd: root, path: `.agents/notes/${source}` });
    expect(exists.ok).toBe(false);
    expect(exists.diagnostics.map((item) => item.code)).toContain('note.archive-exists');
  });

  it('moves companion files and refuses when archived notes lack a manifest', async () => {
    const root = await tempDir();
    const source = 'implemented/feature/2026-12-16-example.md';
    await write(root, `.agents/notes/${source}`, NOTE);
    await write(root, '.agents/notes/implemented/feature/2026-12-16-example.zh.md', NOTE.replace('# Agent Note: Example', '# Agent Note: 示例').replace('## Problem', '## 问题').replace('## Decision', '## 决策').replace('## Alternatives considered', '## 曾考虑的替代方案').replace('## Consequences', '## 后果'));
    const result = await archiveNote({ cwd: root, path: `.agents/notes/${source}`, date: '2026-12-17' });
    expect(result.ok).toBe(true);
    expect(await lstatOrNull(join(root, '.agents/notes/archived/feature/2026-12-16-example.zh.md'))).not.toBeNull();

    const root2 = await tempDir();
    await write(root2, '.agents/notes/implemented/feature/2026-12-16-example.md', NOTE);
    await write(root2, '.agents/notes/archived/architecture/2026-12-16-old.md', NOTE.replace('Status: implemented', 'Status: implemented\nArchived: 2026-12-16'));
    const refused = await archiveNote({ cwd: root2, path: '.agents/notes/implemented/feature/2026-12-16-example.md' });
    expect(refused.ok).toBe(false);
    expect(refused.diagnostics.map((item) => item.code)).toContain('note.archive-manifest');
  });
});

describe('dab notes verify', () => {
  it('returns shared active and archive diagnostics', async () => {
    const root = await tempDir();
    await write(root, '.agents/notes/implemented/feature/2026-12-16-example.md', NOTE);
    const result = await verifyNotes({ cwd: root });
    expect(result.action).toBe('verify');
    expect(result.ok).toBe(true);

    await write(root, '.agents/notes/2026-12-16-flat.md', NOTE);
    const bad = await verifyNotes({ cwd: root });
    expect(bad.ok).toBe(false);
    expect(bad.diagnostics.map((item) => item.code)).toContain('note.class');
  });

  it('runs JSON CLI output for verify and archive', async () => {
    const root = await tempDir();
    const source = 'implemented/feature/2026-12-16-example.md';
    await write(root, `.agents/notes/${source}`, NOTE);
    const out: string[] = [];
    const err: string[] = [];
    const code = await runNotesVerify({ cwd: root, json: true }, { stdout: (v) => out.push(v), stderr: (v) => err.push(v) });
    expect(code).toBe(0);
    expect(JSON.parse(out.join('')).action).toBe('verify');

    const archiveOut: string[] = [];
    const archiveCode = await runNotesArchive({ cwd: root, path: `.agents/notes/${source}`, json: true }, { stdout: (v) => archiveOut.push(v), stderr: (v) => err.push(v) });
    expect(archiveCode).toBe(0);
    expect(JSON.parse(archiveOut.join('')).action).toBe('archive');
  });
});
