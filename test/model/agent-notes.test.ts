import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import {
  parseNoteHeader,
  validateActiveNote,
  validateNoteLinks,
  validateSupersession,
  verifyActiveNotes,
} from '../../src/model/agent-notes.ts';
import { verifyArchivedNotes } from '../../src/model/agent-notes-archive.ts';
import { makeTempDir } from '../helpers/tmp.ts';

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await makeTempDir('dab-agent-notes-model-');
  dirs.push(dir);
  return dir;
}

async function write(root: string, relativePath: string, content: string): Promise<void> {
  await mkdir(dirname(join(root, relativePath)), { recursive: true });
  await writeFile(join(root, relativePath), content);
}

function note(options: {
  status?: string;
  sections?: string[];
  metadata?: string[];
  title?: string;
} = {}): string {
  const sections = options.sections ?? [
    'Problem',
    'Decision',
    'Alternatives considered',
    'Consequences',
  ];
  const metadata = (options.metadata ?? []).map((line) => `${line}\n`).join('');
  return `# Agent Note: ${options.title ?? 'Example'}

Status: ${options.status ?? 'implemented'}
${metadata}
${sections.map((section) => `## ${section}\n\nContent.\n`).join('\n')}`;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('shared Agent Note header and active validation', () => {
  it('accepts an implemented note with English or Chinese headings', () => {
    expect(validateActiveNote({
      relativePath: 'implemented/architecture/2026-12-16-example.md',
      text: note(),
    })).toEqual([]);
    expect(validateActiveNote({
      relativePath: 'implemented/architecture/2026-12-16-example.md',
      text: note({ sections: ['问题', '决策', '曾考虑的替代方案', '后果'] }),
    })).toEqual([]);
  });

  it('parses optional metadata immediately after Status and rejects malformed metadata', () => {
    const parsed = parseNoteHeader(
      note({ metadata: ['Supersedes: [Old](../proposed/architecture/2026-12-15-old.md)'] }),
      '.agents/notes/implemented/architecture/2026-12-16-example.md',
    );
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.header?.supersedes?.target).toContain('2026-12-15-old.md');
    const bad = parseNoteHeader(note({ metadata: ['Supersedes: missing-link'] }), 'x.md');
    expect(bad.diagnostics.map((item) => item.code)).toContain('note.header');
  });

  it('rejects proposal-era headings in implemented notes and missing status reasons', () => {
    expect(validateActiveNote({
      relativePath: 'implemented/architecture/2026-12-16-example.md',
      text: note({ sections: ['Problem', 'Decision', 'Consequences', 'Proposal'] }),
    }).map((item) => item.code)).toContain('note.section');
    expect(validateActiveNote({
      relativePath: 'rejected/architecture/2026-12-16-example.md',
      text: note({ status: 'rejected', sections: ['Problem', 'Proposal', 'Alternatives considered'] }),
    }).map((item) => item.code)).toContain('note.status');
  });

  it('rejects Archived metadata in an active note', () => {
    const result = validateActiveNote({
      relativePath: 'implemented/architecture/2026-12-16-example.md',
      text: note({ metadata: ['Archived: 2026-12-16'] }),
    });
    expect(result.map((item) => item.code)).toContain('note.header');
  });
});

