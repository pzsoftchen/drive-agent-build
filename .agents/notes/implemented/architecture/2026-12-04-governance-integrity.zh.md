# Agent Note: 治理变更完整性

Status: implemented

[English](2026-12-04-governance-integrity.md) | 中文

## Problem

pilot 项目可以把 `.agents/gates.yaml`、`.github/**` 和 `.gitignore` 等治理文件放进 `change.paths.notes`。change gate 因此通过，但这些变化没有进入 tests/docs 检查。默认 ignore 还隐藏了 `dab.yaml` 和 gate scripts，使部分治理变化完全消失。

## Decision

- 生成的 gate starter 把治理配置路径放入 `change.paths.code`：`.agents/**`、`.github/**`、`.gitignore`、`dab.yaml`、`scripts/dab-check.mjs` 和 `scripts/dab-gates.json`。自 [Starter change paths 与 runner Node 预检](../bug-fix/2026-12-28-starter-paths-and-runner-preflight.zh.md) 起，starter 列表还包含默认 code glob 以及 `**/package.json` / `**/manifest.json`。
- `.agents/notes/**` 仍是决策内容，保持在 `notes`。
- 只命中 `change.paths.notes` 的治理配置报告 `change.governance-unchecked`。`required` 是 error；`check`/`advisory` 是 warning；`--strict` 失败。
- `DEFAULT_CHANGE_IGNORE` 不再隐藏 `dab.yaml`、gate scripts 或受管 authoring-skill gate 路径。生成 `.claude/**`、build 输出、依赖和 lockfile 仍可 ignore。
- `change.ignore` 仍优先；项目可以显式 ignore 治理文件，但 `change.governance-ignored` 仍会显示。

## Alternatives considered

**把分类完全交给项目。** 拒绝：每个新项目都会从 unclassified 治理变化开始，并被鼓励用 notes 消除它。

**把 notes 当作 tests/docs 检查。** 拒绝：决策记录和治理配置的 review 语义不同；notes 有意不进入 code 检查。

**继续默认 ignore DAB 配置。** 拒绝：治理变化会对 change gate 不可见。

## Consequences

- 新项目默认把 DAB 治理路径分类到 `code`。
- 治理 notes 保持轻量，而治理配置需要 tests/docs。
- 有意使用 notes-only 治理的项目会收到诊断，而不是静默通过。
- 现有 authored 配置不会被改写；项目需要移动自己的路径。

## Verification

- Core 测试覆盖 governance ignore/unchecked 路径匹配和默认 ignore 行为。
- Starter 测试断言 `change.paths.code` 包含治理路径。
- Detect 测试覆盖 notes-only warning/error 和 strict failure。
- `pnpm test`、`pnpm typecheck`、`pnpm doc-sync`、`pnpm build` 和 `node scripts/dab-check.mjs --strict` 通过。

## Related

- [0.2.1 real-project hardening spec](../../../../docs/superpowers/specs/2026-12-03-real-project-hardening-design.md)
- [0.2.1 real-project hardening plan](../../../../docs/superpowers/plans/2026-12-03-real-project-hardening.md)
- [Governance ignore diagnostic](2026-12-03-governance-ignore-diagnostic.zh.md)
- [Gate 命令与结果模型](2026-12-03-gate-command-model.zh.md)
