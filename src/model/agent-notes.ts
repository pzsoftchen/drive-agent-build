import { readdir } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { compareStrings } from '../core/compare.ts';
import type { Diagnostic } from '../core/diagnostics.ts';
import { lstatOrNull, readTextFile } from '../core/fs-atomic.ts';
import { authoredDirectoryState } from '../core/practice-paths.ts';
import { isPathInside, toPosix } from '../core/paths.ts';
import { scanMarkdown } from '../docs/markdown.ts';

export const NOTE_LIFECYCLES = ['proposed', 'implemented', 'rejected'] as const;
export type NoteLifecycle = (typeof NOTE_LIFECYCLES)[number];

export const NOTE_CLASSES = [
  'feature',
  'bug-fix',
  'simplification',
  'architecture',
  'process',
  'testing',
] as const;
export type NoteClass = (typeof NOTE_CLASSES)[number];

export const NOTE_FILENAME = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;

export const NOTE_HEADING_ALIASES: Record<NoteLifecycle, readonly (readonly string[])[]> = {
  proposed: [
    ['Problem', '问题'],
    ['Proposal', '提案'],
    ['Alternatives considered', '曾考虑的替代方案', '备选方案'],
    ['Acceptance criteria', '验收标准'],
    ['Risks', '风险'],
  ],
  implemented: [
    ['Problem', '问题'],
    ['Decision', '决策'],
    ['Alternatives considered', '曾考虑的替代方案', '备选方案'],
    ['Consequences', '后果'],
  ],
  rejected: [
    ['Problem', '问题'],
    ['Proposal', '提案'],
    ['Alternatives considered', '曾考虑的替代方案', '备选方案'],
  ],
};

export const NOTE_HEADINGS: Record<NoteLifecycle, readonly string[]> = {
  proposed: ['Problem', 'Proposal', 'Alternatives considered', 'Acceptance criteria', 'Risks'],
  implemented: ['Problem', 'Decision', 'Alternatives considered', 'Consequences'],
  rejected: ['Problem', 'Proposal', 'Alternatives considered'],
};

export const NOTE_FORBIDDEN_IMPLEMENTED_HEADINGS = [
  'Proposal',
  'Plan',
  'Migration plan',
  'Acceptance criteria',
  '提案',
  '计划',
  '迁移计划',
  '验收标准',
] as const;

export interface NoteLink {
  text: string;
  target: string;
  line: number;
  image: boolean;
  anchorOnly: boolean;
}

export interface NoteMetadataLink {
  title: string;
  target: string;
  line: number;
}

export interface NoteHeader {
  title: string;
  status: string;
  statusText: string;
  archivedDate?: string;
  supersedes?: NoteMetadataLink;
  supersededBy?: NoteMetadataLink;
}

export interface ParsedNoteHeader {
  header?: NoteHeader;
  diagnostics: Diagnostic[];
}

const ARCHIVED_LINE = /^Archived:\s*(\d{4}-\d{2}-\d{2})$/;
const METADATA_LINE = /^(Supersedes|Superseded by):\s*\[([^\]]+)\]\(([^)]+)\)$/;

function noteFile(relativePath: string): string {
  return `.agents/notes/${relativePath}`;
}

function metadataDiagnostic(file: string, message: string): Diagnostic {
  return {
    code: 'note.header',
    severity: 'error',
    message,
    file,
    hint: 'Use the Agent Note header and metadata format from .agents/notes/README.md and dab-decision-notes.',
  };
}

/**
 * Parse the shared Agent Note header. Metadata lines, when present, sit
 * immediately after Status and before the blank line that ends the header
 * block. Existing 0.2.2 notes have no metadata lines and remain valid.
 */
