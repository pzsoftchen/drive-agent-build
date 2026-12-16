import type { DocsLanguage } from './docs-language.ts';
import type { PracticeContext, PracticePack, PracticeTargetSet } from './practice.ts';

export const NOTES_README = '.agents/notes/README.md';
export const NOTES_AGENTS = '.agents/notes/AGENTS.md';
export const NOTES_IMPLEMENTED_AGENTS = '.agents/notes/implemented/AGENTS.md';
export const NOTES_ARCHIVED_AGENTS = '.agents/notes/archived/AGENTS.md';

export const NOTES_GUIDE_FILES = [
  NOTES_README,
  NOTES_AGENTS,
  NOTES_IMPLEMENTED_AGENTS,
  NOTES_ARCHIVED_AGENTS,
] as const;

/**
 * Empty class directories that make the lifecycle/class layout visible in a
 * new repository. Other classes from the README can be created when first used.
 */
export const NOTES_SCAFFOLD_DIRECTORIES = [
  '.agents/notes/implemented/architecture',
  '.agents/notes/implemented/bug-fix',
  '.agents/notes/implemented/process',
] as const;

export function renderNotesREADME(language: DocsLanguage): string {
  return language === 'zh' ? renderNotesREADMEZh() : renderNotesREADMEEn();
}

function renderNotesREADMEEn(): string {
  return `# Agent Notes

Agent Notes record durable decisions and proposals for this project.

## Layout and naming

Every note lives at \`{lifecycle}/{class}/YYYY-MM-DD-topic.md\`.

- Lifecycle is \`proposed\`, \`implemented\` or \`rejected\`.
- Class is one of the closed set below.
- The date is the first-proposed date.

## Lifecycle

- \`proposed\`: a proposal under review, not yet shipped.
- \`implemented\`: the decision shipped; keep facts current.
- \`rejected\`: considered and declined; keep only while useful.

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

Status: implemented
\`\`\`

Implemented notes require \`## Problem\`, \`## Decision\`, \`## Alternatives considered\` and \`## Consequences\`. Add \`## Verification\` when tests or commands prove the decision. Proposed notes require \`## Problem\`, \`## Proposal\`, \`## Alternatives considered\`, \`## Acceptance criteria\` and \`## Risks\`. Rejected notes require \`## Problem\`, \`## Proposal\`, \`## Alternatives considered\` and a reason on the status line.

## Archiving

\`archived/\` is a frozen historical tree. Do not edit archived notes. Keep implemented notes current while they guide future work; move a note to \`archived/\` only through a reviewed archive change. See [archived/AGENTS.md](archived/AGENTS.md).
`;
}

function renderNotesREADMEZh(): string {
  return `# Agent 决策记录

Agent 决策记录保存本项目长期有效的决策和提案。

## 目录与命名

每条记录位于 \`{lifecycle}/{class}/YYYY-MM-DD-topic.md\`。

- Lifecycle 是 \`proposed\`、\`implemented\` 或 \`rejected\`。
- Class 是下方封闭集合之一。
- 日期是首次提出日期。

## 生命周期

- \`proposed\`：正在评审、尚未交付的提案。
- \`implemented\`：已经交付的决策；保持事实最新。
- \`rejected\`：已考虑并拒绝；仅在有价值时保留。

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

Status: implemented
\`\`\`

Implemented 记录需要 \`## 问题\`、\`## 决策\`、\`## 曾考虑的替代方案\` 和 \`## 后果\`。有测试或命令验证时增加 \`## 验证\`。Proposed 记录需要 \`## 问题\`、\`## 提案\`、\`## 曾考虑的替代方案\`、\`## 验收标准\` 和 \`## 风险\`。Rejected 记录需要 \`## 问题\`、\`## 提案\`、\`## 曾考虑的替代方案\`，并在 Status 行给出原因。

## 归档

\`archived/\` 是冻结的历史目录。不要编辑归档记录。Implemented 记录只要仍能指导未来工作就应保持事实最新；只有经过明确评审的归档变更才移动到 \`archived/\`。参见 [archived/AGENTS.md](archived/AGENTS.md)。
`;
}

