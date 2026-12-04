# 0.2.1 真实项目加固设计

状态：草案；待批准。实现计划：[2026-12-03-real-project-hardening.md](../plans/2026-12-03-real-project-hardening.md)。本文档只定义契约和设计，不包含实现代码。

## 1. 问题

真实项目 pilot（`/Users/lanlan/esp32/jingyang-habit-coach-app`，Orca session `21450cc5-325a-4134-827d-410e639ae417`）暴露了 DAB 的一个边界问题：

- 本地 `npx @saydone/dab detect --strict` 报告 22/22，但实际使用的是本机 npm link 的未发布 `0.2.1`；
- 已发布 npm 最新版本是 `0.2.0`，`@saydone/dab@0.2.1` 返回 404；
- 用已发布 0.2.0 运行同一项目得到 15/22，出现 `practice.skill-newer`、`verification.runner-newer`、`verification.snapshot-newer`，但 exit 0；
- pilot CI 写死安装 `@saydone/dab@0.2.1`，干净 CI 会失败；
- DAB 文件全部未跟踪，干净 checkout 不会包含它们；
- `change.ignore` 覆盖 `.agents/gates.yaml`、`.agents/**`、`.github/**`、`dab.yaml`、`.gitignore` 等治理路径，从而让 change gate 看不见治理面；
- DAB v1 每个 gate 维度只支持一条命令，pilot 只 gate 了 iOS，Android 没有被执行；
- `code.test`/`code.build` WARN，CI 非 `--strict`，但输出仍是 `GATE RESULT PASS`。

这不是单个项目的配置问题。DAB 需要让版本、治理忽略、gate 覆盖和证据语义在干净环境中可复现，并在不能复现时 fail loud。

## 2. 目标

在 0.2.1 内完成真实项目加固，不新增 agent runtime 或 L4：

1. 定义可验证的 DAB 版本契约和 `DAB_BIN` 优先级。
2. 让治理路径被 `change.ignore` 隐藏时可见并阻断。
3. 支持同一 gate 维度的多平台命令。
4. 让未提交的 DAB authored source 在 CI 前可见。
5. 区分 `PASS` 与 `PASS (warnings)`，避免把非强制 gate 读成全部通过。
6. 保持 0.2.1 发布边界：L3 evidence gate 仍 pending。
7. 让已 adoption 项目的常规升级保持为一次 `dab normalize`；清理重跑只用于未提交或 dev link 的例外。
8. 让 `dab init` 生成的 change base 在本地 git、无 remote、无 git 项目中可解析或显式关闭。
9. 让治理配置只进入 `notes` 时可见并阻断（G1）。
10. 区分 CI missing 和 manual-only，并为 CI 缺失提供可执行 next（G2）。
11. 聚合 untracked DAB source 并给出 next action（G3）。
12. 保证 dry-run/apply 和 minimal adoption 模板在首次 adoption 时一致（G4）。

## 3. 非目标

- 不实现 L3 真实 harness、三任务证据、baseline review 或 L3 gate。
- 不实现 L4 `GoalRun`、`TaskRun`、任务图或跨任务学习。
- 不生成项目 CI workflow；CI 归项目所有。
- 不自动 commit、push、merge 或 publish。
- 不改变 DAB 作为控制面的边界。

## 4. 设计原则

- **Version is part of configuration.** 项目生成物和运行二进制必须是同一个可验证版本。
- **Fail loud.** 版本不匹配、治理 ignored、gate 失败不能静默 PASS。
- **Visible opt-out.** 项目可以显式关闭或忽略 gate，但结果必须显示为关闭/忽略，而不是通过。
- **Backward compatible.** 旧配置和旧 manifest 继续可解析；新字段和命令形式为 additive。
- **DAB does not own CI or git.** DAB 只报告问题和契约，不自动提交或生成 CI。

## 5. DAB 版本契约

### 5.1 版本记录

- `dab init` 和 `dab normalize` 在 `dab.yaml.generated.dabVersion` 写入当前 DAB 版本（semver）。
- 字段位于 generated 记录，允许旧 manifest 暂时缺失；缺失时 `dab detect` 报 `config.dab-version-missing` warning，`dab normalize` 补齐。
- `scripts/dab-gates.json.generated.dabVersion` 继续作为 gate snapshot 版本；`dab.yaml.generated.dabVersion` 是项目级权威值。snapshot 是生成物，可能暂时落后；由 `normalize` 更新，不单独视为版本冲突。
- 不新增独立 lock 文件；版本随 `dab.yaml` 提交和 review。

