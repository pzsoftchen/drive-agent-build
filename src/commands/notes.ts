import { readdir, rm } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { dedupeDiagnostics, hasErrors, sortDiagnostics, type Diagnostic } from '../core/diagnostics.ts';
import { ExitCode } from '../core/exit-codes.ts';
import { lstatOrNull, readTextFile, writeFileAtomic } from '../core/fs-atomic.ts';
import { contractJson } from '../core/json.ts';
import { toPosix } from '../core/paths.ts';
import { verifyPairingFile } from '../docs/pairing.ts';
import { verifyProjectNotes } from '../detect/notes.ts';
import {
  NOTE_CLASSES,
  NOTE_FILENAME,
  parseNoteLinks,
  validateActiveNote,
  validateArchivedNote,
} from '../model/agent-notes.ts';
import {
  ARCHIVE_MANIFEST_PATH,
  emptyArchiveManifest,
  hashNoteFile,
  readArchiveManifest,
  serializeArchiveManifest,
  verifyArchivedNotes,
} from '../model/agent-notes-archive.ts';

export interface NotesVerifyOptions {
  cwd: string;
  json?: boolean;
}

export interface NotesVerifyResult {
  action: 'verify';
  ok: boolean;
  exitCode: ExitCode;
  diagnostics: Diagnostic[];
}

export interface NotesArchiveOptions {
  cwd: string;
  path: string;
  date?: string;
  dryRun?: boolean;
  json?: boolean;
}

export interface NotesArchiveResult {
  action: 'archive';
  ok: boolean;
  exitCode: ExitCode;
  source: string;
  target: string;
  archivedDate: string;
  moved: string[];
  linksUpdated: string[];
  manifestUpdated: boolean;
  diagnostics: Diagnostic[];
}

export interface NotesIO {
  stdout: (value: string) => void;
  stderr: (value: string) => void;
}

const SKIP_DIRECTORIES = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.dab',
  '.claude',
  '.superpowers',
]);

function normalizeInputPath(input: string): string {
  return toPosix(input).replace(/^\.\//, '');
}

function sourceRelative(path: string): string {
  const normalized = normalizeInputPath(path);
  return normalized.startsWith('.agents/notes/')
    ? normalized.slice('.agents/notes/'.length)
    : normalized;
}

function validateDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function noteDate(relativePath: string): string | undefined {
  return /^(\d{4}-\d{2}-\d{2})-/.exec(relativePath.split('/').at(-1) ?? '')?.[1];
}

function archivedContent(text: string, date: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines[2]?.trim() !== 'Status: implemented') {
    return text;
  }
  lines.splice(3, 0, `Archived: ${date}`);
  return lines.join('\n');
}

function replaceLinkTargetInLine(line: string, oldTarget: string, newTarget: string): string {
  return line
    .replaceAll(`](${oldTarget})`, `](${newTarget})`)
    .replaceAll(`](<${oldTarget}>)`, `](<${newTarget}>)`);
}

function rewriteLinksInText(
  text: string,
  fromRelative: string,
  notesRoot: string,
  sourceAbsolute: string,
  targetAbsolute: string,
): { text: string; changed: boolean; unsafe: boolean } {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const baseDir = dirname(join(notesRoot, fromRelative));
  let changed = false;
  let unsafe = false;
  for (const link of parseNoteLinks(text)) {
    if (link.anchorOnly) {
      continue;
    }
    const [base = '', ...anchorParts] = link.target.split('#');
    if (base.length === 0) {
      continue;
    }
    const absolute = resolve(baseDir, base);
    if (resolve(absolute) !== resolve(sourceAbsolute)) {
      continue;
    }
    const anchor = anchorParts.length === 0 ? '' : `#${anchorParts.join('#')}`;
    const newTarget = `${toPosix(relative(baseDir, targetAbsolute))}${anchor}`;
    const lineIndex = link.line - 1;
    const before = lines[lineIndex] ?? '';
    const after = replaceLinkTargetInLine(before, link.target, newTarget);
    if (after === before) {
      unsafe = true;
    } else {
      lines[lineIndex] = after;
      changed = true;
    }
  }
  return { text: lines.join('\n'), changed, unsafe };
}