export function parseNoteHeader(text: string, file: string): ParsedNoteHeader {
  const diagnostics: Diagnostic[] = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const title = lines[0] ?? '';
  const blank = (lines[1] ?? '').trim();
  const statusLine = lines[2] ?? '';

  if (!title.startsWith('# Agent Note: ') || title.slice('# Agent Note: '.length).trim().length === 0) {
    diagnostics.push({
      code: 'note.header',
      severity: 'error',
      message: 'Agent Note must start with "# Agent Note: <title>"',
      file,
      hint: 'Use the Agent Note header from .agents/notes/README.md and dab-decision-notes.',
    });
    return { diagnostics };
  }
  if (blank.length !== 0 || !statusLine.startsWith('Status: ')) {
    diagnostics.push({
      code: 'note.header',
      severity: 'error',
      message: 'Agent Note header must be title, blank line, Status line',
      file,
      hint: 'Use the Agent Note header from .agents/notes/README.md and dab-decision-notes.',
    });
    return { diagnostics };
  }

  const statusText = statusLine.slice('Status: '.length).trim();
  const status = statusText.split(/\s+/)[0] ?? '';
  let archivedDate: string | undefined;
  let supersedes: NoteMetadataLink | undefined;
  let supersededBy: NoteMetadataLink | undefined;

  let index = 3;
  let metadataStarted = false;
  let terminated = false;
  for (; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (line.trim().length === 0) {
      index += 1;
      terminated = true;
      break;
    }
    metadataStarted = true;
    const archived = ARCHIVED_LINE.exec(line);
    if (archived !== null) {
      if (archivedDate !== undefined) {
        diagnostics.push(metadataDiagnostic(file, 'Agent Note has duplicate Archived metadata'));
      } else {
        archivedDate = archived[1];
      }
      continue;
    }
    const metadata = METADATA_LINE.exec(line);
    if (metadata !== null) {
      const key = metadata[1];
      const entry = { title: metadata[2] ?? '', target: metadata[3] ?? '', line: index + 1 };
      if (key === 'Supersedes') {
        if (supersedes !== undefined) {
          diagnostics.push(metadataDiagnostic(file, 'Agent Note has duplicate Supersedes metadata'));
        } else {
          supersedes = entry;
        }
      } else if (supersededBy !== undefined) {
        diagnostics.push(metadataDiagnostic(file, 'Agent Note has duplicate Superseded by metadata'));
      } else {
        supersededBy = entry;
      }
      continue;
    }
    diagnostics.push(metadataDiagnostic(file, `Invalid Agent Note metadata line: ${line.trim()}`));
  }

  if (metadataStarted && !terminated) {
    diagnostics.push(metadataDiagnostic(file, 'Agent Note metadata must be followed by a blank line'));
  }

  return {
    header: {
      title: title.slice('# Agent Note: '.length).trim(),
      status,
      statusText,
      ...(archivedDate === undefined ? {} : { archivedDate }),
      ...(supersedes === undefined ? {} : { supersedes }),
      ...(supersededBy === undefined ? {} : { supersededBy }),
    },
    diagnostics,
  };
}

function hasAnyHeading(headings: ReadonlySet<string>, aliases: readonly string[]): boolean {
  return aliases.some((alias) => headings.has(alias));
}

function validateSections(
  text: string,
  lifecycle: NoteLifecycle,
  file: string,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const headings = new Set(
    scanMarkdown(text).headings
      .filter((heading) => heading.level === 2)
      .map((heading) => heading.text),
  );
  for (const aliases of NOTE_HEADING_ALIASES[lifecycle]) {
    if (!hasAnyHeading(headings, aliases)) {
      diagnostics.push({
        code: 'note.section',
        severity: 'error',
        message: `Agent Note is missing required section: ${aliases[0] ?? '(unknown)'}`,
        file,
        hint: 'Use the headings shown in .agents/notes/README.md and dab-decision-notes; Chinese and English headings are accepted.',
      });
    }
  }
  if (lifecycle === 'implemented') {
    for (const forbidden of NOTE_FORBIDDEN_IMPLEMENTED_HEADINGS) {
      if (headings.has(forbidden)) {
        diagnostics.push({
          code: 'note.section',
          severity: 'error',
          message: `Implemented Agent Note must not use proposal-era section: ${forbidden}`,
          file,
          hint: 'Use dab-decision-notes for implemented sections.',
        });
      }
    }
  }
  return diagnostics;
}

