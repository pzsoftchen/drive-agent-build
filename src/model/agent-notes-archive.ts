import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { z } from 'zod';
import { compareStrings } from '../core/compare.ts';
import type { Diagnostic } from '../core/diagnostics.ts';
import { lstatOrNull, readTextFile } from '../core/fs-atomic.ts';
import { sha256 } from '../core/hash.ts';
import { toPosix } from '../core/paths.ts';
import { NOTE_CLASSES, NOTE_LIFECYCLES } from './agent-notes.ts';
import { validateArchivedNote } from './agent-notes.ts';

export const ARCHIVE_MANIFEST_PATH = '.agents/notes/archived/manifest.json';
export const ARCHIVE_MANIFEST_VERSION = 1;

export const ArchiveManifestSchema = z.object({
  version: z.literal(ARCHIVE_MANIFEST_VERSION),
  files: z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/)),
}).strict();

export interface ArchiveManifest {
  version: typeof ARCHIVE_MANIFEST_VERSION;
  files: Record<string, string>;
}

export interface ArchiveManifestRead {
  exists: boolean;
  manifest?: ArchiveManifest;
  diagnostics: Diagnostic[];
}

export function emptyArchiveManifest(): ArchiveManifest {
  return { version: ARCHIVE_MANIFEST_VERSION, files: {} };
}

export function hashNoteFile(content: Buffer | Uint8Array | string): string {
  return sha256(typeof content === 'string' ? content : Buffer.from(content));
}

export function serializeArchiveManifest(manifest: ArchiveManifest): string {
  const keys = Object.keys(manifest.files).sort(compareStrings);
  const files: Record<string, string> = {};
  for (const key of keys) {
    files[key] = manifest.files[key] ?? '';
  }
  return `${JSON.stringify({ version: ARCHIVE_MANIFEST_VERSION, files }, null, 2)}\n`;
}

export function isArchivedNoteArtifact(relativePath: string): boolean {
  const base = relativePath.split('/').at(-1) ?? '';
  return base !== 'AGENTS.md'
    && base !== 'README.md'
    && base !== 'manifest.json'
    && !base.endsWith('.gitkeep');
}

