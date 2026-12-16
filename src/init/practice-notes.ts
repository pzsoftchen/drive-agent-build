import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compareVersions, parseVersion } from '../core/version-compare.ts';
import { lstatOrNull } from '../core/fs-atomic.ts';
import { sha256 } from '../core/hash.ts';
import type { Diagnostic } from '../core/diagnostics.ts';
import type { DocsLanguage } from './docs-language.ts';
import {
  ARCHIVE_MANIFEST_PATH,
  emptyArchiveManifest,
  serializeArchiveManifest,
} from '../model/agent-notes-archive.ts';
import type { PracticeContext, PracticePack, PracticeTargetSet } from './practice.ts';

export const NOTES_README = '.agents/notes/README.md';
export const NOTES_AGENTS = '.agents/notes/AGENTS.md';
export const NOTES_PROPOSED_AGENTS = '.agents/notes/proposed/AGENTS.md';
export const NOTES_IMPLEMENTED_AGENTS = '.agents/notes/implemented/AGENTS.md';
export const NOTES_REJECTED_AGENTS = '.agents/notes/rejected/AGENTS.md';
export const NOTES_ARCHIVED_AGENTS = '.agents/notes/archived/AGENTS.md';

export const NOTES_GUIDE_FILES = [
  NOTES_README,
  NOTES_AGENTS,
  NOTES_PROPOSED_AGENTS,
  NOTES_IMPLEMENTED_AGENTS,
  NOTES_REJECTED_AGENTS,
  NOTES_ARCHIVED_AGENTS,
] as const;

export const NOTES_LIFECYCLE_ROOTS = [
  '.agents/notes/proposed',
  '.agents/notes/implemented',
  '.agents/notes/rejected',
  '.agents/notes/archived',
] as const;

export const NOTES_IMPLEMENTED_CLASSES = [
  'feature',
  'bug-fix',
  'simplification',
  'architecture',
  'process',
  'testing',
] as const;

/**
 * Empty directories that make the lifecycle/class layout visible in a new
 * repository. Other lifecycle class directories are created when first used.
 */
export const NOTES_SCAFFOLD_DIRECTORIES = [
  ...NOTES_IMPLEMENTED_CLASSES.map((name) => `.agents/notes/implemented/${name}`),
] as const;

const GUIDE_PATHS = new Set<string>(NOTES_GUIDE_FILES);
const GUIDE_MARKER = /^[ \t]*<!--[ \t]*dab-note-guide:[ \t]*([^\s@]+)@([^\s>]+)[ \t]+sha256=([0-9a-f]{64})[ \t]*-->[ \t]*$/m;
const GUIDE_MARKER_WITH_NEWLINE = /^[ \t]*<!--[ \t]*dab-note-guide:[^\n]*-->[ \t]*(?:\r?\n|$)/m;

export interface NoteGuideMarker {
  path: string;
  version: string;
  sha256: string;
}

export function parseNoteGuideMarker(text: string): NoteGuideMarker | undefined {
  const match = GUIDE_MARKER.exec(text);
  if (match === null) {
    return undefined;
  }
  return {
    path: match[1] ?? '',
    version: match[2] ?? '',
    sha256: match[3] ?? '',
  };
}

export function removeNoteGuideMarker(text: string): string {
  return text.replace(GUIDE_MARKER_WITH_NEWLINE, '');
}

export function hashNoteGuideBody(text: string): string {
  return sha256(removeNoteGuideMarker(text));
}

function insertGuideMarker(body: string, path: string, version: string): string {
  const marker = `<!-- dab-note-guide: ${path}@${version} sha256=${sha256(body)} -->`;
  const newline = body.indexOf('\n');
  if (newline === -1) {
    return `${body}\n${marker}\n`;
  }
  return `${body.slice(0, newline + 1)}${marker}\n${body.slice(newline + 1)}`;
}

/** Exact 0.2.2 guide hashes for migrate-only exact-template upgrades. */
export const LEGACY_GUIDE_HASHES: Record<string, readonly string[]> = {
  [NOTES_README]: [
    'c30908aaee1e7335c878ea3d93cc4d8c0e150e7bf3d3df3087b9cbaa63d97236',
    'a9bdf5dab162ceecb7c5e9fde5a69efe3d833e3e2c923da712b1076adc2aba5e',
  ],
  [NOTES_AGENTS]: [
    'c5ebca184bea0010d53e05cabf46afcd6ce3221d68d56bc821de15a738ed8f15',
    'e74c2ed4f92aa52ffb670358ca08531a469c883bde27f19999f287db08cdcaac',
  ],
  [NOTES_IMPLEMENTED_AGENTS]: [
    '0d30b4b301bc16baee2713cd150b76b6ec0caf22a7c30a0b92ed9e567d59ff69',
    '16d75b466f64ca1b6f13ea065791294fc7f5e97799aba63a198444e07bd6e0c8',
  ],
  [NOTES_ARCHIVED_AGENTS]: [
    'fb6d1edafe12f0f42f658327c177a594cc1e449d00e1cce2b7a604aa13c9ba83',
    'a1ff1b4af3918409ae3242b9bada88fbe3502979f8d0e38fdd0320d2b1cb100b',
  ],
};