### 5.2 运行版本检查

`dab detect`/`dab-check` 比较当前 DAB 版本和 `generated.dabVersion`：

- 相等：正常。
- 当前版本 **低于** 生成版本：`dab.version-older`，无法验证新生成物；`--strict` 和 `dab-check` source gate 失败。
- 当前版本 **高于** 生成版本：`dab.version-newer` warning；建议 `dab normalize` 更新生成物；`--strict` 失败，避免“新 DAB 自动验证旧生成物”的假通过。
- 缺失版本：`config.dab-version-missing`；`--strict` 失败，`normalize` 补齐。
- 版本不匹配时不得继续使用当前二进制宣称 22/22：
  - 当前版本 **高于** 生成版本：先运行 `dab normalize` 升级生成物。
  - 当前版本 **低于** 生成版本：必须安装匹配或更高 DAB；`dab normalize` 拒绝降级。
- `dab normalize` 也执行版本保护：当前 DAB 低于 `dab.yaml.generated.dabVersion`（缺失时使用 snapshot 作为回退）时，在写入前以 `dab.version-older` 失败，禁止静默降级生成物。当前版本高于生成版本时允许升级；缺失时补齐。
- 诊断 hint 必须按方向区分：`dab.version-newer` 指向 `dab normalize`；`dab.version-older` 指向安装匹配/更高 DAB；`config.dab-version-missing` 指向 `dab normalize`。

### 5.3 `DAB_BIN` 和 runner

`scripts/dab-check.mjs` 选择 DAB 二进制的顺序：

1. 非空 `DAB_BIN` 环境变量指向的可执行文件；设置后禁止回退。
2. 项目本地 `node_modules/.bin/dab`（存在且可执行时）；不读取 PATH 中的裸 `dab`，避免全局 npm link 混入。
3. `npx --yes @saydone/dab@<snapshot.dabVersion>`，固定到 snapshot 版本；不得使用无版本 `npx @saydone/dab`。manifest 版本由所选 DAB 的 `detect` 检查，不由 npx fallback 读取。

runner 的 source gate 不把 snapshot 当作版本权威：manifest `generated.dabVersion` 才能触发 `dab.version-*` 诊断。runner 选择二进制后执行 `dab detect --strict`，由该 DAB 进程完成版本判断；snapshot 只用于在没有 `DAB_BIN`/本地依赖时选择固定版本的 `npx` fallback。

二进制缺失、不可执行或固定版本 `npx` 的 404/网络失败是 `CONFIG`，不执行 gate。若 binary 版本与 manifest 不一致，`dab detect --strict` 负责报 `dab.version-older`/`dab.version-newer` 并让 source gate 失败。snapshot 落后且没有 `DAB_BIN`/本地依赖时，固定 snapshot 的 npx 可能运行旧版本并失败；此时先运行 `dab normalize`。`DAB_BIN` 设置后即使项目本地也有 `dab`，也不得回退。

### 5.4 文档和 skill

- `AGENTS.md`、`dab-self-governance` skill、CI 文档使用 `DAB_BIN` 或固定版本，不推荐无版本 `npx`。
- 未发布版本只能通过本地 tarball、项目 toolchain 或 `DAB_BIN` 使用；npm link 不是发布版本。
- 文档说明“同一版本生成、验证和运行”。

### 5.5 升级契约

常规升级不是重新 adoption，也不是删除 DAB 文件重来。

对已经提交 DAB source、固定版本的项目：

1. 安装目标 DAB 版本，并通过 `DAB_BIN` 或项目 toolchain 固定。
2. 运行一次 `dab normalize`。它更新 `generated.dabVersion`、managed skills、gate runner 和 snapshot，保留 authored `AGENTS.md`、`.agents/gates.yaml`、CI 和项目规则。
3. review generated diff，提交更新后的 DAB source。
4. 运行 `dab detect --strict` 和项目 gate。

约束：