async function walkMarkdown(
  directory: string,
  root: string,
  relativeDir = '',
  skipNotes = false,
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
  for (const entry of entries) {
    const child = relativeDir.length === 0 ? entry.name : `${relativeDir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (SKIP_DIRECTORIES.has(entry.name)) {
        continue;
      }
      if (skipNotes && (child === '.agents/notes' || child.startsWith('.agents/notes/'))) {
        continue;
      }
      files.push(...await walkMarkdown(join(directory, entry.name), root, child, skipNotes));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push(toPosix(relative(root, join(directory, entry.name))));
    }
  }
  return files;
}

async function externalInboundDiagnostics(
  root: string,
  sourceAbsolute: string,
): Promise<Diagnostic[]> {
  const diagnostics: Diagnostic[] = [];
  for (const file of await walkMarkdown(root, root, '', true)) {
    if (file.startsWith('.agents/notes/')) {
      continue;
    }
    let text: string;
    try {
      text = await readTextFile(join(root, file));
    } catch {
      continue;
    }
    for (const link of parseNoteLinks(text)) {
      if (link.anchorOnly) {
        continue;
      }
      const [base = ''] = link.target.split('#');
      if (base.length === 0 || base.startsWith('/') || base.startsWith('~')) {
        continue;
      }
      const absolute = resolve(dirname(join(root, file)), base);
      if (resolve(absolute) === resolve(sourceAbsolute)) {
        diagnostics.push({
          code: 'note.archive-inbound',
          severity: 'error',
          message: `archive target is linked from outside .agents/notes: ${file}`,
          file,
          line: link.line,
          hint: 'Update the inbound link before running dab notes archive; archived files cannot be moved without repairing it.',
        });
      }
    }
  }
  return diagnostics;
}

async function activeInboundChanges(
  root: string,
  notesRoot: string,
  sourceRelativePath: string,
  targetRelativePath: string,
): Promise<{ changes: Record<string, string>; unsafe: Diagnostic[] }> {
  const sourceAbsolute = join(notesRoot, sourceRelativePath);
  const targetAbsolute = join(notesRoot, targetRelativePath);
  const changes: Record<string, string> = {};
  const unsafe: Diagnostic[] = [];
  const files = await walkMarkdown(notesRoot, notesRoot);
  for (const file of files) {
    if (file === sourceRelativePath || file.startsWith('archived/')) {
      continue;
    }
    if (file === 'README.md' || file === 'AGENTS.md' || file === 'INDEX.md') {
      continue;
    }
    if (file.endsWith('/AGENTS.md') || file.endsWith('/README.md')) {
      continue;
    }
    let text: string;
    try {
      text = await readTextFile(join(notesRoot, file));
    } catch {
      continue;
    }
    const result = rewriteLinksInText(text, file, notesRoot, sourceAbsolute, targetAbsolute);
    if (result.unsafe) {
      unsafe.push({
        code: 'note.archive-inbound',
        severity: 'error',
        message: `cannot safely rewrite inbound link in active note: ${file}`,
        file: `.agents/notes/${file}`,
        hint: 'Fix the link manually before archiving.',
      });
      continue;
    }
    if (result.changed) {
      changes[file] = result.text;
    }
  }
  void root;
  return { changes, unsafe };
}

function failure(
  action: 'verify' | 'archive',
  diagnostics: Diagnostic[],
  base: Partial<NotesArchiveResult> = {},
): NotesArchiveResult | NotesVerifyResult {
  const unique = sortDiagnostics(dedupeDiagnostics(diagnostics));
  const exitCode = ExitCode.Validation;
  if (action === 'verify') {
    return { action: 'verify', ok: false, exitCode, diagnostics: unique };
  }
  return {
    action: 'archive',
    ok: false,
    exitCode,
    source: base.source ?? '',
    target: base.target ?? '',
    archivedDate: base.archivedDate ?? '',
    moved: base.moved ?? [],
    linksUpdated: base.linksUpdated ?? [],
    manifestUpdated: false,
    diagnostics: unique,
  };
}

export async function verifyNotes(options: NotesVerifyOptions): Promise<NotesVerifyResult> {
  const root = resolve(options.cwd);
  const diagnostics = sortDiagnostics(dedupeDiagnostics(await verifyProjectNotes(root)));
  return {
    action: 'verify',
    ok: !hasErrors(diagnostics),
    exitCode: hasErrors(diagnostics) ? ExitCode.Validation : ExitCode.Ok,
    diagnostics,
  };
}

export async function archiveNote(options: NotesArchiveOptions): Promise<NotesArchiveResult> {
  const root = resolve(options.cwd);
  const notesRoot = join(root, '.agents/notes');
  const sourceRel = sourceRelative(options.path);
  const sourceFull = `.agents/notes/${sourceRel}`;
  const parts = sourceRel.split('/');
  const emptyBase: Partial<NotesArchiveResult> = {
    source: sourceFull,
    target: '',
    archivedDate: options.date ?? '',
  };
  if (
    parts.length !== 3
    || parts[0] !== 'implemented'
    || !(NOTE_CLASSES as readonly string[]).includes(parts[1] ?? '')
    || !NOTE_FILENAME.test(parts[2] ?? '')
  ) {
    return failure('archive', [{
      code: 'note.archive-source',
      severity: 'error',
      message: 'archive source must be .agents/notes/implemented/{class}/YYYY-MM-DD-topic.md',
      file: sourceFull,
    }], emptyBase) as NotesArchiveResult;
  }
  const [, className = '', filename = ''] = parts;
  const targetRel = `archived/${className}/${filename}`;
  const targetFull = `.agents/notes/${targetRel}`;
  const archiveDate = options.date ?? new Date().toISOString().slice(0, 10);
  const base = { source: sourceFull, target: targetFull, archivedDate: archiveDate };
  if (!validateDate(archiveDate)) {
    return failure('archive', [{
      code: 'note.archive-date',
      severity: 'error',
      message: `invalid archive date: ${archiveDate}`,
      file: sourceFull,
      hint: 'Use YYYY-MM-DD, for example --date 2026-12-16.',
    }], base) as NotesArchiveResult;
  }
  const sourceDate = noteDate(sourceRel);
  if (sourceDate !== undefined && archiveDate < sourceDate) {
    return failure('archive', [{
      code: 'note.archive-date',
      severity: 'error',
      message: `archive date ${archiveDate} is earlier than note date ${sourceDate}`,
      file: sourceFull,
    }], base) as NotesArchiveResult;
  }
  const sourceState = await lstatOrNull(join(notesRoot, sourceRel));
  if (sourceState === null || !sourceState.isFile()) {
    return failure('archive', [{
      code: 'note.archive-source',
      severity: 'error',
      message: 'archive source does not exist or is not a regular file',
      file: sourceFull,
    }], base) as NotesArchiveResult;
  }
  const sourceText = await readTextFile(join(notesRoot, sourceRel));
  const activeDiagnostics = validateActiveNote({ relativePath: sourceRel, text: sourceText });
  if (activeDiagnostics.some((item) => item.severity === 'error')) {
    return failure('archive', activeDiagnostics, base) as NotesArchiveResult;
  }
  if ((await lstatOrNull(join(notesRoot, targetRel))) !== null) {
    return failure('archive', [{
      code: 'note.archive-exists',
      severity: 'error',
      message: 'archive target already exists',
      file: targetFull,
      hint: 'Choose a new note filename or repair the existing archive explicitly.',
    }], base) as NotesArchiveResult;
  }
  const manifestRead = await readArchiveManifest(root);
  if (manifestRead.diagnostics.some((item) => item.severity === 'error')) {
    return failure('archive', manifestRead.diagnostics, base) as NotesArchiveResult;
  }
  const archiveDiagnostics = (await verifyArchivedNotes(root)).filter(
    (item) => item.severity === 'error',
  );
  if (archiveDiagnostics.length > 0) {
    return failure('archive', archiveDiagnostics, base) as NotesArchiveResult;
  }
  const manifest = manifestRead.manifest ?? emptyArchiveManifest();

  const sourceFiles: Array<{ source: string; target: string; content: string }> = [
    { source: sourceRel, target: targetRel, content: archivedContent(sourceText, archiveDate) },
  ];
  const sourceStem = sourceRel.slice(0, -'.md'.length);
  const targetStem = targetRel.slice(0, -'.md'.length);
  const zhSource = `${sourceStem}.zh.md`;
  const zhTarget = `${targetStem}.zh.md`;
  if ((await lstatOrNull(join(notesRoot, zhSource))) !== null) {
    const zhText = await readTextFile(join(notesRoot, zhSource));
    sourceFiles.push({
      source: zhSource,
      target: zhTarget,
      content: archivedContent(zhText, archiveDate),
    });
  }
  const i18nSource = `${sourceStem}.i18n.yaml`;
  const i18nTarget = `${targetStem}.i18n.yaml`;
  if ((await lstatOrNull(join(notesRoot, i18nSource))) !== null) {
    sourceFiles.push({
      source: i18nSource,
      target: i18nTarget,
      content: await readTextFile(join(notesRoot, i18nSource)),
    });
  }
  for (const file of sourceFiles) {
    if (file.source.endsWith('.md') && !file.source.endsWith('.zh.md') && file.source === sourceRel) {
      const archivedDiagnostics = validateArchivedNote({
        relativePath: file.target,
        text: file.content,
      });
      if (archivedDiagnostics.length > 0) {
        return failure('archive', archivedDiagnostics, base) as NotesArchiveResult;
      }
    }
  }

  const inbound = await activeInboundChanges(root, notesRoot, sourceRel, targetRel);
  const external = await externalInboundDiagnostics(root, join(notesRoot, sourceRel));
  if (inbound.unsafe.length > 0 || external.length > 0) {
    return failure('archive', [...inbound.unsafe, ...external], base) as NotesArchiveResult;
  }
  const activeOriginals: Record<string, string> = {};
  for (const file of Object.keys(inbound.changes)) {
    activeOriginals[file] = await readTextFile(join(notesRoot, file));
  }
  const manifestPath = join(root, ARCHIVE_MANIFEST_PATH);
  const manifestExisted = (await lstatOrNull(manifestPath)) !== null;
  const originalManifest = manifestExisted ? await readTextFile(manifestPath) : undefined;
  const newManifest = {
    version: 1 as const,
    files: { ...manifest.files },
  };
  for (const file of sourceFiles) {
    newManifest.files[file.target] = hashNoteFile(file.content);
  }
  const manifestText = serializeArchiveManifest(newManifest);
  const manifestUpdated = manifestText !== originalManifest;
  const moved = sourceFiles.map((file) => `.agents/notes/${file.target}`);
  const linksUpdated = Object.keys(inbound.changes).map((file) => `.agents/notes/${file}`);
  if (options.dryRun === true) {
    return {
      action: 'archive',
      ok: true,
      exitCode: ExitCode.Ok,
      ...base,
      moved,
      linksUpdated,
      manifestUpdated,
      diagnostics: [],
    };
  }

  const written: string[] = [];
  try {
    for (const file of sourceFiles) {
      await writeFileAtomic(join(notesRoot, file.target), file.content);
      written.push(join(notesRoot, file.target));
    }
    for (const [file, content] of Object.entries(inbound.changes)) {
      await writeFileAtomic(join(notesRoot, file), content);
    }
    if (manifestUpdated) {
      await writeFileAtomic(manifestPath, manifestText);
    }
    for (const file of sourceFiles) {
      await rm(join(notesRoot, file.source), { force: true });
    }
  } catch (error) {
    for (const file of Object.keys(inbound.changes)) {
      const original = activeOriginals[file];
      if (original !== undefined) {
        await writeFileAtomic(join(notesRoot, file), original).catch(() => undefined);
      }
    }
    for (const file of written) {
      await rm(file, { force: true }).catch(() => undefined);
    }
    if (manifestExisted && originalManifest !== undefined) {
      await writeFileAtomic(manifestPath, originalManifest).catch(() => undefined);
    } else if (!manifestExisted) {
      await rm(manifestPath, { force: true }).catch(() => undefined);
    }
    return failure('archive', [{
      code: 'note.archive-write',
      severity: 'error',
      message: `archive failed and was rolled back: ${error instanceof Error ? error.message : String(error)}`,
      file: sourceFull,
    }], base) as NotesArchiveResult;
  }

  const diagnostics: Diagnostic[] = [];
  for (const file of Object.keys(inbound.changes)) {
    const sourceFile = file.endsWith('.zh.md') ? file.slice(0, -'.zh.md'.length) + '.md' : file;
    const siblingRecord = join(notesRoot, `${sourceFile.slice(0, -'.md'.length)}.i18n.yaml`);
    if ((await lstatOrNull(siblingRecord)) !== null) {
      const pairing = await verifyPairingFile(root, `.agents/notes/${sourceFile}`, { write: true });
      diagnostics.push(...pairing);
    }
  }
  return {
    action: 'archive',
    ok: !hasErrors(diagnostics),
    exitCode: hasErrors(diagnostics) ? ExitCode.Validation : ExitCode.Ok,
    ...base,
    moved,
    linksUpdated,
    manifestUpdated,
    diagnostics: sortDiagnostics(dedupeDiagnostics(diagnostics)),
  };
}

export async function runNotesVerify(options: NotesVerifyOptions, io: NotesIO): Promise<number> {
  const result = await verifyNotes(options);
  if (options.json === true) {
    io.stdout(contractJson(result));
  } else if (result.ok) {
    io.stdout(`notes verify: ${result.diagnostics.length} diagnostics\n`);
  } else {
    io.stdout(`notes verify: ${result.diagnostics.filter((item) => item.severity === 'error').length} errors\n`);
  }
  return result.exitCode;
}

export async function runNotesArchive(options: NotesArchiveOptions, io: NotesIO): Promise<number> {
  try {
    const result = await archiveNote(options);
    if (options.json === true) {
      io.stdout(contractJson(result));
    } else if (result.ok) {
      io.stdout(`${options.dryRun === true ? 'would archive' : 'archived'} ${result.source} -> ${result.target}\n`);
      if (result.linksUpdated.length > 0) {
        io.stdout(`updated links in: ${result.linksUpdated.join(', ')}\n`);
      }
    } else {
      io.stderr(`dab notes archive: failed\n`);
    }
    return result.exitCode;
  } catch (error) {
    io.stderr(`dab notes archive: ${error instanceof Error ? error.message : String(error)}\n`);
    return ExitCode.Internal;
  }
}