export function isLegacyNoteGuide(path: string, text: string): boolean {
  return LEGACY_GUIDE_HASHES[path]?.includes(sha256(text)) ?? false;
}

export function renderNoteGuide(path: string, language: DocsLanguage, version: string): string {
  const body = renderGuideBody(path, language);
  return insertGuideMarker(body, path, version);
}

export async function planNoteGuideUpdates(
  root: string,
  language: DocsLanguage,
  version: string,
): Promise<{ files: Record<string, string>; diagnostics: Diagnostic[] }> {
  const files: Record<string, string> = {};
  const diagnostics: Diagnostic[] = [];
  // A bilingual notes README marks DAB's own authored guide tree; do not
  // apply project-template migration to it.
  try {
    if ((await lstatOrNull(join(root, '.agents/notes/README.zh.md'))) !== null) {
      return { files, diagnostics };
    }
  } catch {
    return { files, diagnostics };
  }
  for (const path of NOTES_GUIDE_FILES) {
    const absolute = join(root, path);
    let state;
    try {
      state = await lstatOrNull(absolute);
    } catch {
      continue;
    }
    if (state === null) {
      continue;
    }
    let text: string;
    try {
      if (!state.isFile()) {
        diagnostics.push({
          code: 'practice.notes-guide-stale',
          severity: 'warning',
          message: 'notes guide path is not a regular file',
          file: path,
          hint: 'Resolve the path conflict manually; DAB never overwrites it.',
        });
        continue;
      }
      text = await readFile(absolute, 'utf8');
    } catch {
      diagnostics.push({
        code: 'practice.notes-guide-stale',
        severity: 'warning',
        message: 'notes guide could not be read; preserved',
        file: path,
        hint: 'Review .agents/notes manually; DAB never overwrites unreadable guides.',
      });
      continue;
    }
    const target = renderNoteGuide(path, language, version);
    if (text === target) {
      continue;
    }
    const legacy = isLegacyNoteGuide(path, text);
    const marker = parseNoteGuideMarker(text);
    const markerBodyHash = hashNoteGuideBody(text);
    const markerValid = marker !== undefined
      && marker.path === path
      && marker.sha256 === markerBodyHash;
    if (legacy) {
      files[path] = target;
      continue;
    }
    if (markerValid) {
      const installed = parseVersion(marker.version);
      const current = parseVersion(version);
      if (installed === undefined || current === undefined) {
        diagnostics.push({
          code: 'practice.notes-guide-stale',
          severity: 'warning',
          message: `notes guide version ${marker.version} cannot be compared; preserved`,
          file: path,
          hint: 'Review .agents/notes manually; DAB never overwrites modified guides.',
        });
        continue;
      }
      const comparison = compareVersions(installed, current);
      if (comparison < 0) {
        files[path] = target;
        continue;
      }
      if (comparison === 0
        && markerBodyHash === sha256(removeNoteGuideMarker(target))) {
        continue;
      }
      diagnostics.push({
        code: 'practice.notes-guide-stale',
        severity: 'warning',
        message: comparison > 0
          ? `notes guide version ${marker.version} is newer than ${version}; preserved`
          : 'generated notes guide differs from the current template; preserved',
        file: path,
        hint: 'Review .agents/notes manually; DAB never overwrites modified guides.',
      });
      continue;
    }
    diagnostics.push({
      code: 'practice.notes-guide-stale',
      severity: 'warning',
      message: marker === undefined
        ? 'generated notes guide marker is missing; preserved'
        : 'generated notes guide marker is invalid or does not match the body; preserved',
      file: path,
      hint: 'Review .agents/notes manually; DAB never overwrites modified guides.',
    });
  }
  return { files, diagnostics };
}

export function renderNotesREADME(language: DocsLanguage): string {
  return renderGuideBody(NOTES_README, language);
}

export function renderNotesAGENTS(language: DocsLanguage): string {
  return renderGuideBody(NOTES_AGENTS, language);
}