- `dab normalize` 是常规升级的唯一迁移入口；不要求用户手工删除、重建或重新 adoption。
- `normalize` 不删除 unmanaged 文件；只更新 DAB 管理的生成物。
- 版本不匹配的诊断必须按 5.2 的方向规则指向 `dab normalize` 或“升级 DAB 二进制”，不能只说版本错误。
- 旧生成物升级后应保持现有 authored 配置；如果无法安全迁移，fail loud 并给出具体文件和原因。
- 清理重跑只用于 pilot 这种 source 从未提交、且生成物来自 dev link 的例外，不是常规升级流程。
- 增加 fixture：旧版本生成物用新 DAB 执行一次 normalize 即可升级，无需手工删除或重新 adoption；重复 normalize 幂等。

## 6. 治理路径 ignored

定义 DAB governance paths 集合：

```text
AGENTS.md
docs/AGENTS.md
docs/architecture.md
.agents/gates.yaml
.agents/skills/**
.agents/agents/**
.agents/rules/**
.agents/policies/**
.agents/adapters/**
.agents/notes/**
.github/**
dab.yaml
.gitignore
scripts/dab-check.mjs
scripts/dab-gates.json
```

规则：

- `change.ignore` 命中上述路径时，`dab detect` 报 `change.governance-ignored` warning，列出路径和“改用 `change.paths` 显式分类或接受显式风险”的提示。
- `change.ignore` 优先于 `change.paths`：仅把治理路径加入 `change.paths` 不会覆盖已有的 ignore 命中；项目必须移除 ignore 或显式接受风险，否则警告仍存在。
- gate `mode: required` 下该警告是 FAIL；`check`/`advisory` 下是 WARN，`--strict` 提升为 FAIL。
- `mode: off` 不执行 diff，但 `detect` 必须显示 change 为 off，不能显示为 PASS。
- 项目可以在 `change.paths` 中显式分类治理文件，而不是默认 ignore。
- `dab-self-governance` skill 明确禁止通过把治理路径加入 `change.ignore` 来消除 unclassified warning。
- 首次 starter 的 `change.paths.code` 默认包含治理配置路径：`.agents/**`、`.github/**`、`.gitignore`、`dab.yaml`、`scripts/dab-check.mjs`、`scripts/dab-gates.json`。`.agents/notes/**` 仍是 `notes`，不算治理配置。
- 治理配置路径只命中 `change.paths.notes`、没有进入 `code`/`docs` 时，`dab detect` 报 `change.governance-unchecked`。
- `change.governance-unchecked` 在 `required` 下是 FAIL，在 `check`/`advisory` 下是 WARN，`--strict` 提升为 FAIL。
- `DEFAULT_CHANGE_IGNORE` 不默认 ignore `dab.yaml`、`scripts/dab-check.mjs`、`scripts/dab-gates.json` 和 `.agents/skills/dab-*/**`；生成 `.claude/**`、构建输出和 `node_modules/**` 仍可 ignore。
- 分类不是 ignore：项目可以显式分类治理文件，但不能用 notes 或 ignore 让治理变化绕过检查。

生成的 `.claude/**`、构建输出、`node_modules/**` 不在此集合内，项目可以继续 ignore。

### 6.1 change base 初始化

`dab init` 和首次创建 gate starter 时，按以下顺序解析 change base：

1. `origin/main`
2. `origin/master`
3. `origin/HEAD`
4. 本地 `main`
5. 本地 `master`
6. `HEAD`

约束：

- 只使用当前 git 仓库中实际可解析的 ref；不能硬编码一个不存在的 `origin/main`。
- 没有 git、没有 commit（无 `HEAD`）或解析失败时，首次 starter 写 `change.mode: off`；不得生成必然 CONFIG 的 change gate。
- 已有 authored `.agents/gates.yaml` 永远不被 init/normalize 改写；base 修复只影响首次 starter。
- schema 对 authored 配置的 `base` 默认仍是 `origin/main`，保持兼容；生成 starter 必须显式写解析后的 base 或 off。
- git 不可用、仓库为空或 ref 不存在都按“无 base”处理，不把 init 变成 git 依赖，也不静默选择一个任意分支。
- 测试覆盖：有 `origin/main`、只有本地 `main`、只有 `HEAD`、无 commit、无 git、已有 authored config。

## 7. 多命令 gate

`code.commands.<dimension>.command` 接受：

```ts
string | string[] | null
```

