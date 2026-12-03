# Agent Note: 0.2.1 治理收尾

Status: implemented

[English](2026-12-03-governance-wrapup.md) | 中文

## 问题

`v0.2.0` 已交付任务证据记录器和 Agent 自我治理指引，但仓库边界还没有真正收口：

- `main` 没有 branch protection，required checks 和 pull request 只是建议。
- roadmap 仍把 v0.2 描述成 implemented/pending，没有记录已发布的 `v0.2.0` 和仍待完成的 L3 evidence gate。
- `agentActions` 的审批只有单元覆盖，没有 initialized gate-config normalize 的命令级检查。
- run-record format v2 的迁移规则不够显眼。

## 决策

- 为 `main` 设置必需 pull request 和 `verify` 检查；禁止 force push 和删除。当前 required approving review 数保持 0（当前是单账号设置）；有第二个 reviewer 时改为 1。Branch protection 是 GitHub 托管配置，不是 DAB 生成产物。
- 在 roadmap 中记录 `v0.2.0` 已发布，同时保持 L3 evidence gate pending。把 `v0.2.1` 准备成只做治理的 patch，不新增 CLI、schema 或 runtime 能力。
- 为 initialized 项目缺失 `.agents/gates.yaml` 的 normalize 增加命令级审批覆盖。
- 记录旧 `run.json` 会以 `eval.run-version-unsupported` 失败，不自动迁移，必须重新记录，不能手改版本号。
- 项目 CI 仍归项目所有；项目必须在自己的 branch protection 中要求自己的 `dab-check` runner。

## 备选方案

**只依赖 self-governance skill。** 拒绝：指导不是执行边界；受保护分支和 required checks 才是。

**把 branch protection 当作人工约定。** 拒绝：v0.2.0 的 CI 证据可以被直接 push 绕过。

**自动迁移 v1 run record。** 拒绝：v2 新增的 feature、diagnostic 和 evidence 字段无法安全推断；重新跑真实任务才是证据。

**新增治理状态 CLI command。** 拒绝：detect 已提供 `agentActions`；新增命令只增加表面，不增加执行行为。

## 影响

- 贡献者必须使用 pull request，并等待 `verify` 通过后才能合入 `main`。
- 仓库所有者不能使用 admin bypass；修改该设置是显式仓库操作，不是编辑 DAB 文件。
- 当前保护执行的是 PR + CI，不是独立 approval；双人仓库应把 review 数改为 1。
- `v0.2.1` 是治理 patch；L3 evidence gate 仍需真实 harness 运行和人工 review。
- 项目仍自行管理 CI 和 branch protection；DAB 不生成二者。

## 验证

- 通过 `gh api repos/pzsoftchen/drive-agent-build/branches/main/protection` 检查 branch protection。
- `pnpm test`：82 files / 1200 tests 通过。
- `pnpm typecheck` 通过。
- `pnpm doc-sync` 通过。
- `node scripts/dab-check.mjs --strict` 以 30/30 通过。

## 相关

- [Agent 自我治理](../architecture/2026-12-01-agent-self-governance.zh.md)
- [任务证据](../architecture/2026-12-01-task-evidence.zh.md)
- [发布流程](../../../../docs/development.zh.md)
- [路线图](../../../../docs/roadmap.zh.md)
