# Agent Note: Adoption source tracking

Status: implemented

[English](2026-12-03-adoption-source-tracking.md) | 中文

## Problem

pilot 创建的 authored DAB source 全部未跟踪。`dab detect` 报告配置健康，但干净的 CI checkout 没有 `AGENTS.md`、`dab.yaml`、`.agents/` 或 DAB workflow。本地结果无法复现。

## Decision

- project-scope `dab detect` 检查 authored DAB source 是否被跟踪：`AGENTS.md`、`dab.yaml`、`.gitignore`、`docs/AGENTS.md`、`docs/architecture.md`、`.agents/**`，以及引用 DAB 的 `.github/workflows/` 文件。
- 源路径未跟踪或被 gitignore 时报告 `adoption.source-untracked`，包含路径和 `untracked`/`ignored` 原因。该诊断是 warning，并让 `--strict` 失败。
- 非 git 项目报告 `adoption.git-unavailable` info；DAB 不伪造已跟踪状态。
- 不检查生成的 `.claude/**` 和 `.dab/**`。
- DAB 从不 commit、stage 或删除 source。

## Alternatives considered

**让项目自己记得提交 DAB 文件。** 拒绝：pilot 已经展示了这个失败模式；CI 证据必须能从仓库复现。

**把非 git 项目当成未跟踪。** 拒绝：这是虚假声明；项目可能有意只在本机运行。

**自动 commit 或 stage source。** 拒绝：DAB 不拥有项目 git 状态。

## Consequences

- 新初始化项目在 DAB source 提交前不会通过 `--strict`。
- 当本地文件会在干净 checkout 中缺失时，CI source gate 会失败。
- 生成路径不在检查范围内，因此 `.claude/` 和 `.dab/` 不会造成噪声。
- warning 可操作，并包含精确路径和原因。

## Verification

- 单元测试覆盖非 git info、已跟踪 source、未跟踪 source、ignored source、DAB workflow 和生成路径。
- `dab detect` 只在 project scope 接线该检查。
- `pnpm test`、`pnpm typecheck`、`pnpm doc-sync` 和 `node scripts/dab-check.mjs --strict` 通过。

## Related

- [0.2.1 real-project hardening spec](../../../../docs/superpowers/specs/2026-12-03-real-project-hardening-design.md)
- [0.2.1 real-project hardening plan](../../../../docs/superpowers/plans/2026-12-03-real-project-hardening.md)
- [Governance ignore diagnostic](2026-12-03-governance-ignore-diagnostic.zh.md)
- [Project gates](../../../../docs/user/gates.zh.md)
