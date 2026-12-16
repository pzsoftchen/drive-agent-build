import { readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { compareStrings } from '../core/compare.ts';
import type { Diagnostic } from '../core/diagnostics.ts';
import { readTextFile } from '../core/fs-atomic.ts';
import { toPosix } from '../core/paths.ts';
import {
  NOTE_CLASSES,
  NOTE_FILENAME,
  NOTE_LIFECYCLES,
} from '../docs/config.ts';
import { scanMarkdown } from '../docs/markdown.ts';

type NoteLifecycle = (typeof NOTE_LIFECYCLES)[number];

const SKIPPED_NAMES = new Set(['README.md', 'AGENTS.md', 'INDEX.md']);

const SECTION_ALIASES: Record<NoteLifecycle, readonly (readonly string[])[]> = {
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

const FORBIDDEN_IMPLEMENTED_HEADINGS = [
  'Proposal',
  'Plan',
  'Migration plan',
  'Acceptance criteria',
  '提案',
  '计划',
  '迁移计划',
  '验收标准',
] as const;

function isSkippedSource(name: string): boolean {
  return name.endsWith('.zh.md') || SKIPPED_NAMES.has(name);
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

function hasAnyHeading(headings: ReadonlySet<string>, aliases: readonly string[]): boolean {
  return aliases.some((alias) => headings.has(alias));
}

/**
 * Validate project Agent Notes against the lifecycle/class layout and format
 * documented by the generated notes guide. Archived notes are frozen and are
 * deliberately not checked; DAB's own repository uses a separate docs gate.
 */
export async function verifyProjectNotes(root: string): Promise<Diagnostic[]> {
  const diagnostics: Diagnostic[] = [];
  const notesRoot = join(root, '.agents/notes');

  for (const relativeFile of await walkNoteMarkdown(notesRoot, notesRoot)) {
    const file = `.agents/notes/${relativeFile}`;
    const parts = relativeFile.split('/');
    if (parts.length !== 3) {
      diagnostics.push({
        code: 'note.class',
        severity: 'error',
        message: 'Agent Note must live at {lifecycle}/{class}/YYYY-MM-DD-topic.md',
        file,
        hint: 'Move the note under .agents/notes/{lifecycle}/{class}/YYYY-MM-DD-topic.md and use dab-decision-notes; see .agents/notes/README.md.',
      });
      continue;
    }

    const [lifecycleName, className, name] = parts;
    if (!(NOTE_LIFECYCLES as readonly string[]).includes(lifecycleName ?? '')) {
      diagnostics.push({
        code: 'note.class',
        severity: 'error',
        message: `Agent Note lifecycle is not recognized: ${lifecycleName ?? '(missing)'}`,
        file,
        hint: `Allowed lifecycles: ${NOTE_LIFECYCLES.join(', ')}. Use dab-decision-notes.`,
      });
      continue;
    }
    if (!(NOTE_CLASSES as readonly string[]).includes(className ?? '')) {
      diagnostics.push({
        code: 'note.class',
        severity: 'error',
        message: `Agent Note class is not recognized: ${className ?? '(missing)'}`,
        file,
        hint: `Allowed classes: ${NOTE_CLASSES.join(', ')}. Use dab-decision-notes.`,
      });
      continue;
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

    const text = await readTextFile(join(notesRoot, relativeFile));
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
      continue;
    }
    if (blank.length !== 0 || !statusLine.startsWith('Status: ')) {
      diagnostics.push({
        code: 'note.header',
        severity: 'error',
        message: 'Agent Note header must be title, blank line, Status line',
        file,
        hint: 'Use the Agent Note header from .agents/notes/README.md and dab-decision-notes.',
      });
      continue;
    }

    const statusText = statusLine.slice('Status: '.length).trim();
    const status = statusText.split(/\s+/)[0] ?? '';
    if (!(NOTE_LIFECYCLES as readonly string[]).includes(status)) {
      diagnostics.push({
        code: 'note.status',
        severity: 'error',
        message: `unsupported Agent Note status: ${statusText}`,
        file,
        hint: 'Use proposed, implemented or rejected; see dab-decision-notes.',
      });
    } else {
      if (status !== lifecycle) {
        diagnostics.push({
          code: 'note.status',
          severity: 'error',
          message: `Status ${status} does not match lifecycle folder ${lifecycle}`,
          file,
          hint: 'Match the Status line to the lifecycle folder; use dab-decision-notes.',
        });
      }
      if (status !== 'rejected' && statusText !== status) {
        diagnostics.push({
          code: 'note.status',
          severity: 'error',
          message: 'Only rejected notes may add a reason to the Status line',
          file,
          hint: 'Use dab-decision-notes.',
        });
      }
      if (status === 'rejected' && statusText === 'rejected') {
        diagnostics.push({
          code: 'note.status',
          severity: 'error',
          message: 'Rejected notes must include a one-line rejection reason',
          file,
          hint: 'Use dab-decision-notes.',
        });
      }
    }

    const headings = new Set(
      scanMarkdown(text).headings
        .filter((heading) => heading.level === 2)
        .map((heading) => heading.text),
    );
    for (const aliases of SECTION_ALIASES[lifecycle]) {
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
      for (const forbidden of FORBIDDEN_IMPLEMENTED_HEADINGS) {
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
  }

  return diagnostics;
}
