# 实现计划

Spec 批准后在此编写实现计划。

## 计划系列

- [跨 Harness 对齐基础](2026-11-17-cross-harness-foundation.md)：已实现。Foundation 和 Claude target 已交付；Codex、DSH 和 global settings 属于后续计划。
- [Target Adapter Contract](2026-11-17-adapter-contract.md)：计划已编写并补充 2026-11-18 发布前缺口；完整执行推迟到 Codex adapter 计划。
- [Detect Checklist 与 Normalize Adoption](2026-11-23-detect-normalize-adoption.md)：设计已批准，计划已实现（detect checklist、normalize adoption/import、global 规则和文档）。
- [Practice Layer](2026-11-23-practice-layer.md)：设计已批准，计划已实现（generic profile、单语 docs、authoring skills、共享 planner、detect/normalize 和文档）。
- [Managed Skills Pack](2026-11-24-managed-skills.md)：设计已批准，计划已实现（`skills/` 模板、hash marker、managed update、apply-time revalidation 和 0.1.2 发布准备）。
- [G1 Gate](2026-11-25-g1-gate.md)：设计已批准，计划已实现并随 `0.1.3` 发布（stable runner、gate snapshot、Java/iOS/Android 检测、init/normalize/detect、文档和 dogfood）。
- [G9 同变更门禁](2026-11-28-g9-change-gate.md)：设计已批准，计划已实现（change schema、diff 分类、runner、detect、文档和 dogfood）；随 `0.1.4` 发布。
- [0.1.5 门禁加固](2026-11-30-0.1.5-gate-hardening.md)：设计已批准，计划已实现并随 `0.1.5` 发布。
- [v0.2.0 任务证据](2026-11-30-v0.2.0-task-evidence.md)：设计已批准，计划已实现（harness 事件契约、隔离 run、eval/baseline 和 reference tasks）；L3 evidence gate 仍 pending。
- [0.2.1 真实项目加固](2026-12-03-real-project-hardening.md)：spec 草案；plan 待 spec 批准。基于真实项目 pilot 的 DAB 版本契约、治理 ignored、多平台 gate、adoption 未跟踪和 gate 结果语义。
- [0.2.3 Agent Notes 完整生命周期与归档冻结](2026-12-16-agent-notes-lifecycle.md)：已实现，已随 0.2.3 发布（完整 lifecycle、supersession、archive manifest/冻结、dab notes 命令和迁移）。
- [0.2.1 adoption baseline](2026-12-03-adoption-baseline.md)：2026-12-03 本地矩阵 baseline 结果；含 TODO/strict、change base、existing .claude 和 pilot-copy 发现。
- Codex adapter：待 adapter contract 实现后编写。
- DSH adapter：待 Codex adapter 完成后编写。
- Global settings adoption/merge：待 spec 的 open question 解决后编写。
