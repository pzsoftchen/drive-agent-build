# Agent Note: Agent Notes 指南优先于通用 docs glob

Status: implemented

[English](2026-12-16-note-guides-change-gate-precedence.md) | 中文

## Problem

0.2.3 的 dot-aware glob matcher 让 `**/README*` 和 `**/AGENTS.md` 等通用 docs pattern 可以匹配隐藏路径段。由于分类先检查 docs 再检查 notes，`.agents/notes/README.md`、`.agents/notes/AGENTS.md` 和 lifecycle 指南被归为 docs 而不是 notes，产生错误的 change-gate 分组和检查结果。

## Decision

- 按 `ignore → tests → notes → docs → code → other` 顺序分类：tests 优先于所有非 ignore 分组，notes 优先于通用 docs glob。
- 在 `src/core/change-gate.ts` 和 `src/init/gate-runner-template.ts` 的 generated runner 模板中应用相同顺序；重新生成 `scripts/dab-check.mjs` 时使用 `dab normalize`。
- 扩展共享 change-gate fixture 加入 Agent Notes 指南路径，使 core 和 generated runner 行为一起被验证。

## Alternatives considered

**收窄默认 docs glob。** 拒绝：自定义 notes pattern 和其他 docs/notes 重叠仍会触发优先级问题，而任意深度的 README 和 AGENTS glob 对正常文档是预期行为。

**只修 generated runner。** 拒绝：core 与 generated runner 会分叉，共享 fixture 也无法强制统一行为。

## Consequences

- `.agents/notes/README.md`、`.agents/notes/AGENTS.md` 和 lifecycle 指南归类为 notes；普通 README 和 AGENTS 文件仍归类为 docs。
- 未修改的 0.2.3 generated runner 会通过 `dab normalize` 获得修正版；被修改、无版本或更新的 runner 仍保留并告警。

## Verification

- 共享 change-gate fixture 覆盖 Agent Notes 指南与通用 docs glob 的冲突，并同时运行 core 分类和 generated runner 测试。
- `pnpm test`、`pnpm typecheck`、`pnpm doc-sync` 和 `node scripts/dab-check.mjs --strict` 通过。

## Related

- [项目门禁](../../../../docs/user/gates.zh.md)
- [G9 change gate](../architecture/2026-11-28-g9-change-gate.zh.md)
- [Agent Notes lifecycle](../architecture/2026-12-16-agent-notes-lifecycle.zh.md)
