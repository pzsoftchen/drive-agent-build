# 0.2.1 Adoption Baseline 结果

日期：2026-12-03。DAB 版本：0.2.1（本地构建，`node dist/cli.js`）。执行环境：macOS，Node 26.4.0。测试脚本：`/tmp/dab-pilot-baseline.sh`；原始日志：`/tmp/dab-pilot-baseline.pKjACT`。

## 结论

- 15 个 fixture 的 `init` 全部成功；重复 `init` 全部成功；`normalize` 全部可重复执行。
- 所有新 scaffold 的 `detect`（非 strict）成功；`detect --strict` 因 TODO 文档失败（exit 3），这是 init 的预期未完成状态。
- 唯一 `detect --strict` 通过的是从当前 pilot 复制出的完整 DAB 配置（22/22）。
- 所有本地 git 项目（没有 `origin/main`）的 gate 在 change 阶段 CONFIG 失败；非 git 项目同样失败。这是本轮最重要的 adoption 发现。
- 已有 `.claude/settings.json` 的项目需要 review 后执行 `normalize --fix`；`--fix` 会备份原 settings，未发现未管理删除。
- 路径包含空格/非 ASCII、global scope（临时 HOME）和 0.2.0 -> 0.2.1 normalize 均能执行。
- 未发现 P0 数据丢失或未管理文件覆盖。

## 矩阵结果

| fixture | init | detect | normalize | 二次 init | detect --strict | gate | 备注 |
|---|---:|---:|---:|---:|---:|---:|---|
| empty-no-git | 0 | 20/25 | 0 | 0 | 3 | 2 | 无 git，change CONFIG |
| empty-git | 0 | 20/25 | 0 | 0 | 3 | 2 | 无 origin/main |
| node-single | 0 | 23/27 | 0 | 0 | 3 | 2 | 无 origin/main |
| node-monorepo | 0 | 22/26 | 0 | 0 | 3 | 2 | 无 origin/main |
| python | 0 | 20/25 | 0 | 0 | 3 | 2 | 无 code commands |
| go | 0 | 23/27 | 0 | 0 | 3 | 2 | 无 origin/main |
| rust | 0 | 23/27 | 0 | 0 | 3 | 2 | 无 origin/main |
| java-android | 0 | 23/27 | 0 | 0 | 3 | 2 | 无 origin/main |
| swift | 0 | 22/26 | 0 | 0 | 3 | 2 | 无 origin/main |
| node-with-origin | 0 | 23/27 | 0 | 0 | 3 | 1 | change WARN，source strict FAIL |
| existing-agent | 0 | 22/53 | 3 | 0 | 3 | 2 | 未管理 .claude/settings.json；`--fix` 后 0 |
| old-0.2.0 | 0 | 16/27 | 0 | n/a | 3 | n/a | 0.2.0 生成物；normalize 更新后仅 TODO/CI 警告 |
| pilot-copy | n/a | 22/22 | 0 | n/a | **0** | 未运行 | 当前 pilot 配置在干净副本中通过 |
| global-home | 0 | 9/12 | 0 | n/a | 3 | n/a | 从 `.agents` 内执行 global scope |
| node space 中文 | 0 | 23/27 | 0 | 0 | 3 | 2 | 路径兼容 |

`gate` 的 exit 2 来自 change base 无法解析；`node-with-origin` 的 exit 1 来自 source gate 的 TODO strict 失败，change 本身是 WARN。

## 发现

### P1：本地 git 项目的 change base 默认不可用（已修复）

修复记录见 [Agent Note 0017](../../../.agents/notes/implemented/bug-fix/2026-12-03-change-base-default.md)：首次 starter 现在解析实际存在的 ref，无 git/无 commit 时写 `change.mode: off`。以下保留 baseline 复现事实。

`dab init` 生成的 gate 使用 `origin/main`。在只有本地 `main`、没有 remote-tracking ref 的和无 git 项目中：

```text
cannot resolve change base 'origin/main'
GATE change CONFIG
GATE RESULT FAIL exit 2
```

这不是“未分类文件”问题，而是 adoption 后 gate 无法执行。需要决定：