- 旧字符串配置继续有效，语义不变；`null` 在 schema 上继续接受，表示显式未配置；`needs` 可选，提供时作为说明，未提供时使用通用 hint；执行时仍为 `CONFIG`，不是 PASS 或 SKIP。
- `xcodebuild` 结构化配置保持不变，且仍只对应单条命令；多命令只能使用 shell `command` 字符串。
- 数组中的命令按顺序执行；默认执行全部，再汇总，而不是 fail-fast，以便看到所有平台的结果。
- 任一命令失败时，维度为失败；`required` 下 FAIL，`check`/`advisory` 下 WARN，`--strict` 提升为 FAIL。
- 数组命令的稳定名称是 `<dimension>[<zero-based-index>]`，例如 `test[0]`；单字符串继续使用维度名。
- `code.commands.<dimension>.timeoutMs` 可选，必须为正整数，表示该维度所有命令共享的总时间预算；未设置时不施加 DAB 总超时，由项目负责。预算耗尽时维度失败，剩余命令报告 `SKIPPED (timeout)`。
- 输出每条命令的 `name`、`command`、退出码、耗时和截断日志。
- `dab detect`/JSON 报告命令数量和每条命令状态；schema 拒绝空数组、空命令、非正 `timeoutMs` 和未知字段。
- 不推断平台覆盖；项目必须显式列出要 gate 的命令。

## 8. adoption 文件未跟踪

project scope 的 `dab detect` 或 source gate 检查 DAB authored source 是否被 git 跟踪：

- `AGENTS.md`
- `dab.yaml`
- `.gitignore`
- `docs/AGENTS.md`
- `docs/architecture.md`
- `.agents/` 下的 authored source
- 文本中包含 `dab-check`、`.agents/gates.yaml` 或 `@saydone/dab` 的 `.github/workflows/` 文件

规则：

- 存在未跟踪或 gitignored 的 DAB source 时，报一个按 source root 聚合的 `adoption.source-untracked` warning；message 保留摘要，`diagnostic.details` 提供 `sourceRoot` 和 `paths: [{ path, state: 'untracked' | 'ignored' }]`，列出全部路径和原因。`Diagnostic` 的 `details` 是 additive 字段。
- 该诊断只产生一个 next action：review/commit DAB authored source；`nextActions` 必须包含它并去重。
- `.agents` 下不可读的目录报告 `adoption.source-unreadable` warning，details 列出路径；不得让 detect 抛内部异常。
- git 调用失败或超时报告 `adoption.git-error` warning，不得把 git 错误推断成 untracked/ignored。
- tracked 判定使用 committed tree（例如 `git ls-tree HEAD`），staged-only 文件仍按 untracked 处理。
- 检查使用 git 的 tracked/untracked/ignored 状态，不能只使用默认排除 ignored 的 untracked 列表。
- `--strict` 提升为 FAIL；普通模式 WARN。
- 检查只针对 initialized project；uninitialized/partial 阶段由缺失 source 诊断负责。
- `.claude/`、`.dab/` 和构建输出不检查。
- 非 git 项目报 `adoption.git-unavailable` info，不伪造“已跟踪”；DAB 不自动 commit。

## 9. Gate 结果语义

每条命令和每个 gate 使用以下状态：

- `PASS`：命令或 gate 执行成功。
- `WARN`：非 `required` 命令失败，且当前不是 `--strict`。
- `FAIL`：`required` 命令失败，或 `--strict` 提升了 `WARN`。
- `CONFIG`：`command: null`、已配置维度缺少可执行命令或 gate 配置无效；始终是配置错误，exit 2。
- `ERROR`：命令无法启动或 runner 无法执行；始终是配置错误，exit 2。
- `TIMEOUT`：总时间预算耗尽；按失败处理。
- `SKIP` / `OFF`：mode 为 off、没有配置任何 gate 或 timeout 后未执行；timeout 后的剩余命令报告 `SKIP`，message 为 `timeout budget exhausted`，人类输出显示 `SKIPPED (timeout)`。

顶层展示使用：

- `PASS`：所有执行结果都是 PASS，且没有 warning/fail/config error。
- `PASS (warnings)`：存在非 strict 的 `WARN`，但没有 FAIL、CONFIG、ERROR 或 TIMEOUT；普通 exit 0，`--strict` exit 1。
- `FAIL`：存在 FAIL、CONFIG、ERROR 或 TIMEOUT，或 strict 提升了 WARN。
- `SKIP` / `OFF`：mode 为 off、没有配置任何 gate 或未执行；全部 gate 都是 off 或没有配置任何 gate 时顶层为 skip。已配置维度内的 `command: null` 不是 skip，而是 `CONFIG`。

