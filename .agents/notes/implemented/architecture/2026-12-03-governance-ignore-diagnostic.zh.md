# Agent Note: 治理路径 ignore 诊断

Status: implemented

[English](2026-12-03-governance-ignore-diagnostic.md) | 中文

## Problem

pilot 项目把 `.agents/gates.yaml`、`.agents/**`、`.github/**`、`dab.yaml` 和 `.gitignore` 加进 `change.ignore`，以消除 unclassified warning。gate 因此看不到自己的配置、CI 和 authored rules，却报告没有治理变更。

## Decision

- 在 change gate core 增加 `GOVERNANCE_CHANGE_PATHS` 和 `governanceIgnoredPaths()`。
- `dab detect` 报告 `change.governance-ignored`，当 authored `change.ignore` 隐藏治理路径时。
- `required` 产生 error；`check` 和 `advisory` 产生 warning；`--strict` 失败。生成的 source gate 使用 `detect --strict`，因此即使 change 维度本身非 strict，整体 gate 也会失败。
- `change.mode: off` 仍是显式豁免，不产生该诊断。
- self-governance skill 要求 agent 在 `change.paths` 中分类治理路径，而不是隐藏在 `change.ignore`。
- 生成的 build output、`.claude/**`、`node_modules/**` 和 lockfile 仍是合法 ignore，不属于治理路径。

## Alternatives considered

**允许自由 ignore 治理路径。** 拒绝：change gate 将无法保护自己的配置和 CI。

**自动移除 ignore 条目。** 拒绝：authored 配置是权威；DAB 应报告，不应静默改写。

**所有 mode 都只报告 warning。** 拒绝：看不见治理变更的 required gate 必须失败。

## Consequences

- 有意隐藏治理路径的项目必须移除条目，或接受显式 `change.mode: off` 豁免。
- `dab detect` 和 `dab-check` 会 fail loud，而不是报告干净的治理状态。
- 诊断只考虑 authored `change.ignore`；默认 ignore 列表仍是 DAB 拥有的默认值。
- 项目保留 `change.paths` 控制权，可以选择自己的分类。

## Verification

- 单元测试覆盖匹配和不匹配的治理 pattern。
- Detect 测试覆盖 required error、advisory warning 和 strict failure。
- 生成的 runner 由 source gate 间接覆盖，该 gate 运行 `dab detect --strict`。
- `pnpm test`、`pnpm typecheck`、`pnpm doc-sync` 和 `node scripts/dab-check.mjs --strict` 通过。

## Related

- [0.2.1 real-project hardening spec](../../../../docs/superpowers/specs/2026-12-03-real-project-hardening-design.md)
- [0.2.1 real-project hardening plan](../../../../docs/superpowers/plans/2026-12-03-real-project-hardening.md)
- [DAB version contract](../bug-fix/2026-12-03-dab-version-contract.zh.md)
- [Project gates](../../../../docs/user/gates.zh.md)
