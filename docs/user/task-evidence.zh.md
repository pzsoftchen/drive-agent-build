[English](task-evidence.md) | 中文

# 任务证据

DAB v0.2.0 一次记录一个开发任务的证据。它是控制面记录器，不是 agent runtime：项目提供 harness command，DAB 校验事件，并独立记录 setup、diff、验证、范围和 feature coverage。

## 命令

```bash
dab run --record --suite reference --task add-command
dab eval --suite reference
dab eval --suite reference --compare baseline
dab eval --suite reference --write-baseline
```

`dab run` 仅支持 project scope。它在 `.dab/runs/<run-id>/` 下创建独立的 task worktree 和验证 worktree，不修改当前工作树。运行目录被 gitignore，并保留以供检查。

`dab eval` 读取每个 task 的最新 run，绝不会从较新的失败/incomplete run 回退到较旧的成功 run。`complete` 需要 recorded run、独立验证通过、无 scope violation、无 protected change，且 feature coverage 完整。`recorded` 本身不等于 accepted。

## Suite

Authored suite 位于 `evals/suites/<id>.yaml`。task 定义：

- prompt、base ref 和可选 setup 命令；
- 用户视角 feature map、paths、verify 引用和 evidence 类型；
- allowed 和 protected scope；
- 至少一个 automated verify command；
- timeout。

suite、prompt 和 harness entrypoint 必须存在于 task base。verify 在从 base 创建的 clean verification worktree 中运行；protected 测试、helper、fixture、snapshot 和验证配置来自 base。`scope.allowed` 外或 `scope.protected` 内的任务变更会被记录，但不能产生可信的 `recorded` 验证。

## Harness 事件

harness 将 JSONL 写入 `DAB_EVENTS_FILE`。DAB 校验：

- attempt start/end 和唯一 attempt id；
- tool 活动和权限决策；
- 生成/验证 budget；
- intervention、evidence hash 和 scope report；
- run 内 revert/follow-up 事件。

缺失的 budget、revert 或 follow-up 是 `unknown`，不是 0。默认不保存原始 prompt、工具输入/输出和模型文本。evidence path 必须位于 task worktree 或 run 目录内。

## Baseline 与 PR 证据

`evals/baselines/<suite>.json` 是提交的文件，由 `--compare baseline` 比较。`--write-baseline` 只在所有 task 都 complete 时写入，且从不提交。`--compare` 与 `--write-baseline` 同时使用时必须已有 baseline。

未来 PR 模板的唯一派生事实源是 `EvidenceReport`，它由 `run.json`、events、evidence、verification logs 和 baseline 数据构建。未来的 Markdown renderer 必须使用该报告，不能重新计算指标。DAB 不创建或修改 pull request。

## Reference suite 与 L3 状态

DAB 测试 fixture 中的 `evals/suites/reference.yaml` 使用三个确定性 task 和 reference harness 验证记录器与 evaluator。这些运行只验证契约。L3 evidence gate 仍需要真实 harness 在真实仓库任务上运行并由人评审；v0.2.0 不宣称 L3 已通过。

## 相关

- [项目门禁](gates.zh.md)
- [Claude Code 集成](claude-code.zh.md)
- [架构](../architecture.zh.md)
- [路线图](../roadmap.zh.md)