JSON 增加：

- 顶层 `status`: `pass` / `pass-with-warnings` / `fail` / `skip`
- 每个命令/gate 的 `status`: `pass` / `warn` / `fail` / `config` / `error` / `timeout` / `skip`
- 每个 gate 的 `mode`: `required` / `check` / `advisory` / `off`
- 每个 gate 的 `enforced`: `mode === 'required'`，或 `--strict` 且 `mode !== 'off'`；`off` 永远为 `false`
- 每个 gate 的 `warnings`: `{ gate, name, mode, message }` 列表，只包含 `WARN`；CONFIG/ERROR/TIMEOUT 不是 warning

聚合规则：

- 任一 gate `FAIL`、`CONFIG`、`ERROR` 或 `TIMEOUT` → 顶层 `fail`；CONFIG/ERROR 的 exit code 为 2，其余为 1
- 没有上述失败，但存在非 strict 的 `check`/`advisory` `WARN` → `pass-with-warnings`
- 没有 warning/失败，且至少一个 gate 执行通过 → `pass`
- 全部 gate 都是 `off`，或完全没有配置任何 gate → `skip`；已配置维度的 `command: null` 仍为 `CONFIG`
- `--strict` 将 `check`/`advisory` `WARN` 提升为 `FAIL`，因此顶层 `fail`
- 单条命令的 `name`、`mode`、状态和 warning 进入对应 gate 的结果；`off` 和未配置不执行命令

`CONFIG` 和 `ERROR` 沿用现有 exit 2 语义，不因为 mode 是 `check`/`advisory` 而降级为 warning。不改变既有 exit code 规则：成功 `0`，失败 `1`，配置错误 `2`。

## 10. 兼容性、安全和发布

- `generated.dabVersion` 是 additive 可选字段；旧 manifest 可解析，但 `--strict` 要求补齐。
- `command` 的字符串、`null` 和 `xcodebuild` 形式不变；数组和 `timeoutMs` 是新增形式。
- `change.governance-ignored`、`change.governance-unchecked`、`verification.ci-manual-only`、`verification.ci-unparseable`、`adoption.source-untracked` 和 `instructions.generated-reference` 是新增诊断，不改变既有成功路径。`Diagnostic.details` 是 additive 字段，用于 G3 的 structured source paths。
- branch protection、CI 和 git 仍归项目所有；DAB 不自动修改。
- 0.2.1 包含 G1–G4；G5 nested scanner 推迟到 0.3；不拆 0.2.2。`DAB_BIN` 不作为本地 pilot blocker，发布后 CI 使用正式版本或 tarball。
- L3 evidence gate 仍 pending，不得用本次加固宣称 L3。
- 发布前运行 `pnpm test`、`pnpm typecheck`、`pnpm doc-sync`、`pnpm build`、`node scripts/dab-check.mjs --strict`。

## 11. G2/G4：CI 证据和首次 adoption

### 11.1 G2 CI 证据

- `dab detect` 解析 `.github/workflows/*.yml` 和 `*.yaml` 的 `on` 和 job/step，识别包含 DAB 检查的 workflow；DAB step 匹配 `node scripts/dab-check.mjs`、`@saydone/dab` 或 `dab detect`。
- workflow 有 DAB step，但 `on` 只有 `workflow_dispatch`/`workflow_call`/`schedule`/`workflow_run` 或其他非 `push`/`pull_request`/`merge_group` 触发器时，报 `verification.ci-manual-only` warning；`--strict` 失败。只有 `workflow_call` 的 reusable workflow 按 manual-only 处理，除非同一文件也声明自动化 trigger。
- workflow 有 DAB step 但 YAML 无法解析时，报 `verification.ci-unparseable` warning；`--strict` 失败，并提示修复 workflow YAML。
- 没有 DAB step 时继续报 `verification.ci-missing`；这些 CI 诊断都提供一个 next action：加入 `node scripts/dab-check.mjs --strict`。
- `push`、`pull_request` 或 `merge_group` 触发且有 DAB step 时通过。
- CI 仍归项目所有；DAB 不生成 workflow。

### 11.2 G4 首次 adoption 正确性