function validateStatus(
  header: NoteHeader,
  lifecycle: NoteLifecycle,
  file: string,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const status = header.status;
  if (!(NOTE_LIFECYCLES as readonly string[]).includes(status)) {
    diagnostics.push({
      code: 'note.status',
      severity: 'error',
      message: `unsupported Agent Note status: ${header.statusText}`,
      file,
      hint: 'Use proposed, implemented or rejected; see dab-decision-notes.',
    });
    return diagnostics;
  }
  if (status !== lifecycle) {
    diagnostics.push({
      code: 'note.status',
      severity: 'error',
      message: `Status ${status} does not match lifecycle folder ${lifecycle}`,
      file,
      hint: 'Match the Status line to the lifecycle folder; use dab-decision-notes.',
    });
  }
  if (status !== 'rejected' && header.statusText !== status) {
    diagnostics.push({
      code: 'note.status',
      severity: 'error',
      message: 'Only rejected notes may add a reason to the Status line',
      file,
      hint: 'Use dab-decision-notes.',
    });
  }
  if (status === 'rejected' && header.statusText === 'rejected') {
    diagnostics.push({
      code: 'note.status',
      severity: 'error',
      message: 'Rejected notes must include a one-line rejection reason',
      file,
      hint: 'Use dab-decision-notes.',
    });
  }
  return diagnostics;
}

export function validateActiveNote(input: {
  relativePath: string;
  text: string;
}): Diagnostic[] {
  const { relativePath, text } = input;
  const file = noteFile(relativePath);
  const diagnostics: Diagnostic[] = [];
  const parts = relativePath.split('/');
  if (parts.length !== 3) {
    return [{
      code: 'note.class',
      severity: 'error',
      message: 'Agent Note must live at {lifecycle}/{class}/YYYY-MM-DD-topic.md',
      file,
      hint: 'Move the note under .agents/notes/{lifecycle}/{class}/YYYY-MM-DD-topic.md and use dab-decision-notes; see .agents/notes/README.md.',
    }];
  }
  const [lifecycleName, className, name] = parts;
  if (!(NOTE_LIFECYCLES as readonly string[]).includes(lifecycleName ?? '')) {
    return [{
      code: 'note.class',
      severity: 'error',
      message: `Agent Note lifecycle is not recognized: ${lifecycleName ?? '(missing)'}`,
      file,
      hint: `Allowed lifecycles: ${NOTE_LIFECYCLES.join(', ')}. Use dab-decision-notes.`,
    }];
  }
  if (!(NOTE_CLASSES as readonly string[]).includes(className ?? '')) {
    return [{
      code: 'note.class',
      severity: 'error',
      message: `Agent Note class is not recognized: ${className ?? '(missing)'}`,
      file,
      hint: `Allowed classes: ${NOTE_CLASSES.join(', ')}. Use dab-decision-notes.`,
    }];
  }
  const lifecycle = lifecycleName as NoteLifecycle;
  if (!NOTE_FILENAME.test(name ?? '')) {
    diagnostics.push({
      code: 'note.filename',
      severity: 'error',
      message: 'Agent Note filename must be YYYY-MM-DD-kebab-case.md',
      file,
      hint: 'Rename the note to YYYY-MM-DD-topic.md; use dab-decision-notes.',
    });
  }
  const parsed = parseNoteHeader(text, file);
  diagnostics.push(...parsed.diagnostics);
  if (parsed.header === undefined) {
    return diagnostics;
  }
  if (parsed.header.archivedDate !== undefined) {
    diagnostics.push({
      code: 'note.header',
      severity: 'error',
      message: 'Archived metadata is only valid under archived/{class}/',
      file,
      hint: 'Move the note with dab notes archive; use dab-archive-agent-notes.',
    });
  }
  diagnostics.push(...validateStatus(parsed.header, lifecycle, file));
  diagnostics.push(...validateSections(text, lifecycle, file));
  return diagnostics;
}

