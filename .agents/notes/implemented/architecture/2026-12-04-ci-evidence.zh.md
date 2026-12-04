# Agent Note: CI 证据 trigger 和 next action

Status: implemented

[English](2026-12-04-ci-evidence.md) | 中文

## Problem

`geoclar-java` 和 `geoclar-portal` pilot 的 CI workflow 引用了 DAB，但有些只有 `workflow_dispatch`，有些完全没有 DAB。`dab detect` 把文本引用当作足够证据，所以项目可以在 PR/push 不运行 gate 的情况下报告 33/33。缺失 CI 时 checklist 也没有 next action。

## Decision

- 解析 GitHub workflow YAML，识别引用 `dab-check`、`@saydone/dab` 或 `dab detect` 的 job/step。
- 只有 `workflow_dispatch`、`workflow_call`、`schedule`、`workflow_run` 或其他非 push/PR trigger 的 DAB workflow 报告 `verification.ci-manual-only`；它是 warning，`--strict` 失败。
- DAB workflow 的 YAML 无法解析时报告 `verification.ci-unparseable`；它是 warning，`--strict` 失败。
- 没有 DAB 引用继续报告 `verification.ci-missing`。
- 两者提供相同 next action：把 `node scripts/dab-check.mjs --strict` 加入 CI。
- `push`、`pull_request` 和 `merge_group` trigger 通过。
- 非 GitHub CI provider 继续按引用 provider-neutral 接受；DAB 不生成 CI 文件。

## Alternatives considered

**任何 DAB 文本引用都算已接线。** 拒绝：manual-only 和缺失 gate 的 workflow 会产生假绿证据。

**只 warning，永不 strict 失败。** 拒绝：gate 的目的就是发现不可复现的 CI 证据；manual-only 不是自动证据。

**生成 GitHub workflow。** 拒绝：CI 所有权仍归项目。

## Consequences

- manual-only CI 项目会得到可见 warning，并在 strict 下失败，直到加入自动 trigger。
- 没有 DAB 接线的项目会得到可执行 next action，而不是无解释 warning。
- 其他 CI provider 保持现有 provider-neutral 行为。
- YAML 解析失败报告 `verification.ci-unparseable`，不会被静默当作 automated。

## Verification

- Detect 测试覆盖 manual-only、schedule-only、unparseable、push、pull_request、merge_group、`.yaml` 和 missing CI。
- `nextActions` 包含 CI 修复动作，checklist 行也带 next。
- `pnpm test`、`pnpm typecheck`、`pnpm doc-sync`、`pnpm build` 和 `node scripts/dab-check.mjs --strict` 通过。

## Related

- [0.2.1 real-project hardening spec](../../../../docs/superpowers/specs/2026-12-03-real-project-hardening-design.md)
- [0.2.1 real-project hardening plan](../../../../docs/superpowers/plans/2026-12-03-real-project-hardening.md)
- [Governance change integrity](2026-12-04-governance-integrity.zh.md)
- [Project gates](../../../../docs/user/gates.zh.md)