- init 根据现存 ref 选择可用 base；或
- 没有远端时使用当前分支/HEAD；或
- 在无 git / 无 remote 项目中明确将 change 设为 off，而不是默认 required/advisory。

这是 0.2.1 本地 pilot 的 release blocker 候选。

### P1：pure init 不是 strict-clean

`init` 生成的 `AGENTS.md`、`docs/AGENTS.md`、`docs/architecture.md` 带 TODO marker。因此：

```text
dab detect          -> 0
dab detect --strict -> 3
```

这是预期的 authoring 工作，不是 init 失败；但 plan 和 CI 验收不能把“init 后 strict 通过”当作条件。需要新增一个 filled-authoring fixture，或把 `pilot-copy` 作为 strict 基线。

### P1：已有 `.claude/settings.json` 需要显式修复

已有 settings 的 fixture 在 init 后：

- `detect` 3；
- `normalize` 3，诊断 `claude-settings.unmanaged`；
- `normalize --fix` 0，原文件备份到 `.dab/backups/...`；
- `detect --strict` 仍因 TODO 失败。

这是安全边界，不是静默覆盖；测试矩阵应把 `--fix` 作为显式 review 后的步骤。

### P1：normalize dry-run 的 manifestUpdated 与实际 apply 不一致

更新 `AGENTS.md` 后，`dab normalize --dry-run --json` 报告 `manifestUpdated: false`，但同一状态下的 `dab normalize --json` 实际更新了 `dab.yaml` 的 instructions hash。`detect` 随后从 stale 变为通过。

这说明 `--dry-run` 的 manifest 预览与 apply 不一致。它不改变 change base 的修复，但属于 WS6 的 dry-run/apply parity 验收缺口，需要单独修复和回归测试。

### P2：CI 缺失提示

所有新 scaffold 都提示没有 CI 调用 `dab-check`。这符合 DAB 不生成 CI 的边界；需要文档说明，不应误判为 init 失败。

### P2：0.2.0 -> 0.2.1 normalize

0.2.0 fixture 在 current DAB 下 `detect` 0，`normalize` 0，旧的 `practice.skill-stale`/`runner-stale` 警告在 normalize 后消失；剩余 TODO/CI 警告。当前还没有 version contract，因此这不验证 `generated.dabVersion` 的 hardening 设计。

## 对 plan 的影响

- WS6 验收不能要求“纯 init 后 `detect --strict` 通过”；应改为：
  - 纯 init 后 `detect` 非 strict 通过；
  - strict 通过需要 filled-authoring fixture 或 `pilot-copy`；
  - strict 的 TODO 失败作为预期记录，不算 init 失败。
- 增加 `local-no-origin` / `no-git` 的 gate 行为预期。
- 将 `normalize --fix` 加入 existing `.claude` fixture 的固定序列。
- 将 change base 默认问题登记为 P1，决定是否进入 0.2.1 的 WS2 或新的修复项。
- 保留 `pilot-copy` 作为当前完整配置的 strict 基线。

## 2026-12-03 post-hardening re-run

同一矩阵在 WS1–WS5 实现后再次执行。原始日志：`/tmp/dab-pilot-baseline.RQOOhg`。

- 所有 fixture 的 `init`、二次 `init` 和 `normalize` 仍成功。
- gate 不再出现 `change CONFIG`；本地 git 项目使用解析后的 base，非 git 项目使用 `change.mode: off`。
- gate 现在以 exit `1` 因 source strict 失败，而不是 exit `2` 的配置失败。source 失败来自预期的 TODO、未跟踪 adoption source 或 governance ignore，不是 base 解析。
- `pilot-copy` 的 strict 从 22/22 变为 exit `3`，原因是新的 `change.governance-ignored` 诊断命中其 `change.ignore`；这是期望的 hardening 行为。
- 旧 0.2.0 fixture 在 normalize 后 strict 仍因未跟踪 DAB source 和 TODO 失败；version contract 已加入 manifest。
- 新建项目普遍报告 `adoption.source-untracked`，直到 DAB source 被提交；这符合 WS4 的 CI 可复现目标。
- 未发现新的 P0；`normalize --dry-run` 的 manifestUpdated 已在本轮 WS1 中修复并加入测试。