export function validateArchivedNote(input: {
  relativePath: string;
  text: string;
}): Diagnostic[] {
  const { relativePath, text } = input;
  const file = noteFile(relativePath);
  const parts = relativePath.split('/');
  if (parts.length !== 3 || parts[0] !== 'archived') {
    return [{
      code: 'note.archive-class',
      severity: 'error',
      message: 'Archived Agent Note must live at archived/{class}/YYYY-MM-DD-topic.md',
      file,
      hint: 'Move archived notes through dab notes archive; never edit archived files directly.',
    }];
  }
  const [, className, name] = parts;
  if (!(NOTE_CLASSES as readonly string[]).includes(className ?? '')) {
    return [{
      code: 'note.archive-class',
      severity: 'error',
      message: `Archived Agent Note class is not recognized: ${className ?? '(missing)'}`,
      file,
      hint: `Allowed classes: ${NOTE_CLASSES.join(', ')}.`,
    }];
  }
  const diagnostics: Diagnostic[] = [];
  if (!NOTE_FILENAME.test(name ?? '')) {
    diagnostics.push({
      code: 'note.archive-format',
      severity: 'error',
      message: 'Archived Agent Note filename must be YYYY-MM-DD-kebab-case.md',
      file,
    });
  }
  const parsed = parseNoteHeader(text, file);
  diagnostics.push(...parsed.diagnostics.map((item) => ({ ...item, code: 'note.archive-format' })));
  if (parsed.header === undefined) {
    return diagnostics;
  }
  if (parsed.header.status !== 'implemented') {
    diagnostics.push({
      code: 'note.archive-format',
      severity: 'error',
      message: 'Archived Agent Note must keep Status: implemented',
      file,
      hint: 'Only implemented notes may be archived through dab notes archive.',
    });
  }
  if (parsed.header.archivedDate === undefined) {
    diagnostics.push({
      code: 'note.archive-format',
      severity: 'error',
      message: 'Archived Agent Note must include Archived: YYYY-MM-DD',
      file,
      hint: 'Use dab notes archive to create the archive metadata.',
    });
  }
  diagnostics.push(...validateSections(text, 'implemented', file).map((item) => ({
    ...item,
    code: 'note.archive-format',
  })));
  return diagnostics;
}

export function parseNoteLinks(text: string): NoteLink[] {
  return scanMarkdown(text).links
    .filter((link) => !link.external)
    .map((link) => ({
      text: link.text,
      target: link.target,
      line: link.line,
      image: link.image,
      anchorOnly: link.anchorOnly,
    }));
}

function resolveNoteTarget(
  notesRoot: string,
  fromRelativePath: string,
  target: string,
): { absolute: string; relative: string } | undefined {
  const [base = ''] = target.split('#');
  if (base.length === 0 || base.startsWith('/') || base.startsWith('~')) {
    return undefined;
  }
  const absolute = resolve(dirname(join(notesRoot, fromRelativePath)), base);
  if (!isPathInside(notesRoot, absolute)) {
    return undefined;
  }
  return { absolute, relative: toPosix(relative(notesRoot, absolute)) };
}

