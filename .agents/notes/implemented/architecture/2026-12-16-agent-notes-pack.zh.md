# Agent Note: 项目 Agent Notes pack

Status: implemented

[English](2026-12-16-agent-notes-pack.md) | 中文

## Problem

DAB 仓库自己维护 lifecycle/class Agent Note 目录树，并在 `pnpm doc-sync` 中校验；但面向项目的脚手架只创建空的 `.agents/notes/` 目录。安装到项目的 `dab-decision-notes` skill 没有 class 分类和归档位置，`dab detect` 也把任意 `.agents/notes/` 目录视为 `[OK]`。因此真实项目可以保留 `.agents/notes/2026-12-16-panel-anchor.md` 这样的 flat note 而不产生任何警告，尽管 DAB 自己的文档声称决策会被记录并检查。

空目录也无法提交到 Git。adoption 创建的 `.agents/agents`、`.agents/rules` 和 `.agents/notes` 目录在没有文件时会从提交中消失，无法在干净 checkout 中保留。

## Decision

- 新增 project-scope `notes` practice pack。脚手架生成 `.agents/notes/README.md`、`.agents/notes/AGENTS.md`、`.agents/notes/implemented/AGENTS.md` 和 `.agents/notes/archived/AGENTS.md`，并创建初始空 class 目录 `.agents/notes/implemented/architecture`、`.agents/notes/implemented/bug-fix` 和 `.agents/notes/implemented/process`。其他 class 在首次使用时创建。
- 记录路径使用 `{lifecycle}/{class}/YYYY-MM-DD-topic.md`、`# Agent Note: <title>`、`Status:` 行和 lifecycle 对应的必需章节。生成的指南遵循项目 docs 语言；校验器同时接受英文和中文二级标题。
- 任何由 DAB 规划但会保持为空的目录都会得到 `.gitkeep` marker。只有目录没有计划文件或子目录时才添加；已有文件和 authored 指南不会被覆盖。
- `dab detect` 通过 `verifyProjectNotes` 校验项目 Agent Notes。在 Notes 组报告路径/class、文件名、头部、status 和缺失章节错误；缺失 notes 指南报告 `practice.notes-missing` warning，并由 `dab normalize` 修复。`archived/` 保持冻结并被跳过。
- 更新受管 `dab-decision-notes` skill，描述 lifecycle/class 路径、必需章节、supersession 和冻结归档。生成的 docs 和根 `AGENTS.md` 模板链接 notes 指南。
- 归档自动化推迟。`archived/` 作为冻结目录和说明被脚手架创建；移入归档仍是经过评审的显式变更。

## Alternatives considered

**把 note 布局留给项目自行约定。** 拒绝：x-style-translator pilot 保留了 flat、自定义格式的 note，而 `dab detect` 因为只检查目录存在仍报告 20/20。

**只在 DAB 自己的 docs gate 中校验 notes。** 拒绝：`verifyAgentNotes` 接入的是 DAB 的 `doc-sync`，不是项目门禁；没有独立 docs 命令的项目永远得不到格式反馈。

**一次创建全部 lifecycle/class 目录。** 拒绝：proposed、rejected 和不常用的 class 会产生空目录噪音；README 定义封闭集合，初始 implemented class 覆盖常用决策类型。

**为每个目录无条件写入 `.gitkeep`。** 拒绝：真实文件出现后会产生噪音；只对否则为空的目录规划 marker。

**在本次变更中实现归档自动化。** 拒绝：归档完整性需要独立的 manifest 和 workflow，属于后续里程碑。

## Consequences

- 新项目和 adoption 项目获得可审阅的 Agent Note 结构，初始空 class 目录通过 `.gitkeep` 保持可提交。
- 已有 flat note 的项目在把 note 移动到 lifecycle/class 并修正格式前会 `dab detect` 失败；`dab normalize` 创建缺失指南和目录，但从不自动移动 authored note。
- `dab detect --strict` 对无效项目 notes 和缺失 notes 指南失败，生成的项目 source gate 因而强制该约定。
- 项目 notes 指南按项目语言本地化，DAB 自身双语 notes 保持英文标题；项目校验器接受两种标题集合。
- 归档行为显式冻结；后续归档 workflow 可以基于预留目录实现。

## Verification

- `test/init/practice-notes.test.ts` 覆盖指南渲染、语言选择、目录/.gitkeep 规划和已有 notes 保留。
- `test/detect/notes.test.ts` 覆盖英文和中文 notes、flat note 错误、缺失指南和 normalize 集成。
- `pnpm test`、`pnpm typecheck`、`pnpm doc-sync` 和 `node scripts/dab-check.mjs --strict` 通过。

## Related

- [Architecture](../../../../docs/architecture.zh.md)
- [CLI](../../../../docs/user/cli.zh.md)
- [Decision notes skill](../../../skills/dab-decision-notes/SKILL.md)
