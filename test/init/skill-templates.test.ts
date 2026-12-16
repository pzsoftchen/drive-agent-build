import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AUTHORING_SKILL_NAMES } from '../../src/init/practice-authoring.ts';
import {
  hashSkillBody,
  insertSkillMarker,
  loadAuthoringSkillTemplate,
  parseSkillMarker,
  renderAuthoringSkill,
  stripMarker,
} from '../../src/init/skill-templates.ts';

const root = process.cwd();

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

describe('loadAuthoringSkillTemplate', () => {
  it('loads each canonical skill from the package skills directory', async () => {
    for (const name of AUTHORING_SKILL_NAMES) {
      const text = await loadAuthoringSkillTemplate(name);
      expect(text).toContain(`name: ${name}`);
      expect(text).not.toContain('<!-- dab-skill:');
    }
  });

  it('returns exactly the file shipped under skills/', async () => {
    for (const name of AUTHORING_SKILL_NAMES) {
      const shipped = await readFile(join(root, 'skills', name, 'SKILL.md'), 'utf8');
      expect(await loadAuthoringSkillTemplate(name)).toBe(shipped);
    }
  });

  it('keeps frontmatter first and the body sections intact', async () => {
    const text = await loadAuthoringSkillTemplate('dab-doc-writing');
    expect(text.startsWith('---\nname: dab-doc-writing\n')).toBe(true);
    expect(text).toContain('\n---\n# Documentation writing\n');
    expect(text.endsWith('\n')).toBe(true);
  });

  it('ships the self-governance skill with bootstrap and guardrails', async () => {
    const name = 'dab-self-governance';
    expect(AUTHORING_SKILL_NAMES as readonly string[]).toContain(name);
    const text = await readFile(join(root, 'skills', name, 'SKILL.md'), 'utf8');
    expect(text.startsWith(`---\nname: ${name}\n`)).toBe(true);
    expect(text).toContain('npx --yes @saydone/dab@0.2.3 detect --json');
    expect(text).toContain('normalize --dry-run');
    expect(text).toContain('agentActions');
    expect(text).toContain('.claude/');
    expect(text).toContain('evals/baselines');
  });

  it('points self-governance at Agent Notes lifecycle skills and frozen archive', async () => {
    const text = await loadAuthoringSkillTemplate('dab-self-governance');
    expect(text).toContain('dab-decision-notes');
    expect(text).toContain('dab-archive-agent-notes');
    expect(text).toContain('dab notes verify');
    expect(text).toContain('dab notes archive');
    expect(text).toContain('archived/');
  });

  it('requires the self-governance skill to check and update DAB versions first', async () => {
    const text = await loadAuthoringSkillTemplate('dab-self-governance');
    expect(text).toContain('Check the DAB version before running the workflow');
    expect(text).toContain('dab.yaml.generated.dabVersion');
    expect(text).toContain('update DAB first');
  });
});

