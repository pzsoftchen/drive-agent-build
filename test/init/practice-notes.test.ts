import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  NOTES_ARCHIVED_AGENTS,
  planNoteGuideUpdates,
  removeNoteGuideMarker,
  renderNoteGuide,
  NOTES_AGENTS,
  NOTES_GUIDE_FILES,
  NOTES_IMPLEMENTED_AGENTS,
  NOTES_README,
  NOTES_SCAFFOLD_DIRECTORIES,
  notesPack,
  renderNotesAGENTS,
  renderNotesREADME,
} from '../../src/init/practice-notes.ts';
import {
  planAuthoredScaffold,
  type AuthoredScaffoldInput,
  type AuthoredScaffoldPlan,
} from '../../src/init/practice.ts';
import { scanProject, type ScanResult } from '../../src/init/scanner.ts';
import type { ProjectManifest } from '../../src/model/types.ts';
import { ARCHIVE_MANIFEST_PATH } from '../../src/model/agent-notes-archive.ts';
import { makeTempDir } from '../helpers/tmp.ts';

const dirs: string[] = [];
let root: string;
let scan: ScanResult;

async function planNotes(
  overrides: Partial<AuthoredScaffoldInput> = {},
): Promise<AuthoredScaffoldPlan> {
  return planAuthoredScaffold(
    {
      root,
      scope: 'project',
      scan,
      profile: 'generic',
      mode: 'converge',
      version: '0.0.0',
      env: {},
      ...overrides,
    },
    [notesPack],
  );
}

beforeEach(async () => {
  root = await makeTempDir('dab-practice-notes-');
  dirs.push(root);
  scan = await scanProject(root);
});

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('renderNotesREADME', () => {
  it('documents lifecycle, class, naming and format in English', () => {
    const text = renderNotesREADME('en');
    expect(text).toContain('{lifecycle}/{class}/YYYY-MM-DD-topic.md');
    for (const value of [
      'proposed',
      'implemented',
      'rejected',
      'feature',
      'bug-fix',
      'simplification',
      'architecture',
      'process',
      'testing',
      'Status:',
      '## Problem',
      '## Decision',
      '## Alternatives considered',
      '## Consequences',
      'archived',
    ]) {
      expect(text).toContain(value);
    }
  });

  it('documents the same rules in Chinese with Chinese section headings', () => {
    const text = renderNotesREADME('zh');
    expect(text).toContain('{lifecycle}/{class}/YYYY-MM-DD-topic.md');
    expect(text).toContain('问题');
    expect(text).toContain('决策');
    expect(text).toContain('曾考虑的替代方案');
    expect(text).toContain('后果');
    expect(text).toContain('归档');
  });
});

describe('renderNotesAGENTS', () => {
  it('points agents at the lifecycle/class layout and frozen archive', () => {
    const text = renderNotesAGENTS('en');
    expect(text).toContain('{lifecycle}/{class}/YYYY-MM-DD-topic.md');
    expect(text).toContain('implemented/');
    expect(text).toContain('archived/');
    expect(text).toContain('README.md');
  });
});

describe('notesPack', () => {
  it('plans guide files, class directories and gitkeep markers', async () => {
    const plan = await planNotes();
    expect(Object.keys(plan.files).sort()).toEqual([
      ...NOTES_GUIDE_FILES,
      ARCHIVE_MANIFEST_PATH,
      ...NOTES_SCAFFOLD_DIRECTORIES.map((directory) => `${directory}/.gitkeep`),
    ].sort());
    expect(plan.directories).toEqual([...NOTES_SCAFFOLD_DIRECTORIES]);
    expect(plan.files[NOTES_ARCHIVED_AGENTS]).toContain('frozen');
    expect(plan.files[ARCHIVE_MANIFEST_PATH]).toContain('"version": 1');
    expect(plan.files[`${NOTES_SCAFFOLD_DIRECTORIES[0]}/.gitkeep`]).toBe('');
  });

  it('uses the project docs language for generated guides', async () => {
    const manifest: ProjectManifest = {
      version: 2,
      scope: 'project',
      project: { id: 'demo', name: 'Demo' },
      profile: 'generic',
      docs: { language: 'zh' },
      targets: [{
        provider: 'claude-code',
        enabled: true,
        options: { minVersion: '2.1.277', instructions: 'symlink' },
      }],
      paths: { agents: '.agents', claude: '.claude' },
    };
    const plan = await planNotes({ manifest });
    expect(plan.files[NOTES_README]).toContain('# Agent 决策记录');
    expect(plan.files[NOTES_AGENTS]).toContain('归档');
    expect(plan.files[NOTES_IMPLEMENTED_AGENTS]).toContain('已交付');
  });

  it('preserves existing guides and does not replace authored notes', async () => {
    await mkdir(join(root, '.agents/notes'), { recursive: true });
    const authored = '# My notes\n';
    await writeFile(join(root, NOTES_README), authored);
    const plan = await planNotes();
    expect(plan.files).not.toHaveProperty(NOTES_README);
    expect(plan.skipped).toContain(NOTES_README);
    await expect(readFile(join(root, NOTES_README), 'utf8')).resolves.toBe(authored);
  });

  it('upgrades an unmodified marked guide and preserves a modified guide', async () => {
    await mkdir(join(root, '.agents/notes'), { recursive: true });
    const old = renderNoteGuide(NOTES_README, 'en', '0.2.2');
    await writeFile(join(root, NOTES_README), old);
    const upgraded = await planNoteGuideUpdates(root, 'en', '0.2.3');
    expect(upgraded.files[NOTES_README]).toContain('@0.2.3');
    expect(upgraded.diagnostics).toEqual([]);

    await writeFile(join(root, NOTES_README), old.replace('Agent Notes', 'Local notes'));
    const modified = await planNoteGuideUpdates(root, 'en', '0.2.3');
    expect(modified.files).toEqual({});
    expect(modified.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'practice.notes-guide-stale', file: NOTES_README }),
    ]));
  });

  it('reports stale warnings for unmarked, invalid-marker and newer guides', async () => {
    await mkdir(join(root, '.agents/notes'), { recursive: true });
    const current = renderNoteGuide(NOTES_README, 'en', '0.2.3');
    const cases = [
      removeNoteGuideMarker(current),
      current.replace(/sha256=[0-9a-f]{64}/, `sha256=${'0'.repeat(64)}`),
      renderNoteGuide(NOTES_README, 'en', '0.2.4'),
    ];
    for (const text of cases) {
      await writeFile(join(root, NOTES_README), text);
      const plan = await planNoteGuideUpdates(root, 'en', '0.2.3');
      expect(plan.files).toEqual({});
      expect(plan.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: 'practice.notes-guide-stale', file: NOTES_README }),
      ]));
    }

    await writeFile(join(root, NOTES_README), current);
    expect(await planNoteGuideUpdates(root, 'en', '0.2.3')).toEqual({ files: {}, diagnostics: [] });
  });

  it('skips global scope and leaves the core notes directory alone', async () => {
    const plan = await planNotes({ scope: 'global' });
    expect(plan.files).toEqual({});
    expect(plan.directories).toEqual([]);
  });
});