export function renderImplementedNotesAGENTS(language: DocsLanguage): string {
  return renderGuideBody(NOTES_IMPLEMENTED_AGENTS, language);
}

export function renderArchivedNotesAGENTS(language: DocsLanguage): string {
  return renderGuideBody(NOTES_ARCHIVED_AGENTS, language);
}

export function renderProposedNotesAGENTS(language: DocsLanguage): string {
  return renderGuideBody(NOTES_PROPOSED_AGENTS, language);
}

export function renderRejectedNotesAGENTS(language: DocsLanguage): string {
  return renderGuideBody(NOTES_REJECTED_AGENTS, language);
}

function renderGuideBody(path: string, language: DocsLanguage): string {
  switch (path) {
    case NOTES_README:
      return language === 'zh' ? renderNotesREADMEZh() : renderNotesREADMEEn();
    case NOTES_AGENTS:
      return language === 'zh' ? renderNotesAGENTSZh() : renderNotesAGENTSEn();
    case NOTES_PROPOSED_AGENTS:
      return language === 'zh' ? renderProposedNotesAGENTSZh() : renderProposedNotesAGENTSEn();
    case NOTES_IMPLEMENTED_AGENTS:
      return language === 'zh' ? renderImplementedNotesAGENTSZh() : renderImplementedNotesAGENTSEn();
    case NOTES_REJECTED_AGENTS:
      return language === 'zh' ? renderRejectedNotesAGENTSZh() : renderRejectedNotesAGENTSEn();
    case NOTES_ARCHIVED_AGENTS:
      return language === 'zh' ? renderArchivedNotesAGENTSZh() : renderArchivedNotesAGENTSEn();
    default:
      throw new Error(`unknown notes guide: ${path}`);
  }
}

function renderNotesREADMEEn(): string {
  return `# Agent Notes

Agent Notes record durable decisions and proposals for this project.

## Layout and naming

Every active note lives at \`{lifecycle}/{class}/YYYY-MM-DD-topic.md\`.

- Lifecycle is \`proposed\`, \`implemented\` or \`rejected\`.
- Class is one of the closed set below.
- The date is the first-proposed date.
- Archived notes live at \`archived/{class}/YYYY-MM-DD-topic.md\`.

## Lifecycle

- \`proposed\`: a proposal under review, not yet shipped.
- \`implemented\`: the decision shipped; keep facts current.
- \`rejected\`: considered and declined; keep only while useful.
- \`archived\`: a frozen historical snapshot; never edit, move or delete.

## Classification

| Class | Covers |
|---|---|
| \`feature\` | A new user- or agent-facing capability. |
| \`bug-fix\` | A defect or gap fix. |
| \`simplification\` | Removes surface without adding capability. |
| \`architecture\` | Structure of the shipped source. |
| \`process\` | Tooling, policy or workflow around the code. |
| \`testing\` | Test infrastructure and strategy. |

## File format

Every active note starts with:

\`\`\`markdown
# Agent Note: <title>

Status: <proposed|implemented|rejected>
\`\`\`

Optional metadata lines may follow \`Status:\` before the next blank line:

\`\`\`markdown
Supersedes: [<title>](<relative markdown link>)
Superseded by: [<title>](<relative markdown link>)
\`\`\`

Implemented notes require \`## Problem\`, \`## Decision\`, \`## Alternatives considered\` and \`## Consequences\`. Add \`## Verification\` when tests or commands prove the decision. Proposed notes require \`## Problem\`, \`## Proposal\`, \`## Alternatives considered\`, \`## Acceptance criteria\` and \`## Risks\`. Rejected notes require \`## Problem\`, \`## Proposal\`, \`## Alternatives considered\` and a reason on the status line.

## Supersession

A new note that replaces an old note declares \`Supersedes: [<title>](<relative note link>)\`; the old note declares \`Superseded by: [<title>](<relative note link>)\`. Both links must point at each other and be established before the old note is archived.

## Archiving

\`archived/\` is frozen and protected by \`archived/manifest.json\` (SHA-256 of every archived note artifact). Do not edit, move or delete archived notes. Use \`dab notes archive <path>\` to archive an implemented note through the controlled workflow; \`dab notes verify\` checks active and archived notes. See [archived/AGENTS.md](archived/AGENTS.md).
`;
}

