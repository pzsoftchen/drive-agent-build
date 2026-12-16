# Agent Note: Agent Notes 生命周期与冻结归档

Status: implemented

[English](2026-12-16-agent-notes-lifecycle.md) | 中文

## Problem

0.2.2 增加了项目 notes 脚手架、`.gitkeep` marker 和格式校验，但生命周期仍不完整：只 seed 了三个 `implemented` class 目录，`archived/` 没有 manifest 或冻结校验，DAB 与项目维护两套 note 校验器，note 链接和 supersession 链接也没有检查。迁移 `x-style-translator` 还暴露了 `posix.matchesGlob` 让 `.agents/**` 和 `.agents/notes/**` 无法匹配嵌套 dotfile（如 `.gitkeep`），产生错误的 unclassified change。

## Decision

- 引入共享 `src/model/agent-notes.ts` 模型：lifecycle（`proposed`、`implemented`、`rejected`）、六个封闭 class、中英文标题别名、精确 header/metadata grammar、active note 校验、链接校验和双向 `Supersedes`/`Superseded by` 校验。DAB `doc-sync` 和项目 `dab detect` 都委托给它。
- 新增 `src/model/agent-notes-archive.ts`：`archived/manifest.json` version 1、每个归档产物的 SHA-256、`Archived: YYYY-MM-DD`、归档 note 格式检查和 `verifyArchivedNotes`。归档文件被校验，而不是跳过。
- 新增 `dab notes verify` 和 `dab notes archive <path>`（`src/commands/notes.ts`）；归档移动 note 和 companion 文件，插入归档行，修复 active note 链接，拒绝外部/无法修复的入站链接，更新 append-only manifest，并在写入失败时回滚。
- 扩展 notes pack：lifecycle 指南、managed note-guide marker、六个 implemented class seed、`archived/manifest.json`，以及 0.2.2 指南精确模板迁移；修改过的指南以 `practice.notes-guide-stale` 保留。
- 新增受管 `dab-archive-agent-notes`，更新 `dab-decision-notes`，并在 core 和 generated runner 中用 dot-aware helper 修复 change gate 匹配。

## Alternatives considered

**继续跳过归档校验。** 拒绝：这样 `archived/` 只是命名约定，篡改不可见。

**让 `dab normalize` 自动归档或移动 note。** 拒绝：归档是内容决策，必须显式执行；normalize 保持幂等配置收敛。

**保留 DAB 与项目两套校验器。** 拒绝：lifecycle、标题别名、链接和归档规则会分叉，DAB dogfood 也无法证明项目行为。

**只给新 starter 增加 dotfile pattern。** 拒绝作为唯一修复：已有项目和自定义 `change.paths` 仍会误分类 `.gitkeep`；matcher 本身现在处理隐藏路径段。

## Consequences

- 项目 notes 拥有受强制的生命周期、链接/supersession 完整性和冻结归档 manifest。
- `dab notes archive` 是受控归档入口；`dab normalize` 从不编辑 archived note 或归档 active note。
- 0.2.2 的 notes 和指南保持兼容；修改过的指南和 flat note 被保留/报告，而不是静默重写。
- `dab detect --strict` 和 DAB `doc-sync` 共用一套实现，减少分叉。

## Verification

- `test/model/agent-notes.test.ts`、`test/model/agent-notes-archive.test.ts`、`test/commands/notes.test.ts`、`test/detect/notes.test.ts` 和 `test/init/practice-notes.test.ts` 覆盖 lifecycle、链接、supersession、归档冻结、迁移和 CLI 流程。
- Change-gate fixture 和 runner 测试覆盖 `.gitkeep` 分类。
- `pnpm test`、`pnpm typecheck`、`pnpm doc-sync`、`pnpm build` 和 `DAB_BIN="$PWD/dist/cli.js" node scripts/dab-check.mjs --strict` 通过。

## Related

- [0.2.3 Agent Notes 生命周期 spec](../../../../docs/superpowers/specs/2026-12-16-agent-notes-lifecycle-design.md)
- [0.2.2 notes pack](2026-12-16-agent-notes-pack.zh.md)
- [架构](../../../../docs/architecture.zh.md)
- [CLI](../../../../docs/user/cli.zh.md)