describe('note links and supersession', () => {
  it('validates active local links and skips anchor-only links', async () => {
    const root = await tempDir();
    const notesRoot = join(root, '.agents/notes');
    await write(root, '.agents/notes/implemented/architecture/2026-12-16-example.md', note());
    const text = `${note()}\n[other](./2026-12-16-example.md)\n[anchor](#problem)\n[missing](./missing.md)\n`;
    const diagnostics = await validateNoteLinks(root, notesRoot, 'implemented/architecture/2026-12-16-example.md', text);
    expect(diagnostics.map((item) => item.code)).toEqual(['note.link']);
    expect(diagnostics[0]?.message).toContain('missing.md');
  });

  it('rejects local links that escape the repository root', async () => {
    const root = await tempDir();
    const outside = await tempDir();
    const notesRoot = join(root, '.agents/notes');
    await write(root, '.agents/notes/implemented/architecture/2026-12-16-example.md', note());
    await writeFile(join(outside, 'secret.md'), 'x\n');
    const link = relative(join(notesRoot, 'implemented/architecture'), join(outside, 'secret.md'));
    const text = `${note()}\n[outside](${link})\n`;
    const diagnostics = await validateNoteLinks(
      root,
      notesRoot,
      'implemented/architecture/2026-12-16-example.md',
      text,
    );
    expect(diagnostics.map((item) => item.code)).toEqual(['note.link']);
    expect(diagnostics[0]?.message).toContain('escapes');
  });

  it('requires reciprocal Supersedes and Superseded by metadata', async () => {
    const root = await tempDir();
    const notesRoot = join(root, '.agents/notes');
    await write(root, '.agents/notes/proposed/architecture/2026-12-15-old.md', note({
      status: 'proposed',
      sections: ['Problem', 'Proposal', 'Alternatives considered', 'Acceptance criteria', 'Risks'],
    }));
    await write(root, '.agents/notes/implemented/architecture/2026-12-16-new.md', note({
      metadata: ['Supersedes: [Old](../../proposed/architecture/2026-12-15-old.md)'],
    }));
    const currentText = await (await import('node:fs/promises')).readFile(join(notesRoot, 'implemented/architecture/2026-12-16-new.md'), 'utf8');
    const header = parseNoteHeader(currentText, 'new.md').header!;
    const missing = await validateSupersession(root, notesRoot, 'implemented/architecture/2026-12-16-new.md', header);
    expect(missing.map((item) => item.code)).toContain('note.supersede');

    await write(root, '.agents/notes/proposed/architecture/2026-12-15-old.md', note({
      status: 'proposed',
      sections: ['Problem', 'Proposal', 'Alternatives considered', 'Acceptance criteria', 'Risks'],
      metadata: ['Superseded by: [New](../../implemented/architecture/2026-12-16-new.md)'],
    }));
    expect(await validateSupersession(root, notesRoot, 'implemented/architecture/2026-12-16-new.md', header)).toEqual([]);
  });

  it('accepts frozen archived reciprocal metadata without rewriting archived links', async () => {
    const root = await tempDir();
    const notesRoot = join(root, '.agents/notes');
    const archived = '.agents/notes/archived/architecture/2026-12-15-old.md';
    const current = '.agents/notes/implemented/architecture/2026-12-16-new.md';
    await write(root, current, note({
      metadata: ['Supersedes: [Old](../../archived/architecture/2026-12-15-old.md)'],
    }));
    const header = parseNoteHeader(await readFile(join(root, current), 'utf8'), 'new.md').header!;

    await write(root, archived, note({ metadata: ['Archived: 2026-12-15'] }));
    expect((await validateSupersession(
      root,
      notesRoot,
      'implemented/architecture/2026-12-16-new.md',
      header,
    )).map((item) => item.code)).toContain('note.supersede');

    await write(root, archived, note({
      metadata: [
        'Archived: 2026-12-15',
        'Superseded by: [New](2026-12-16-new.md)',
      ],
    }));
    expect(await validateSupersession(
      root,
      notesRoot,
      'implemented/architecture/2026-12-16-new.md',
      header,
    )).toEqual([]);
  });

  it('verifyActiveNotes ignores archived outbound links', async () => {
    const root = await tempDir();
    await write(root, '.agents/notes/archived/architecture/2026-12-16-old.md', note({
      metadata: ['Archived: 2026-12-16'],
    }));
    await write(root, '.agents/notes/archived/manifest.json', JSON.stringify({ version: 1, files: {} }));
    expect((await verifyActiveNotes(root)).filter((item) => item.code === 'note.link')).toEqual([]);
    expect((await verifyArchivedNotes(root)).some((item) => item.code === 'note.archive-unlisted')).toBe(true);
  });
});
