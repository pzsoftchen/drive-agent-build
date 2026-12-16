# Agent Note: Agent 自我治理指南

Status: implemented

[English](2026-12-01-agent-self-governance.md) | 中文

## 问题

DAB 要求 developer 记住 detect、normalize 和 gate 检查的命令细节。Coding agent 可能修改生成文件或绕过策略，因为没有已安装、带版本的指南告诉它们应运行哪些命令以及何时请求批准。

## 决策

- 从 `dab-self-governance` 发布受管 skill，源文件为 `skills/dab-self-governance/SKILL.md`；通过现有 managed-skill 路径安装和投影。
- Bootstrap 留在 DAB 外部：developer 给 Agent 一条指令，要求运行 `npx @saydone/dab detect --json` 并遵循 skill。
- 日常流程定义为 detect、预览 normalize、首次采纳请求批准、应用 normalize，然后运行项目测试和 `detect --strict`。
- 明确 authored/generated 边界：编辑 `AGENTS.md` 和 `.agents/`，绝不修改生成的 `.claude/`。
- 将 Agent Notes 纳入治理工作流：活跃记录使用 `dab-decision-notes`，冻结归档使用 `dab-archive-agent-notes` 和 `dab notes archive`，校验使用 `dab notes verify`。
- 保留人工审批边界：首次采纳、策略变更、破坏性操作、baseline、任务验收、发布、合并和 secrets。
- `agentActions` 是新增到 `dab detect --json` 的结构化视图，包含 `command`、`skill`/`edit`/`manual` 类型、`mutating`、`requiresApproval` 和可选的 `blocked`；保留人类可读的 `nextActions`。
- 不新增 CLI 命令。

## 备选方案

**只把指南放在 README。** 拒绝：Agent 安装后不会主动发现 README，而且指南会与已安装的 DAB 版本漂移。

**新增 `dab agent` 命令。** 拒绝：增加命令面但不增加行为；现有 `detect` 和 `normalize` 已提供所需动作。

**让 Agent 自动应用首次采纳。** 拒绝：采纳会创建和导入文件，并改变策略相邻状态；第一次写入必须由人批准。

**把 skill 当作强制执行。** 拒绝：skill 只是指导。CI、hooks、gates、branch protection 和 review 仍是强制执行层。

## 后果

- 每个已初始化的 DAB 项目会多一个受管 skill；现有 managed-skill 计数和投影各增加一项。
- Developer 可以用一条指令 bootstrap Agent，同时保留策略和验收权。
- DAB 仓库通过自己的 managed-skill 安装 dogfood 该 skill。
- `dab detect --json` 暴露机器可读的动作计划，同时保留人类可读的 `nextActions` 契约。

## 验证

- `pnpm test`：覆盖 canonical template、managed-skill 规划、normalize adoption/convergence、detect `agentActions` 和文档测试。
- `pnpm typecheck`、`pnpm doc-sync` 和 `node scripts/dab-check.mjs --strict` 在 `node dist/cli.js normalize` 安装 skill 后通过。
- DAB 自己的 `.agents/skills/dab-self-governance/SKILL.md` 和 `.claude/skills/dab-self-governance` 由 DAB 生成，不是手写。

## 相关

- [Agent 自我治理文档](../../../../docs/user/agent-governance.zh.md)
- [Managed skills note](2026-11-24-managed-skills.zh.md)
- [任务证据 note](2026-12-01-task-evidence.zh.md)