export async function validateNoteLinks(
  root: string,
  notesRoot: string,
  relativePath: string,
  text: string,
): Promise<Diagnostic[]> {
  const repoRoot = resolve(root);
  const file = noteFile(relativePath);
  const diagnostics: Diagnostic[] = [];
  for (const link of parseNoteLinks(text)) {
    if (link.anchorOnly) {
      continue;
    }
    const [base = ''] = link.target.split('#');
    if (base.length === 0 || base.startsWith('/') || base.startsWith('~')) {
      diagnostics.push({
        code: 'note.link',
        severity: 'error',
        message: `Agent Note link must be relative to this note: ${link.target}`,
        file,
        line: link.line,
        hint: 'Use a relative link inside the repository; use dab-decision-notes.',
      });
      continue;
    }
    const absolute = resolve(dirname(join(notesRoot, relativePath)), base);
    if (!isPathInside(repoRoot, absolute)) {
      diagnostics.push({
        code: 'note.link',
        severity: 'error',
        message: `Agent Note link escapes the repository: ${link.target}`,
        file,
        line: link.line,
        hint: 'Use a relative link inside the repository; use dab-decision-notes.',
      });
      continue;
    }
    try {
      const state = await lstatOrNull(absolute);
      if (state === null) {
        diagnostics.push({
          code: 'note.link',
          severity: 'error',
          message: `Agent Note link target does not exist: ${link.target}`,
          file,
          line: link.line,
          hint: 'Fix the link target or update the note; use dab-decision-notes.',
        });
      }
    } catch {
      diagnostics.push({
        code: 'note.link',
        severity: 'error',
        message: `Agent Note link target cannot be read: ${link.target}`,
        file,
        line: link.line,
      });
    }
  }
  return diagnostics;
}

async function readNoteHeaderAt(
  notesRoot: string,
  relativePath: string,
): Promise<NoteHeader | undefined> {
  try {
    const text = await readTextFile(join(notesRoot, relativePath));
    return parseNoteHeader(text, noteFile(relativePath)).header;
  } catch {
    return undefined;
  }
}

export async function validateSupersession(
  root: string,
  notesRoot: string,
  relativePath: string,
  header: NoteHeader,
): Promise<Diagnostic[]> {
  void root;
  const file = noteFile(relativePath);
  const diagnostics: Diagnostic[] = [];
  const entries: Array<{ key: 'Supersedes' | 'Superseded by'; link: NoteMetadataLink }> = [];
  if (header.supersedes !== undefined) {
    entries.push({ key: 'Supersedes', link: header.supersedes });
  }
  if (header.supersededBy !== undefined) {
    entries.push({ key: 'Superseded by', link: header.supersededBy });
  }
  const currentAbsolute = resolve(join(notesRoot, relativePath));
  for (const entry of entries) {
    const target = resolveNoteTarget(notesRoot, relativePath, entry.link.target);
    if (target === undefined || !target.relative.endsWith('.md') || target.relative.endsWith('.zh.md')) {
      diagnostics.push({
        code: 'note.supersede',
        severity: 'error',
        message: `${entry.key} must link to a relative .md note under .agents/notes: ${entry.link.target}`,
        file,
        line: entry.link.line,
        hint: 'Use a relative link between Agent Notes; use dab-decision-notes.',
      });
      continue;
    }
    if (resolve(target.absolute) === currentAbsolute) {
      diagnostics.push({
        code: 'note.supersede',
        severity: 'error',
        message: `${entry.key} must not point to the note itself`,
        file,
        line: entry.link.line,
      });
      continue;
    }
    const targetHeader = await readNoteHeaderAt(notesRoot, target.relative);
    if (targetHeader === undefined) {
      diagnostics.push({
        code: 'note.supersede',
        severity: 'error',
        message: `${entry.key} target does not exist or is not a valid note: ${entry.link.target}`,
        file,
        line: entry.link.line,
        hint: 'Create or fix the linked note; use dab-decision-notes.',
      });
      continue;
    }
    const reciprocal = entry.key === 'Supersedes'
      ? targetHeader.supersededBy
      : targetHeader.supersedes;
    // Archived metadata is a frozen historical snapshot. Its reciprocal link
    // may have used a path that was valid next to the old active note; moving
    // the note must not require rewriting archived content or resolving that
    // frozen path against the archived directory. Preserve the pre-archive
    // requirement by still requiring the reciprocal metadata to exist.
    if (target.relative.startsWith('archived/')) {
      if (reciprocal === undefined) {
        diagnostics.push({
          code: 'note.supersede',
          severity: 'error',
          message: `${entry.key} must have a reciprocal ${entry.key === 'Supersedes' ? 'Superseded by' : 'Supersedes'} link in the target note`,
          file,
          line: entry.link.line,
          hint: 'Cross-link both Agent Notes before archiving; use dab-decision-notes.',
        });
      }
      continue;
    }
    const reciprocalTarget = reciprocal === undefined
      ? undefined
      : resolveNoteTarget(notesRoot, target.relative, reciprocal.target);
    if (
      reciprocalTarget === undefined
      || resolve(reciprocalTarget.absolute) !== currentAbsolute
    ) {
      diagnostics.push({
        code: 'note.supersede',
        severity: 'error',
        message: `${entry.key} must have a reciprocal ${entry.key === 'Supersedes' ? 'Superseded by' : 'Supersedes'} link in the target note`,
        file,
        line: entry.link.line,
        hint: 'Cross-link both Agent Notes before archiving; use dab-decision-notes.',
      });
    }
  }
  return diagnostics;
}

