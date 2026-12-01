# Agent Note: 任务证据记录器与 eval

Status: implemented

[English](2026-12-01-task-evidence.md) | 中文

## 问题

DAB 可以治理配置和实践，但单个开发任务仍没有可复现证据说明尝试了什么、如何验证、代价多少、是否越界。L3 evidence gate 需要先有记录器和 evaluator，才能测量真实任务运行。

## 决策

- DAB 保持控制面。`dab run --record` 启动项目提供的 harness；DAB 不运行模型，不实现 agent loop。
- 定义版本化 JSONL harness 事件契约：attempt、tool、permission、budget、intervention、evidence 和 run 内 revert/follow-up。
- 每个 task 在 `.dab/runs/<run-id>/worktree` 的 detached worktree 中运行，并在从 task base 创建的第二个 clean `verify-worktree` 中验证。protected 测试、helper、fixture、snapshot 和验证配置来自 base。
- `scope.protected` 内的任务变更会让 verification 变为 `untrusted`，run 为 incomplete，即使 verify 命令 exit 0。空 protected scope 是 `unknown`，永远不是 `recorded`。
- 在 verify setup 前先应用并 stage allowed 且非 protected 的任务变更。setup 在两个 worktree 中运行；setup 修改 tracked 文件或未被 ignore 的 untracked 文件会让 run incomplete。verify setup 同时比较 checkpoint 与 working tree 和 index，并把 checkpoint tree hash 写入环境指纹。DAB 从不安装依赖或 fetch。
- harness evidence 始终是 `source: harness`、`trust: self-reported`；其它组合是 validation failure。DAB 追加独立验证证据，并把 harness 自报的 scope violation 以 `source: harness` 合并到报告。
- `declaredVerificationDepth` 与实际 `verificationStatus` 分开；feature coverage 只使用 DAB 独立运行的 automated verification，不使用 harness 自报。
- `run.json` 使用 format version 2；旧记录以 `eval.run-version-unsupported` 失败，必须重新记录。
- `dab eval` 对每个 task 选择最新 run，不论状态，绝不回退到更旧的成功 run；比较 committed baseline；只有所有 task complete 时才写 baseline。
- `EvidenceReport` 是未来 PR 证据渲染的唯一派生事实源。DAB 不创建或修改 PR。
- Reference tasks 只验证契约；L3 evidence gate 仍需要真实 harness 在真实仓库任务上运行。

## 备选方案

**在 DAB 内运行模型。** 拒绝：DAB 会变成 harness，失去跨 harness 中立性。

**信任 harness stdout 和自报验证。** 拒绝：diff、verify 和 scope 必须独立检查。

**在 agent worktree 中验证。** 拒绝：agent 可以削弱测试、helper、fixture 或验证配置。

**最新 run 失败时回退到旧成功 run。** 拒绝：会隐藏回归和当前失败。

**自动写 baseline 和 PR 文本。** 拒绝：baseline 需要 review，PR 集成是 provider-specific。

## 后果

- 项目必须提供会发事件的 harness 和 authored suite；reference harness 只是契约 fixture。
- 缺失 budget、revert 或 follow-up 保持 `unknown`；post-delivery 结果不在 v0.2.0 范围。
- 超限事件流和 duplicate baseline task 会被拒绝，而不是当成空事件或 last-wins。
- protected test 变更和 setup 修改会阻止 `recorded`，这是刻意的严格性。
- 真实 L3 evidence 仍待真实任务运行和人工 review。
- PR evidence 仍是未来基于 `EvidenceReport` 的 renderer，不是第二套事实源。

## 验证

- `pnpm test`：包含 event、suite、recorder、eval 和 reference suite 测试。
- `pnpm typecheck`、`pnpm doc-sync`、strict Dogfood 和 `detect --strict` 通过。
- Reference suite 记录三个确定性任务，并生成完整的 baseline/eval 报告。
- Release 不宣称 L3 evidence gate 已通过。

## 相关

- [任务证据设计](../../../../docs/superpowers/specs/2026-11-30-v0.2.0-task-evidence-design.md)
- [任务证据计划](../../../../docs/superpowers/plans/2026-11-30-v0.2.0-task-evidence.md)
- [任务证据文档](../../../../docs/user/task-evidence.zh.md)
- [路线图](../../../../docs/roadmap.zh.md)