export async function readArchiveManifest(root: string): Promise<ArchiveManifestRead> {
  const absolute = join(root, ARCHIVE_MANIFEST_PATH);
  let state;
  try {
    state = await lstatOrNull(absolute);
  } catch {
    return { exists: false, diagnostics: [] };
  }
  if (state === null) {
    return { exists: false, diagnostics: [] };
  }
  if (!state.isFile()) {
    return {
      exists: true,
      diagnostics: [{
        code: 'note.archive-manifest',
        severity: 'error',
        message: 'archived Agent Note manifest is not a regular file',
        file: ARCHIVE_MANIFEST_PATH,
      }],
    };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(await readTextFile(absolute));
  } catch (error) {
    return {
      exists: true,
      diagnostics: [{
        code: 'note.archive-manifest',
        severity: 'error',
        message: `archived Agent Note manifest is invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
        file: ARCHIVE_MANIFEST_PATH,
      }],
    };
  }
  const parsed = ArchiveManifestSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      exists: true,
      diagnostics: [{
        code: 'note.archive-manifest',
        severity: 'error',
        message: 'archived Agent Note manifest does not match version 1 schema',
        file: ARCHIVE_MANIFEST_PATH,
        hint: 'Use dab notes archive or repair the manifest explicitly.',
      }],
    };
  }
  for (const key of Object.keys(parsed.data.files)) {
    const parts = key.split('/');
    if (
      parts.length !== 3
      || parts[0] !== 'archived'
      || !(NOTE_CLASSES as readonly string[]).includes(parts[1] ?? '')
      || !(parts[2]?.endsWith('.md') || parts[2]?.endsWith('.i18n.yaml'))
    ) {
      return {
        exists: true,
        diagnostics: [{
          code: 'note.archive-manifest',
          severity: 'error',
          message: `archived Agent Note manifest contains an invalid path: ${key}`,
          file: ARCHIVE_MANIFEST_PATH,
          hint: 'Manifest keys must be archived/{class}/YYYY-MM-DD-topic.md or companion files.',
        }],
      };
    }
  }
  return { exists: true, manifest: parsed.data, diagnostics: [] };
}

async function walkArchivedFiles(
  directory: string,
  notesRoot: string,
  relativeDir = '',
): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw error;
  }
  const files: string[] = [];
  for (const entry of entries.sort((left, right) => compareStrings(left.name, right.name))) {
    const child = relativeDir.length === 0 ? entry.name : `${relativeDir}/${entry.name}`;
    if (entry.isDirectory()) {
      files.push(...await walkArchivedFiles(join(directory, entry.name), notesRoot, child));
    } else if (entry.isFile()) {
      files.push(toPosix(relative(notesRoot, join(directory, entry.name))));
    }
  }
  return files;
}

export async function listArchivedFiles(root: string): Promise<string[]> {
  const notesRoot = join(root, '.agents/notes');
  return walkArchivedFiles(join(notesRoot, 'archived'), notesRoot);
}

export async function verifyArchivedNotes(root: string): Promise<Diagnostic[]> {
  const notesRoot = join(root, '.agents/notes');
  const archivedRoot = join(notesRoot, 'archived');
  try {
    if ((await lstatOrNull(archivedRoot)) === null) {
      return [];
    }
  } catch {
    return [];
  }
  let allFiles: string[];
  try {
    allFiles = await walkArchivedFiles(archivedRoot, notesRoot);
  } catch {
    return [];
  }
  const artifacts = allFiles.filter(isArchivedNoteArtifact);
  const manifestRead = await readArchiveManifest(root);
  const diagnostics: Diagnostic[] = [...manifestRead.diagnostics];

  if (!manifestRead.exists) {
    if (diagnostics.length > 0) {
      return diagnostics;
    }
    if (artifacts.length > 0) {
      diagnostics.push({
        code: 'note.archive-manifest',
        severity: 'error',
        message: 'archived Agent Notes exist without archived/manifest.json',
        file: ARCHIVE_MANIFEST_PATH,
        hint: 'Restore the manifest or migrate through an explicit archive workflow; do not edit archived notes in place.',
      });
    } else {
      diagnostics.push({
        code: 'note.archive-manifest',
        severity: 'warning',
        message: 'archived Agent Note manifest is missing',
        file: ARCHIVE_MANIFEST_PATH,
        hint: 'Run dab normalize to create the initial empty archive manifest.',
      });
    }
    return diagnostics;
  }
  if (manifestRead.manifest === undefined) {
    return diagnostics;
  }
  const manifest = manifestRead.manifest;

  for (const file of allFiles) {
    if (!isArchivedNoteArtifact(file)) {
      continue;
    }
    const parts = file.split('/');
    if (parts.length !== 3 || parts[0] !== 'archived') {
      diagnostics.push({
        code: 'note.archive-format',
        severity: 'error',
        message: `archived file must live at archived/{class}/filename: ${file}`,
        file: `.agents/notes/${file}`,
      });
    } else if (!(NOTE_CLASSES as readonly string[]).includes(parts[1] ?? '')) {
      diagnostics.push({
        code: 'note.archive-class',
        severity: 'error',
        message: `Archived Agent Note class is not recognized: ${parts[1] ?? '(missing)'}`,
        file: `.agents/notes/${file}`,
        hint: `Allowed classes: ${NOTE_CLASSES.join(', ')}.`,
      });
    }
    if (manifest.files[file] === undefined) {
      diagnostics.push({
        code: 'note.archive-unlisted',
        severity: 'error',
        message: `archived file is not listed in archived/manifest.json: ${file}`,
        file: `.agents/notes/${file}`,
        hint: 'Move notes through dab notes archive; never add or remove archived files manually.',
      });
      continue;
    }
    const content = await readFile(join(notesRoot, file));
    const actual = hashNoteFile(content);
    if (actual !== manifest.files[file]) {
      diagnostics.push({
        code: 'note.archive-changed',
        severity: 'error',
        message: `archived file hash does not match manifest: ${file}`,
        file: `.agents/notes/${file}`,
        hint: 'Archived notes are frozen; restore the original content or use an explicit migration.',
      });
    }
    if (file.endsWith('.md') && !file.endsWith('.zh.md')) {
      const relativeToArchived = file.slice('archived/'.length);
      diagnostics.push(...validateArchivedNote({
        relativePath: `archived/${relativeToArchived}`,
        text: await readTextFile(join(notesRoot, file)),
      }));
    }
  }

  for (const [file] of Object.entries(manifest.files)) {
    const state = await lstatOrNull(join(notesRoot, file));
    if (state === null) {
      diagnostics.push({
        code: 'note.archive-missing',
        severity: 'error',
        message: `archived file listed in manifest is missing: ${file}`,
        file: `.agents/notes/${file}`,
      });
    }
  }
  return diagnostics;
}

export function archivedLifecycleHint(): string {
  return `Use archived/{class}/...; active lifecycles are ${NOTE_LIFECYCLES.join(', ')}.`;
}
