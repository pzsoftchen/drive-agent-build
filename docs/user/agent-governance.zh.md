[English](agent-governance.md) | 中文

# Agent 自我治理

DAB 提供受管的 `dab-self-governance` skill，让 coding agent 可以安装、修复和检查 DAB，而不需要 developer 记住具体命令。该 skill 是指导；项目规则、gates、CI 和人工审批仍然承担强制执行职责。

## Bootstrap

对已有项目，只需给 Agent 一条指令：

> 使用 `npx @saydone/dab@0.2.4 detect --json`，并遵循本仓库的 `dab-self-governance` skill。先检测 DAB 版本：如果当前 DAB 落后于 `dab.yaml.generated.dabVersion` 或 `0.2.4`，先更新 DAB；如果项目的生成版本落后于当前 DAB，先用 `dab normalize` 更新项目。首次采纳前用 `normalize --dry-run --json` 预览，并在策略、baseline、破坏性操作或 publish/merge 变更前停下来等待审批。

Agent 随后执行：

1. 对照 `dab.yaml.generated.dabVersion` 和固定版本 `0.2.4` 检测 DAB 版本；如果 DAB 落后先更新 DAB，如果生成版本落后则按审批规则用 `dab normalize` 更新项目。
2. 运行 `npx @saydone/dab@0.2.4 detect --json`，读取 `phase`、`checklist`、`nextActions` 和 `agentActions`。
3. 当 phase 为 `uninitialized` 或 `partial` 时，用 `npx @saydone/dab@0.2.4 normalize --dry-run --json` 预览采纳。
4. 汇总 created、imported、updated、skipped、backed-up 路径以及所有冲突。
5. 请 developer 批准第一次会产生写入的采纳。
6. 用 `npx @saydone/dab@0.2.4 normalize --json` 应用，再用 `npx @saydone/dab@0.2.4 detect --strict` 验证。

首次采纳获批后，只刷新受管 skills 或 documentation 的日常 normalize 可以继续执行，无需再次批准；其他受管产物、策略或 gate 变更仍需要审批。若会触碰未管理/冲突路径，必须停下来。

对于全新的空项目，由 developer 决定是否使用完整的 `dab init` 配置。Agent 不猜测应该用 `init` 还是 `normalize`。

采纳完成后，DAB 会安装并投影 `dab-self-governance` skill，后续会话无需再次 bootstrap。

## Agent 工作流

- 在 `detect` 前检测 DAB 版本：如果当前 DAB 落后于 `dab.yaml.generated.dabVersion` 或固定版本 `0.2.4`，先更新 DAB；如果项目的生成版本落后，则按审批规则用 `dab normalize` 更新。
- 修改前运行 `dab detect --json`；它是只读命令，报告当前 phase、`nextActions` 和结构化 `agentActions`，包含 `command`、`mutating`、`requiresApproval` 和可选的 `blocked` 元数据。
- 只修改 `AGENTS.md` 和 `.agents/`；绝不手改生成的 `.claude/`。
- 漂移通过修改 authored source 并运行 `dab normalize` 修复，不能直接修改生成输出。
- 在 `.agents/notes/{lifecycle}/{class}/` 中使用 notes 指南和 `dab-decision-notes` 维护持久决策；绝不编辑 `archived/` 或 `archived/manifest.json`。归档使用 `dab-archive-agent-notes` 和 `dab notes archive`，note 变更后运行 `dab notes verify`。
- 安装并启用 `superpowers` 插件时，非平凡工作使用其 brainstorming、plan-writing、execution、TDD 和 review 工作流；DAB 仍是 authored 配置、gates、Agent Notes 和 archive 的 source of truth。
- 交接前运行项目测试、配置的 gates 和 `dab detect --strict`。
- 报告命令、退出码、diagnostics 和剩余 warning。命令通过才是证据，摘要不是证据。
- 无法追溯到 authored source 的 diagnostic 必须停下来报告，不得隐藏或做推测性的策略修改。

## 人工审批边界

Developer 仍然负责策略、验收和外部副作用。Agent 在执行以下操作前必须停下来请求批准：

- 首次采纳或 import，或会覆盖未管理/冲突路径、改变策略的 `normalize`；
- 修改 profile、gates、protected paths、allowlists、文档语言或 CI 策略；
- 删除或覆盖未管理文件、冲突或 `.dab/backups/`；
- 写入或更新 `evals/baselines/`、接受任务结果或宣称 evidence gate 已通过；
- 通过 `dab run` 运行项目 harness，或执行昂贵、依赖网络的任务；
- publish、tag、push、合并 PR、修改凭据或处理 secrets。

## 与任务证据的边界

`dab run` 和 `dab eval` 与日常配置治理分开。Agent 可以运行只读检查，但不能写 baseline，也不能宣布任务已接受。baseline 变更和验收证据需要 developer review。

该 skill 本身不是强制执行机制。项目仍通过 CI、branch protection、hooks、code review 和配置的 gates 强制执行治理。

## 相关

- [CLI](cli.zh.md)
- [项目门禁](gates.zh.md)
- [任务证据](task-evidence.zh.md)
- [Claude Code 集成](claude-code.zh.md)