describe('renderAuthoringSkill', () => {
  it('renders a marker with version and a stable sha256', async () => {
    const text = await renderAuthoringSkill('dab-doc-writing', '9.9.9');
    expect(text).toContain('<!-- dab-skill: dab-doc-writing@9.9.9 sha256=');
    const body = stripMarker(text);
    expect(hashSkillBody(body)).toBe(
      hashSkillBody(await loadAuthoringSkillTemplate('dab-doc-writing')),
    );
  });

  it('inserts the marker after frontmatter and round-trips to the template', async () => {
    const template = await loadAuthoringSkillTemplate('dab-architecture-writing');
    const rendered = await renderAuthoringSkill('dab-architecture-writing', '1.2.3');
    const marker = parseSkillMarker(rendered);

    expect(marker).toEqual({
      name: 'dab-architecture-writing',
      version: '1.2.3',
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(rendered).toContain(
      `---\n<!-- dab-skill: dab-architecture-writing@1.2.3 sha256=${marker?.sha256} -->\n# Architecture writing\n`,
    );
    expect(stripMarker(rendered)).toBe(template);
    expect(hashSkillBody(rendered)).toBe(marker?.sha256);
  });

  it('hashes the marker-stripped body independently of the version', async () => {
    const older = await renderAuthoringSkill('dab-decision-notes', '0.0.1');
    const newer = await renderAuthoringSkill('dab-decision-notes', '2.0.0');
    expect(stripMarker(older)).toBe(stripMarker(newer));
    expect(parseSkillMarker(older)?.sha256).toBe(parseSkillMarker(newer)?.sha256);
  });

  it('hashes the template text exactly with SHA-256', async () => {
    const template = await loadAuthoringSkillTemplate('dab-doc-writing');
    expect(hashSkillBody(template)).toBe(sha256(template));
    expect(hashSkillBody(`<!-- dab-skill: dab-doc-writing@1.0.0 -->\n${template}`)).toBe(
      sha256(template),
    );
  });
});

describe('skill marker parsing', () => {
  it('parses a legacy marker without a hash and strips its line', () => {
    const text =
      '---\nname: dab-doc-writing\ndescription: d\n---\n'
      + '<!-- dab-skill: dab-doc-writing@0.1.1 -->\n# Body\n';
    expect(parseSkillMarker(text)).toEqual({ name: 'dab-doc-writing', version: '0.1.1' });
    expect(stripMarker(text)).toBe('---\nname: dab-doc-writing\ndescription: d\n---\n# Body\n');
    expect(parseSkillMarker('# no marker\n')).toBeUndefined();
    expect(stripMarker('# no marker\n')).toBe('# no marker\n');
  });

  it('fails loud when the template has no frontmatter', () => {
    expect(() =>
      insertSkillMarker('# no frontmatter\n', {
        name: 'dab-doc-writing',
        version: '1.0.0',
        sha256: 'a'.repeat(64),
      }),
    ).toThrow(/frontmatter/i);
  });

  it('fails loud when the frontmatter is unclosed', () => {
    expect(() =>
      insertSkillMarker('---\nname: dab-doc-writing\n', {
        name: 'dab-doc-writing',
        version: '1.0.0',
        sha256: 'a'.repeat(64),
      }),
    ).toThrow(/frontmatter/i);
  });

  it('fails loud when the frontmatter closing line has no trailing newline', () => {
    // Adding the separating newline would make marker removal leave an extra
    // newline behind, so insertion must refuse instead of drifting the hash.
    expect(() =>
      insertSkillMarker('---\nname: dab-doc-writing\n---', {
        name: 'dab-doc-writing',
        version: '1.0.0',
        sha256: 'a'.repeat(64),
      }),
    ).toThrow(/newline/i);
  });

  it('removes a CRLF marker line without leaving a line ending behind', () => {
    const body = '---\r\nname: dab-doc-writing\r\ndescription: d\r\n---\r\n# Body\r\n';
    const hash = sha256(body);
    const marked =
      '---\r\nname: dab-doc-writing\r\ndescription: d\r\n---\r\n'
      + `<!-- dab-skill: dab-doc-writing@1.0.0 sha256=${hash} -->\r\n`
      + '# Body\r\n';

    expect(parseSkillMarker(marked)).toEqual({
      name: 'dab-doc-writing',
      version: '1.0.0',
      sha256: hash,
    });
    expect(stripMarker(marked)).toBe(body);
    expect(hashSkillBody(marked)).toBe(hash);
  });

  it('removes a CRLF legacy marker line without a hash', () => {
    const body = '---\r\nname: dab-doc-writing\r\n---\r\n# Body\r\n';
    const marked =
      '---\r\nname: dab-doc-writing\r\n---\r\n'
      + '<!-- dab-skill: dab-doc-writing@0.1.1 -->\r\n'
      + '# Body\r\n';

    expect(parseSkillMarker(marked)).toEqual({
      name: 'dab-doc-writing',
      version: '0.1.1',
    });
    expect(stripMarker(marked)).toBe(body);
  });
});