export function renderNotesAGENTS(language: DocsLanguage): string {
  return language === 'zh' ? renderNotesAGENTSZh() : renderNotesAGENTSEn();
}

function renderNotesAGENTSEn(): string {
  return `# AGENTS.md — Agent Notes

Agent Notes record durable decisions and proposals. Follow [README.md](README.md).

- Put new notes under \`{lifecycle}/{class}/YYYY-MM-DD-topic.md\`.
- Use the header block, lifecycle status and required sections from the README.
- Choose one class from the README's closed set; update the existing note when the decision already has one.
- Update the note in the same change as the code or process it records.
- Keep \`implemented/\` notes current with shipped facts; never edit \`archived/\`; see [archived/AGENTS.md](archived/AGENTS.md).
`;
}

function renderNotesAGENTSZh(): string {
  return `# AGENTS.md — Agent 决策记录

Agent 决策记录保存长期有效的决策和提案。遵循 [README.md](README.md)。

- 新记录放在 \`{lifecycle}/{class}/YYYY-MM-DD-topic.md\`。
- 使用 README 中的头部块、生命周期状态和必需章节。
- 从 README 的封闭类别集合中选择一个 class；已有记录拥有该决策时更新已有记录。
- 记录与对应的代码或流程变更在同一次提交中更新。
- \`implemented/\` 记录保持与已交付事实一致；\`archived/\` 是冻结的归档目录，不要编辑；参见 [archived/AGENTS.md](archived/AGENTS.md)。
`;
}

export function renderImplementedNotesAGENTS(language: DocsLanguage): string {
  return language === 'zh'
    ? `# AGENTS.md — Implemented Agent Notes

Implemented 记录描述已交付的决策。

- 路径、名称、默认值和机制保持与实际交付一致。
- 不要改写决策本身；需要改变决策时新建记录并交叉链接。
- 只有记录不再指导未来工作时才归档；归档记录冻结，不再编辑。
`
    : `# AGENTS.md — Implemented Agent Notes

Implemented notes describe shipped decisions.

- Keep paths, names, defaults and mechanisms current with what shipped.
- Do not rewrite the decision; supersede it with a new note and cross-links.
- Archive only when the note no longer guides future work; archived notes are frozen and never edited.
`;
}

export function renderArchivedNotesAGENTS(language: DocsLanguage): string {
  return language === 'zh'
    ? `# AGENTS.md — Archived Agent Notes

\`archived/\` 保存冻结的历史快照，不是当前事实的权威来源。

- 不要编辑、移动或删除归档记录。
- 新决策和新事实写入活跃的 \`implemented/\`、\`proposed/\` 或 \`rejected/\` 记录。
- 只有经过明确评审的归档变更才能移动完整记录；归档后保留其原始内容。
`
    : `# AGENTS.md — Archived Agent Notes

\`archived/\` holds frozen historical snapshots, not current authority.

- Never edit, move or delete archived notes.
- Record new decisions and current facts in active \`implemented/\`, \`proposed/\` or \`rejected/\` notes.
- Move a complete note only through a reviewed archive change; preserve its original content after archiving.
`;
}

function notesTargets(context: PracticeContext): PracticeTargetSet {
  if (context.scope !== 'project') {
    return { paths: [], directories: [] };
  }
  return {
    paths: [...NOTES_GUIDE_FILES],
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
    return {
      [NOTES_README]: renderNotesREADME(language),
      [NOTES_AGENTS]: renderNotesAGENTS(language),
      [NOTES_IMPLEMENTED_AGENTS]: renderImplementedNotesAGENTS(language),
      [NOTES_ARCHIVED_AGENTS]: renderArchivedNotesAGENTS(language),
    };
  },
};
