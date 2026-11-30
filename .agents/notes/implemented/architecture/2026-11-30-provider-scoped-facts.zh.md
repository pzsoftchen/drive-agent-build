# Agent Note: Provider 作用域事实

Status: implemented

[English](2026-11-30-provider-scoped-facts.md) | 中文

## Problem

公共事实可以携带 Claude 专属 frontmatter，却会被投影到每个 target。reviewer agent 需要 `permissionMode: plan`，但公共模型无法说明该事实只适用于 Claude Code。neutral view 可以排除 provider 字段，但投影和状态路径没有适用性边界。

## Decision

- 每个 agent、skill 和 rule 可以声明 `providers`，它是 target provider 的非空子集。没有 `providers` 的事实是公共事实；有 `providers` 的事实只适用于列出的 target。
- Claude adapter 只投影 `providers` 包含 `claude-code` 的事实；被排除的事实会显示为 `not-applicable`，出现在 `detect` 状态中。
- `dab detect` 会在事实使用 provider 专属 frontmatter，但没有声明 `providers: [claude-code]` 时报告 warning：agent 为 `agent.provider-field`，skill 为 `skill.provider-field`。`--strict` 会因 warning 失败；修复方式是声明 `providers: [claude-code]`，或从公共事实中移除该字段。
- DAB 的 reviewer agent 声明 `providers: [claude-code]`，因为它使用 `permissionMode: plan`。
- 每个字段的 adapter overlay 仍是后续细化；第一层边界是事实级。

## Alternatives considered

**现在实现逐字段 adapter overlay。** 推迟：对 symlink 的公共文件做 provider 专属字段需要生成 per-fact 产物，会改变 native symlink 路径。事实级 `providers` 提供了显式边界，而不改变这一点。

**只警告，不过滤投影。** 拒绝：codex-only 事实仍会被投影到 Claude，并报告为 native。

**直接报 error，而不是 warning。** 拒绝：已有带 provider 字段的项目需要迁移路径；warning 加 `--strict` 是第一步提升。

**对 prose 做关键词 lint。** 拒绝：frontmatter 是结构化字段；schema 诊断比文本扫描更精确。

## Consequences

- Provider 专属事实变得显式，不再泄漏到其他 target 的投影或 neutral view。
- 一个事实对每个 target 是全有或全无。被多个 target 共享的字段需要公共分类，或未来的逐字段 overlay。
- Claude adapter 过滤投影并报告 `not-applicable` 状态；公共事实发现仍返回所有事实。
- 当 authored 事实被 scoped 到 Claude 之外时，adoption 不导入物理 `.claude` 条目；报告 `adoption.provider-scoped`，并保留条目供手动移除。
- providers 字段仍留在公共文件中，并随文件一起投影。如果某个 target 拒绝未知 frontmatter，就需要生成产物，这属于未来的 overlay 工作。
- 完整 Codex 和 DSH adapter 仍在 v0.4；`providers` 是它们将消费的声明。

## Verification

- `pnpm test`：74 个测试文件、1085 个测试通过。
- `pnpm typecheck`：无错误。
- `pnpm doc-sync`：无问题。
- `node dist/cli.js detect --strict`：`27/28 (96%)`，退出码 `0`；剩余 warning 是既有的非 strict CI gate 引用。
- `node dist/cli.js normalize --dry-run`：manifest 无变更。
- `git diff --check`：干净。

## Related

- [路线图](../../../../docs/roadmap.zh.md)
- [架构](../../../../docs/architecture.zh.md)
- [工程纪律](../../../../docs/concepts/engineering-discipline.zh.md)
