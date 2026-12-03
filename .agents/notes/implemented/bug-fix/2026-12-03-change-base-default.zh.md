# Agent Note: Change gate base 默认值

Status: implemented

[English](2026-12-03-change-base-default.md) | 中文

## Problem

`dab init` 会把 `base: origin/main` 写入每个生成的 gate starter。没有 `origin/main` remote-tracking ref 的本地仓库、空的 git 仓库或非 git 目录，因此会得到一个立即以 `GATE change CONFIG` 和退出码 `2` 失败的同变更门禁。2026-12-03 adoption baseline 在每个本地 fixture 上复现了该问题。

## Decision

- 首次 starter 按以下顺序从实际 git ref 解析 change base：`origin/main`、`origin/master`、`origin/HEAD`、本地 `main`、本地 `master`，最后 `HEAD`。
- 如果目录不是 git 仓库、没有 commit 或没有可解析候选，写入 `change.mode: off`，而不是无法解析的 base。
- 为保持兼容，authored `change.base` 的 schema 默认值仍是 `origin/main`；只有生成的 starter 会解析并写入显式值。
- 永不改写已有 authored `.agents/gates.yaml`；该改动只影响首次 starter。
- 将缺少 git 或 git probe 失败视为“没有 base”，而不是 init 失败。DAB 不应要求 git 才能初始化。
- 在 `src/init/change-base.ts` 增加 resolver；生产调用方把结果传给 `planGateArtifacts` 和 `renderGateStarter`。

## Alternatives considered

**保留 `origin/main`，要求项目自行编辑。** 拒绝：新的本地仓库会在开发者还不了解 base 规则之前就得到失败门禁。

**把 schema 默认值改成 `main`。** 拒绝：本地分支名不固定，`main` 可能不存在；有 remote 的项目仍应使用 `origin/main`。

**把无法解析的默认值在运行时当作 SKIP。** 拒绝：显式配置的缺失 base 必须保持 `CONFIG`；只有生成的默认值改变。

**改写已有的 authored gate 配置。** 拒绝：authored `.agents/gates.yaml` 是权威，不能被静默修改。

## Consequences

- 新的本地 git 仓库使用真实的本地 base，同变更门禁可以运行。
- 非 git 和空仓库得到显式 `change.mode: off`；没有可比较的 change diff。
- 有 `origin/main` 的项目保持现有 remote base 行为。
- 已有生成物或 authored 配置中的错误 base 不会被迁移；必须有意识地编辑或重新生成。
- `resolveGateChangeBase` 会在项目根执行 git；失败会转换为“没有 base”，不会抛出。

## Verification

- Focused tests 覆盖无 remote 的本地 git、`origin/main`、空 git、非 git、`HEAD` fallback 和 init 集成。
- `pnpm test`、`pnpm typecheck`、`pnpm doc-sync`、`pnpm build` 和 `node scripts/dab-check.mjs --strict` 通过。
- 本地 smoke test 确认非 git init 写入 `change.mode: off` 且 gate 报告 SKIP；本地 `main` 仓库写入 `base: main`，change gate 正常运行而不是 CONFIG。
- 2026-12-03 adoption baseline 是复现记录。

## Related

- [0.2.1 real-project hardening spec](../../../../docs/superpowers/specs/2026-12-03-real-project-hardening-design.md)
- [0.2.1 real-project hardening plan](../../../../docs/superpowers/plans/2026-12-03-real-project-hardening.md)
- [Adoption baseline](../../../../docs/superpowers/plans/2026-12-03-adoption-baseline.md)
- [Project gates](../../../../docs/user/gates.zh.md)