- uninitialized/partial `dab normalize --dry-run` 也必须预检已有 `.claude/settings.json`；如果 apply 会以 `claude-settings.unmanaged` 阻断，dry-run 必须给出相同阻断诊断，不得返回干净的 `ok: true`。如果文件字节与该次 adoption 将生成的 settings 相同，则视为可接受，不阻断。
- minimal adoption 固定使用简化 AGENTS 模板，只引用 minimal adoption 实际创建的文件和 skill；不得引用只有 full profile 才创建的 `.agents/rules/testing.md`、`.agents/rules/generated-files.md`、`feature-delivery` skill 等内容。full profile 使用完整模板。
- `AGENTS.md` 引用 `.claude/` authored path 时报告 `instructions.generated-reference` warning，hint 指向 `.agents/` 对应路径；不阻断 symlink 存在本身。
- 以上检查都只读；DAB 不自动修改 AGENTS 或项目规则。

## 12. 验收标准

- 用已发布 0.2.1 或本地 tarball + `DAB_BIN` 在干净环境运行 pilot，不使用 npm link，得到与生成物版本一致的 `detect`/gate 结果。
- 一个已提交、已 adoption 的 0.2.0 生成物 fixture，用 0.2.1 执行一次 `dab normalize` 即可升级；无需手工删除、重建或重新 adoption，重复执行幂等。
- 升级后 `AGENTS.md`、`.agents/gates.yaml`、CI 和项目规则保持原样；`normalize` 不删除 unmanaged 文件。
- 运行版本低于生成版本时，`dab-check` source gate 和 `detect --strict` 失败；高于生成版本时至少 warning，且不能宣称 22/22；旧 DAB 执行 `normalize` 在写入前失败，不能降级。
- `DAB_BIN` 优先且不回退；项目本地 `node_modules/.bin/dab` 优先于固定版本 `npx`；PATH 中的裸 `dab` 不参与选择。
- `change.ignore` 覆盖治理路径时，`required` FAIL；`check`/`advisory` WARN；`--strict` FAIL；`AGENTS.md` 和 `.agents/gates.yaml` 均被覆盖测试。
- `change.paths` 不能覆盖 `change.ignore`；只分类而不移除 ignore 仍报告 warning。
- iOS 和 Android 的 test/build 可以同时配置到同一维度；单命令和 `xcodebuild` 旧配置继续有效；`command: null` 继续被 schema 接受并在运行时报告 `CONFIG`/exit 2，不当作 PASS 或 SKIP；每条数组命令有稳定的 `dimension[index]` 名称。
- 多命令的 `timeoutMs` 作为维度总预算生效；超时后剩余命令为 `SKIPPED (timeout)`，不显示裸 `PASS`。
- 未跟踪或 gitignored 的 DAB authored source 产生 `adoption.source-untracked`，`--strict` FAIL；非 git 项目为 info。
- runner 区分 `PASS`/`PASS (warnings)`/`FAIL`/`SKIP`，JSON 包含 mode、enforced 和 warnings，且 `enforced` 遵循 strict truth table。
- G1：starter 默认分类治理配置；notes-only 治理路径报 `change.governance-unchecked`；default ignore 不再隐藏治理文件。
- G2：manual-only CI 报 `verification.ci-manual-only`；unparseable DAB workflow 报 `verification.ci-unparseable`；missing/manual-only/unparseable 都有 next action；push/pull_request fixture 通过。
- G3：`adoption.source-untracked` 聚合为一条并带 next action；strict 仍失败。
- G4：uninitialized dry-run/apply 的 settings 阻断一致；minimal AGENTS 无死引用；`.claude` authored path 引用有 warning。
- G5 nested scanner 不进入 0.2.1 验收；项目显式配置 gate commands。
- 文档、Agent Note、0.2.1 changelog 和 roadmap 同变更更新。
- L3 仍 pending，未产生 L4 或目标循环。

## 13. 备选方案

**只在文档中要求固定版本。** 拒绝：pilot 已经证明 agent 会把 npm link 当成发布版本；必须有运行时校验。

**让 `change.ignore` 自由覆盖治理路径。** 拒绝：这会隐藏 gate 自身的配置和 CI 变更；必须可见并阻断。

**只支持单命令 gate。** 拒绝：真实 iOS/Android 项目会出现一个平台完全不受 gate 覆盖。

**自动 commit DAB source。** 拒绝：DAB 不拥有项目 git 状态；只提示未跟踪。

**把 PASS 和 WARN 合并。** 拒绝：pilot 已经出现 code gate 失败但结果看似 PASS；必须区分强制状态。
