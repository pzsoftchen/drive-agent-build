# Agent Note: Adoption 正确性和可行动性

Status: implemented

[English](2026-12-04-adoption-correctness.md) | 中文

## Problem

pilot 项目暴露了两个首次 adoption 问题：

- `adoption.source-untracked` 每个文件产生一条 warning，没有可执行的 next；项目可以出现 12 条 warning，但 `nextActions` 为空。
- uninitialized `normalize --dry-run` 返回成功，apply 却被未管理的 `.claude/settings.json` 阻断；minimal adoption 生成的 AGENTS.md 还引用了 full-profile 才存在的 rules 和 skills。

## Decision

- 按 source root 聚合 `adoption.source-untracked`。`Diagnostic.details` 包含 `sourceRoot` 和 `paths: [{ path, state }]`，message 只保留摘要。
- 聚合 warning 只有一个 next action：review/commit DAB authored source。`--strict` 仍然失败。
- 不可读的 `.agents` 目录报告 `adoption.source-unreadable`；git 错误/超时报告 `adoption.git-error`，不会被推断为 untracked。tracked 表示 committed `HEAD`，不是仅 staged。
- uninitialized/partial `normalize --dry-run` 预检已有的未管理 `.claude/settings.json`，并报告与 apply 相同的 `claude-settings.unmanaged` blocking diagnostic。
- minimal adoption 使用简化 AGENTS 模板，不引用 `feature-delivery`、full-profile rules 或它没有创建的 authoring skills。完整 `dab init` 保留完整模板。如果已有 settings 与该次 adoption 将生成的 settings 字节相同，即使 manifest 记录缺失也视为可接受。
- AGENTS.md 链接到 `.claude/` authored path 时报告 `instructions.generated-reference`（warning，非 strict），提示改用 `.agents/`。

## Alternatives considered

**保留每个文件一条 warning。** 拒绝：warning 洪泛会掩盖 commands/CI 问题，并让 `nextActions` 失去作用。

**只修 dry-run 的 apply 行为。** 拒绝：预览成功、apply 阻断是信任失败。

**minimal adoption 创建所有 full-profile 文件。** 拒绝：minimal adoption 有意避免完整 skeleton；模板必须匹配实际创建内容。

**阻断所有 `.claude/` 链接。** 拒绝：已有 symlink 引用可能有效；让 generated path 的选择可见，但不要破坏项目。

## Consequences

- Adoption 报告一条带 structured paths 和明确修复动作的 source-tracking warning。
- dry-run 与 apply 对已有 settings 冲突给出一致结果。
- minimal AGENTS 不再包含死引用。
- generated-path 引用可见且非 strict。
- 已有 authored AGENTS 不会被自动改写。

## Verification

- Adoption source 测试覆盖聚合、details、tracked/non-git 无 warning。
- Normalize 测试覆盖 uninitialized dry-run/apply settings parity。
- Minimal source 测试断言没有 full-profile 引用。
- Detect 测试覆盖 generated-path reference warning。
- `pnpm test`、`pnpm typecheck`、`pnpm doc-sync`、`pnpm build` 和 `node scripts/dab-check.mjs --strict` 通过。

## Related

- [0.2.1 real-project hardening spec](../../../../docs/superpowers/specs/2026-12-03-real-project-hardening-design.md)
- [0.2.1 real-project hardening plan](../../../../docs/superpowers/plans/2026-12-03-real-project-hardening.md)
- [Governance change integrity](2026-12-04-governance-integrity.zh.md)
- [CI evidence](2026-12-04-ci-evidence.zh.md)