function renderNotesREADMEZh(): string {
  return `# Agent 决策记录

Agent 决策记录保存本项目长期有效的决策和提案。

## 目录与命名

每条活跃记录位于 \`{lifecycle}/{class}/YYYY-MM-DD-topic.md\`。

- Lifecycle 是 \`proposed\`、\`implemented\` 或 \`rejected\`。
- Class 是下方封闭集合之一。
- 日期是首次提出日期。
- 归档记录位于 \`archived/{class}/YYYY-MM-DD-topic.md\`。

## 生命周期

- \`proposed\`：正在评审、尚未交付的提案。
- \`implemented\`：已经交付的决策；保持事实最新。
- \`rejected\`：已考虑并拒绝；仅在有价值时保留。
- \`archived\`：冻结的历史快照；不要编辑、移动或删除。

## 分类

| 类别 | 覆盖 |
|---|---|
| \`feature\` | 新的用户或 Agent 可见能力。 |
| \`bug-fix\` | 缺陷或缺口修复。 |
| \`simplification\` | 在不增加能力的前提下减少表面。 |
| \`architecture\` | 已交付源码的结构。 |
| \`process\` | 围绕代码的工具、策略或工作流。 |
| \`testing\` | 测试基础设施和策略。 |

## 文件格式

每条活跃记录以以下内容开头：

\`\`\`markdown
# Agent Note: <title>

Status: <proposed|implemented|rejected>
\`\`\`

可选 metadata 行可跟在 \`Status:\` 之后、下一个空行之前：

\`\`\`markdown
Supersedes: [<title>](<relative markdown link>)
Superseded by: [<title>](<relative markdown link>)
\`\`\`

Implemented 记录需要 \`## 问题\`、\`## 决策\`、\`## 曾考虑的替代方案\` 和 \`## 后果\`。有测试或命令验证时增加 \`## 验证\`。Proposed 记录需要 \`## 问题\`、\`## 提案\`、\`## 曾考虑的替代方案\`、\`## 验收标准\` 和 \`## 风险\`。Rejected 记录需要 \`## 问题\`、\`## 提案\`、\`## 曾考虑的替代方案\`，并在 Status 行给出原因。

## Supersession

取代旧记录的新记录声明 \`Supersedes: [<title>](<relative note link>)\`，旧记录声明 \`Superseded by: [<title>](<relative note link>)\`。两个链接必须互相指向，并在旧记录归档前建立。

## 归档

\`archived/\` 是冻结目录，由 \`archived/manifest.json\` 保护（记录每个归档 note 产物的 SHA-256）。不要编辑、移动或删除归档记录。使用 \`dab notes archive <path>\` 通过受控流程归档 implemented 记录；\`dab notes verify\` 校验活跃和归档记录。参见 [archived/AGENTS.md](archived/AGENTS.md)。
`;
}

function renderNotesAGENTSEn(): string {
  return `# AGENTS.md — Agent Notes

Agent Notes record durable decisions and proposals. Follow [README.md](README.md).

- Put new active notes under \`{lifecycle}/{class}/YYYY-MM-DD-topic.md\`.
- Use the header block, lifecycle status and required sections from the README.
- Choose one class from the README's closed set; update the existing note when the decision already has one.
- Use \`Supersedes\` / \`Superseded by\` metadata with reciprocal links when replacing a decision.
- Update the note in the same change as the code or process it records.
- Keep \`implemented/\` notes current with shipped facts; never edit \`archived/\`.
- Use \`dab notes archive <path>\` to freeze an implemented note; use \`dab notes verify\` and \`dab detect --strict\` before handoff.
`;
}

function renderNotesAGENTSZh(): string {
  return `# AGENTS.md — Agent 决策记录

Agent 决策记录保存长期有效的决策和提案。遵循 [README.md](README.md)。

- 新活跃记录放在 \`{lifecycle}/{class}/YYYY-MM-DD-topic.md\`。
- 使用 README 中的头部块、生命周期状态和必需章节。
- 从 README 的封闭类别集合中选择一个 class；已有记录拥有该决策时更新已有记录。
- 取代决策时使用 \`Supersedes\` / \`Superseded by\` metadata 并保持双向链接。
- 记录与对应的代码或流程变更在同一次提交中更新。
- \`implemented/\` 记录保持与已交付事实一致；\`archived/\` 是冻结的归档目录，不要编辑。
- 使用 \`dab notes archive <path>\` 冻结 implemented 记录；交付前运行 \`dab notes verify\` 和 \`dab detect --strict\`。
`;
}

function renderProposedNotesAGENTSEn(): string {
  return `# AGENTS.md — Proposed Agent Notes

Proposed notes describe work under review, not shipped behavior.

- Use \`Status: proposed\` and Problem, Proposal, Alternatives considered, Acceptance criteria and Risks.
- Move a proposal to \`implemented/{class}/\` only after updating Status and rewriting proposal headings to implemented headings.
- Move a proposal to \`rejected/{class}/\` with \`Status: rejected <reason>\` when declined; a proposed note cannot be archived directly.
`;
}

