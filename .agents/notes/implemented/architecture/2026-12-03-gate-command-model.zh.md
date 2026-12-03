# Agent Note: Gate 命令与结果模型

Status: implemented

[English](2026-12-03-gate-command-model.md) | 中文

## Problem

移动项目需要在同一个 gate 维度配置 iOS 和 Android 命令，但 gate schema 每个维度只接受一条命令。runner 还会把 check/advisory warning 合并成最终 `PASS`，掩盖了干净 gate 和非强制失败 gate 的区别。

## Decision

- `code.commands.<dimension>.command` 接受字符串、非空字符串数组或 `null`。单命令和 `xcodebuild` 条目保持兼容。
- 数组按顺序执行，失败不会短路。每条命令保留 `test[0]` 等稳定名称。
- `timeoutMs` 是维度总预算。预算耗尽时，当前命令报告 `TIMEOUT`，剩余命令报告 `SKIP`，message 为 `timeout budget exhausted`。
- runner 暴露 `PASS`、`WARN`、`FAIL`、`TIMEOUT`、`SKIP`、`CONFIG` 和 `ERROR`。`TIMEOUT` 像 `FAIL` 一样失败；`CONFIG`/`ERROR` 保持 exit `2`。
- 人类顶层结果区分 `PASS`、`PASS (warnings)`、`FAIL` 和 `SKIP`。JSON 增加 `status`、每个 gate 的 `mode`、`enforced` 和 `warnings`；`enforced` 遵循 required 或 strict。
- 单命令保持一条结果。数组为每条命令产生一条结果；顶层状态聚合它们。

## Alternatives considered

**保留单命令和项目 wrapper 脚本。** 拒绝：它隐藏哪个平台失败，并迫使每个项目写聚合器。

**数组第一条失败后 fail fast。** 拒绝：看到每个平台的结果正是支持数组的原因。

**把 warning 当成 PASS。** 拒绝：它让非强制失败看起来像干净 gate。

**为每个平台增加新 gate 命令名。** 拒绝：命令名是封闭维度集合；平台选择属于项目的命令。

## Consequences

- 多平台项目可以在同一维度配置两个平台。
- 长数组需要项目自己负责预算；`timeoutMs` 是总预算，不是每条命令的预算。
- 现有单命令 JSON 增加 additive 字段；旧字段保留。
- check/advisory warning 现在产生 `PASS (warnings)`，仍 exit `0`，除非 `--strict`。
- `CONFIG` 和 `ERROR` 不会因 mode 降级。

## Verification

- Model 测试覆盖数组、空数组和非正 timeout。
- Runner 测试覆盖所有命令执行、稳定名称、timeout/skip 行为和顶层 warning 语义。
- Detect 测试报告多命令数量。
- `pnpm test`、`pnpm typecheck`、`pnpm doc-sync` 和 `node scripts/dab-check.mjs --strict` 通过。

## Related

- [0.2.1 real-project hardening spec](../../../../docs/superpowers/specs/2026-12-03-real-project-hardening-design.md)
- [0.2.1 real-project hardening plan](../../../../docs/superpowers/plans/2026-12-03-real-project-hardening.md)
- [Governance ignore diagnostic](2026-12-03-governance-ignore-diagnostic.zh.md)
- [Project gates](../../../../docs/user/gates.zh.md)