function isSkippedSource(name: string): boolean {
  return name.endsWith('.zh.md')
    || name === 'README.md'
    || name === 'AGENTS.md'
    || name === 'INDEX.md';
}

async function walkNoteMarkdown(
  directory: string,
  root: string,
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
      if (relativeDir.length === 0 && entry.name === 'archived') {
        continue;
      }
      files.push(...await walkNoteMarkdown(join(directory, entry.name), root, child));
    } else if (entry.isFile() && entry.name.endsWith('.md') && !isSkippedSource(entry.name)) {
      files.push(toPosix(relative(root, join(directory, entry.name))));
    }
  }
  return files;
}

export async function verifyActiveNotes(root: string): Promise<Diagnostic[]> {
  const diagnostics: Diagnostic[] = [];
  const notesRoot = join(root, '.agents/notes');
  const notesState = await authoredDirectoryState(root, '.agents/notes');
  if (notesState.kind === 'missing') {
    return diagnostics;
  }
  if (notesState.kind === 'conflict') {
    return [{
      code: 'note.path',
      severity: 'error',
      message: notesState.message,
      file: '.agents/notes',
      hint: 'Resolve the path conflict manually; DAB never writes through it.',
    }];
  }
  let files: string[];
  try {
    files = await walkNoteMarkdown(notesRoot, notesRoot);
  } catch (error) {
    return [{
      code: 'note.path',
      severity: 'error',
      message: `Agent Notes cannot be walked: ${error instanceof Error ? error.message : String(error)}`,
      file: '.agents/notes',
      hint: 'Resolve the path conflict manually; DAB never writes through it.',
    }];
  }
  for (const relativeFile of files) {
    let text: string;
    try {
      text = await readTextFile(join(notesRoot, relativeFile));
    } catch (error) {
      diagnostics.push({
        code: 'note.path',
        severity: 'error',
        message: `Agent Note cannot be read: ${error instanceof Error ? error.message : String(error)}`,
        file: noteFile(relativeFile),
      });
      continue;
    }
    diagnostics.push(...validateActiveNote({ relativePath: relativeFile, text }));
    const parsed = parseNoteHeader(text, noteFile(relativeFile));
    if (parsed.header !== undefined) {
      diagnostics.push(...await validateNoteLinks(root, notesRoot, relativeFile, text));
      diagnostics.push(...await validateSupersession(root, notesRoot, relativeFile, parsed.header));
    }
  }
  return diagnostics;
}

export { isSkippedSource as isAgentNoteGuideName };