function renderProposedNotesAGENTSZh(): string {
  return `# AGENTS.md — Proposed Agent Notes

Proposed 记录描述正在评审的提案，不代表已交付行为。

- 使用 \`Status: proposed\` 和问题、提案、曾考虑的替代方案、验收标准、风险章节。
- 只有在更新 Status 并把 proposal 标题改写为 implemented 章节后，才移动到 \`implemented/{class}/\`。
- 提案被拒绝时移动到 \`rejected/{class}/\` 并写 \`Status: rejected <原因>\`；proposed 记录不能直接归档。
`;
}

function renderImplementedNotesAGENTSEn(): string {
  return `# AGENTS.md — Implemented Agent Notes

Implemented notes describe shipped decisions.

- Keep paths, names, defaults and mechanisms current with what shipped.
- Do not rewrite the decision; supersede it with a new note and reciprocal cross-links.
- Archive only when the note no longer guides future work; use \`dab notes archive <path>\` and never edit archived files.
`;
}

function renderImplementedNotesAGENTSZh(): string {
  return `# AGENTS.md — Implemented Agent Notes

Implemented 记录描述已交付的决策。

- 路径、名称、默认值和机制保持与实际交付一致。
- 不要改写决策本身；需要改变决策时新建记录并使用双向交叉链接。
- 只有记录不再指导未来工作时才归档；使用 \`dab notes archive <path>\`，不要编辑归档文件。
`;
}

function renderRejectedNotesAGENTSEn(): string {
  return `# AGENTS.md — Rejected Agent Notes

Rejected notes preserve why an option was declined.

- Use \`Status: rejected <one-line reason>\` and keep Problem, Proposal and Alternatives considered.
- Keep a rejected note only while its rationale prevents a plausible mistake; otherwise delete it through normal review.
- A rejected note is never archived; promote a new proposal to implemented if the decision changes.
`;
}

function renderRejectedNotesAGENTSZh(): string {
  return `# AGENTS.md — Rejected Agent Notes

Rejected 记录保存选项被拒绝的原因。

- 使用 \`Status: rejected <单行原因>\`，保留问题、提案和曾考虑的替代方案。
- 只有拒绝理由仍能避免真实错误时才保留；否则通过正常 review 删除。
- Rejected 记录永不归档；如果决策改变，应新建提案并进入 implemented。
`;
}

function renderArchivedNotesAGENTSEn(): string {
  return `# AGENTS.md — Archived Agent Notes

\`archived/\` holds frozen historical snapshots, not current authority.

- Never edit, move or delete archived notes; \`archived/manifest.json\` records their SHA-256 hashes.
- Record new decisions and current facts in active \`implemented/\`, \`proposed/\` or \`rejected/\` notes.
- Move notes only through \`dab notes archive <path>\`; \`dab notes verify\` and \`dab detect --strict\` verify archive integrity.
`;
}

function renderArchivedNotesAGENTSZh(): string {
  return `# AGENTS.md — Archived Agent Notes

\`archived/\` 保存冻结的历史快照，不是当前事实的权威来源。

- 不要编辑、移动或删除归档记录；\`archived/manifest.json\` 记录它们的 SHA-256 hash。
- 新决策和新事实写入活跃的 \`implemented/\`、\`proposed/\` 或 \`rejected/\` 记录。
- 只能通过 \`dab notes archive <path>\` 移动记录；\`dab notes verify\` 和 \`dab detect --strict\` 校验归档完整性。
`;
}

function notesTargets(context: PracticeContext): PracticeTargetSet {
  if (context.scope !== 'project') {
    return { paths: [], directories: [] };
  }
  return {
    paths: [...NOTES_GUIDE_FILES, ARCHIVE_MANIFEST_PATH],
    directories: [...NOTES_SCAFFOLD_DIRECTORIES],
  };
}

export const notesPack: PracticePack = {
  id: 'notes',
  targets: notesTargets,
  files(context): Record<string, string> {
    if (context.scope !== 'project') {
      return {};
    }
    const language = context.docsLanguage.value;
    const files: Record<string, string> = {
      [ARCHIVE_MANIFEST_PATH]: serializeArchiveManifest(emptyArchiveManifest()),
    };
    for (const path of NOTES_GUIDE_FILES) {
      files[path] = renderNoteGuide(path, language, context.version);
    }
    return files;
  },
};
