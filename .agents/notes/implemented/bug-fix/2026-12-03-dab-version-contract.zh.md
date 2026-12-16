# Agent Note: DAB 版本契约

Status: implemented

[English](2026-12-03-dab-version-contract.md) | 中文

## Problem

真实项目 pilot 用本机 npm link 的 0.2.1 二进制生成 DAB 产物，而 npm 上最新发布仍是 0.2.0。本地 `detect` 报告 22/22，已发布二进制只报告 15/22 且只是非 strict warning；项目 CI 还安装了未发布的 0.2.1 包。项目可以在本地通过，但干净 checkout 无法复现。

## Decision

- `dab init` 和 `dab normalize` 把运行中的 DAB 版本写入 `dab.yaml.generated.dabVersion`。
- `dab detect` 报告缺失版本、运行版本更旧或运行版本更新。普通模式是 warning，`--strict` 下失败。
- `dab normalize` 在运行 DAB 比记录版本更旧时拒绝降级；更新的 DAB 允许升级生成物，过期的 gate snapshot 由 normalize 刷新，不当作独立冲突。
- 生成的 `scripts/dab-check.mjs` 依次解析 `DAB_BIN`、项目本地 `node_modules/.bin/dab`、固定版本的 `npx --no-install @saydone/dab@<generated.dabVersion>`。它不使用裸 `dab`（位于 `PATH`），不从网络安装，缺失或版本不匹配时报告 `CONFIG`。
- self-governance skill 和用户文档使用固定 DAB 版本或 `DAB_BIN`；指令会先检测可用 DAB 版本，在落后于 `dab.yaml.generated.dabVersion` 或固定版本时先更新 DAB。无版本 `npx` 不再是受支持的 CI 或 skill 指令。
- gate snapshot 的 `generated.dabVersion` 仍是生成物版本。manifest 版本是权威；过期 snapshot 由 normalize 修复，而不是拒绝。

## Alternatives considered

**只靠文档固定版本。** 拒绝：pilot 已经证明 agent 会静默使用 link 的 binary 和不同的发布版本。

**把 gate snapshot 和 manifest 当成硬冲突。** 拒绝：过期 snapshot 是正常的升级输入；阻断它会让 `dab normalize` 无法修复项目。

**允许裸 `dab`（位于 `PATH`）。** 拒绝：全局 npm link 正是 pilot 的污染路径。

**使用 `npx @saydone/dab@latest`。** 拒绝：它不可复现，可能移动到未发布或不兼容版本。

## Consequences

- 已有项目会报告 `config.dab-version-missing`，直到 `dab normalize` 写入 `generated.dabVersion`。
- 使用更新 DAB 的项目必须先 normalize，`detect --strict` 才能通过。
- 使用旧 DAB 的项目会在生成物被降级前失败。
- 生成的 runner 对验证哪个 DAB 是确定的；`DAB_BIN` 仍是本地 tarball 和预发布构建的显式覆盖。
- pinned package 不可用时，`dab-check` 可以报告 CONFIG，而不是静默调用另一个 binary。

## Verification

- 单元测试覆盖缺失、旧版本、新版本和无效版本，以及 manifest/snapshot stale 行为。
- Runner 测试覆盖 `DAB_BIN`、项目本地优先级、无 `PATH` fallback、版本不匹配、不可读版本和不可用的 pinned npx。
- Normalize 测试覆盖缺失版本迁移、dry-run `manifestUpdated` 和拒绝降级。
- `pnpm test`、`pnpm typecheck`、`pnpm doc-sync` 和 `node scripts/dab-check.mjs --strict` 通过。

## Related

- [0.2.1 real-project hardening spec](../../../../docs/superpowers/specs/2026-12-03-real-project-hardening-design.md)
- [0.2.1 real-project hardening plan](../../../../docs/superpowers/plans/2026-12-03-real-project-hardening.md)
- [Change base defaults](2026-12-03-change-base-default.zh.md)
- [Project gates](../../../../docs/user/gates.zh.md)
