# 0.2.1 真实项目加固实现计划

状态：草案；待 spec 批准。Spec：[0.2.1 真实项目加固设计](../specs/2026-12-03-real-project-hardening-design.md)。0.2.1 尚未 tag/publish；PR #28 已合入，PR #29 的 gitignore dry-run 修复作为 0.2.1 的一部分。本计划所有工作流在 0.2.1 tag 前完成；本文档只写实现计划，不包含代码。

## 1. 目标

在不启动 L3 真实证据、不实现 L4 目标循环的前提下，修掉真实项目 pilot 暴露的治理缺口，让项目在**干净环境**中可复现地使用 DAB，而不是依赖本机 npm link 或未发布版本。

目标顺序：

1. DAB 版本契约和 `DAB_BIN` 校验。
2. 治理路径 ignored 的诊断。
3. 多平台 gate 命令。
4. adoption 文件未跟踪提示。
5. gate 结果的强制级别展示。
6. 文档、Agent Note 和 0.2.1 发布准备。
7. 让已 adoption 项目的常规升级保持为一次 `dab normalize`；清理重跑只用于未提交或 dev link 的例外。
8. 用本地 adoption matrix 反复验证不同项目类型的 init/normalize 体验，并收集 release blocker。
9. 修复首次 gate starter 的 change base：本地 git/无 remote/无 git 不生成必然 CONFIG 的 base。

## 2. Pilot 证据

真实项目：`/Users/lanlan/esp32/jingyang-habit-coach-app`，Orca session `21450cc5-325a-4134-827d-410e639ae417`。

观察到：

- 本地 `npx @saydone/dab detect --strict` 报告 22/22，但 `npx` 实际解析到本机 npm link 的未发布 `0.2.1`。
- 已发布 npm 最新版本是 `0.2.0`；`@saydone/dab@0.2.1` 返回 404。
- 用已发布 0.2.0 对同一项目运行 `detect --strict`，得到 15/22，并有 `practice.skill-newer`、`verification.runner-newer`、`verification.snapshot-newer` 警告，但 exit 0。
- pilot CI 文件写死 `npm install --global @saydone/dab@0.2.1`，干净 CI 会安装失败。
- pilot 的 DAB 文件全部未 commit；干净 checkout 不会包含这些文件。
- `change.ignore` 包含 `.agents/gates.yaml`、`.agents/skills/**`、`.agents/agents/**`、`.agents/rules/**`、`.agents/policies/**`、`.github/**`、`dab.yaml`、`.gitignore` 等治理路径，报告称“未分类警告已消除”。
- gate 只有 iOS test/build；DAB v1 每个维度只支持一条命令，Android JVM/设备测试和构建没有被 gate 覆盖。
- `code.test` 和 `code.build` 实际 WARN（native deps 未构建），CI 使用非 `--strict`，但结果仍显示 `GATE RESULT PASS`。
- 没有 `evals/`、`dab run`、`run.json` 或 baseline；pilot 没有进入 L3。

## 3. 非目标

- 不实现 L3 真实 harness、三任务证据、baseline review 或 L3 gate。
- 不实现 L4 `GoalRun`、`TaskRun`、任务图或跨任务学习。
- 不生成项目 CI workflow；CI 仍由项目拥有。
- 不自动 commit、push、merge 或 publish。
- 不改变 DAB 作为控制面的边界。

## 4. Global Constraints

- TypeScript ESM、Node `>=24.9`，不新增运行时依赖。
- 配置和 JSON 的新字段保持向后兼容；新字段优先 additive。
- 失败必须 fail loud；版本不匹配、治理 ignored、gate 命令失败不能静默 PASS。
- 文档、Agent Note、测试和 EN/ZH/i18n 在同一次变更中更新；`docs/superpowers/` 保持中文单语。
- 每个任务先写失败测试，再实现；最后跑 focused、`pnpm test`、`pnpm typecheck`、`pnpm doc-sync` 和 dogfood。

## 5. 工作流

### WS1：DAB 版本契约和 `DAB_BIN`

**问题**：项目生成物、运行 DAB、CI 安装 DAB 可以是三个不同版本；当前 `detect` 只在 skill/runner/snapshot 上给 newer warning，exit 0。

**决策草案**：

- `dab.yaml.generated.dabVersion` 是项目级权威版本记录；`scripts/dab-gates.json.generated.dabVersion` 继续作为 gate snapshot 版本。snapshot 可暂时落后，由 normalize 更新，不单独视为冲突。
- `scripts/dab-check.mjs` 的 `source` gate 使用 `DAB_BIN`、项目本地 `node_modules/.bin/dab` 或固定版本 `npx`，必须与 `generated.dabVersion` 和 snapshot 一致；不匹配返回 `CONFIG`（exit 2），不执行 source gate。
- `DAB_BIN` 非空时禁止回退；项目本地二进制优先于固定版本 `npx`；PATH 中的裸 `dab` 不参与选择。
- `dab detect` 增加 `dab.version-older`/`dab.version-newer`/`config.dab-version-missing`：低版本和缺失在 `--strict` 下失败，高版本 warning 且 `--strict` 失败。
- `dab normalize` 在当前 DAB 低于任一生成版本时，写入前以 `dab.version-older` 失败，禁止静默降级；高版本允许升级并同步 snapshot。
- 版本校验必须在 `prepareNormalizeAdoption` 之后、任何 adoption/practice/target 写入之前完成；失败时项目文件和备份保持不变。
- 生成/更新 `AGENTS.md`、`dab-self-governance` skill 和 CI 文档时，使用固定版本或 `DAB_BIN`，不再推荐无版本 `npx @saydone/dab`。
- 未发布版本只能通过 tarball、本地 `DAB_BIN` 或项目 toolchain 使用；文档不得把 npm link 当发布版本。

**Files**：

- `src/model/schemas.ts` / `src/model/types.ts` / `src/model/project-manifest.ts`
- `src/init/gate-runner-template.ts`
- `src/core/gate-artifacts.ts`
- `src/detect/verification.ts`
- `src/detect/checklist.ts`
- `src/init/templates.ts`
- `src/init/skill-templates.ts` / `skills/dab-self-governance/SKILL.md`
- `docs/user/gates.md` / `.zh.md` / `.i18n.yaml`
- `docs/development.md` / `.zh.md` / `.i18n.yaml`
- tests: `test/init/gate-runner.test.ts`、`test/detect/checklist.test.ts`、相关命令测试

**测试**：

- `dab init` 写入 `generated.dabVersion`；`dab normalize` 补齐缺失版本。
- snapshot 版本落后于 manifest 时，`normalize` 更新 snapshot；不以冲突阻断正常升级。
- `DAB_BIN`、本地 `node_modules/.bin/dab` 和固定版本 `npx` 的优先级分别验证；`DAB_BIN` 设置后不回退到本地或 `npx`；PATH 中的裸 `dab` 不参与选择。
- `DAB_BIN` 版本与 `generated.dabVersion`/snapshot 不一致 → gate source `CONFIG`/exit 2。
- `DAB_BIN` 不可执行或 `--version` 无法解析 → `CONFIG`。
- 固定版本 `npx` 的 404 或网络失败 → `CONFIG`，不执行 source gate。
- 当前 DAB 低于生成版本 → `dab.version-older`，`--strict` 失败；`dab-check` source gate 也以 `CONFIG`/exit 2 失败。
- 当前 DAB 高于生成版本 → `dab.version-newer` warning，`--strict` 失败。
- 当前 DAB 等于生成版本 → 正常；版本缺失 → `config.dab-version-missing`，`--strict` 失败，`dab normalize` 补齐。
- 版本诊断 hint 分别指向 `dab normalize` 或安装匹配/更高 DAB。
- 当前 DAB 低于生成版本时 normalize 在写入前失败，不能降级；失败时 adoption、practice、target 和备份均无写入。
- 旧版本 fixture 用新 DAB 执行一次 `dab normalize` 即可升级；不删除/重建 DAB source，不重新 adoption；managed skills、runner 和 snapshot 更新，authored 配置保留；重复执行幂等。
- `AGENTS.md`/skill 示例不再出现无版本 `npx @saydone/dab`。

### WS2：治理路径 ignored 与 change base 初始化

**问题**：pilot 用 `change.ignore` 隐藏 `.agents/gates.yaml`、`.github/**`、`dab.yaml`、`.gitignore` 等治理路径，gate 报告无未分类警告，但治理面实际上不受 change gate 保护。

**决策草案**：

- 定义 DAB governance paths 集合，至少包括：
  - `AGENTS.md`
  - `docs/AGENTS.md`
  - `docs/architecture.md`
  - `.agents/gates.yaml`
  - `.agents/skills/**`
  - `.agents/agents/**`
  - `.agents/rules/**`
  - `.agents/policies/**`
  - `.agents/adapters/**`
  - `.agents/notes/**`
  - `.github/**`
  - `dab.yaml`
  - `.gitignore`
  - `scripts/dab-check.mjs`
  - `scripts/dab-gates.json`
- `change.ignore` 覆盖这些路径时，`dab detect` 报 `change.governance-ignored` warning，列出路径和“改用 `change.paths` 显式分类或接受显式风险”的提示。
- `change.ignore` 优先于 `change.paths`；只把治理路径加入 `change.paths` 不会覆盖已有 ignore 命中。
- `change.mode: required` 或 `dab-check --strict` 时，按治理严重度 FAIL；`advisory`/`check` 下至少 WARN，不能在 `--strict` 下静默 PASS。
- `dab-self-governance` skill 明确禁止通过把治理路径加入 `change.ignore` 来消除 unclassified warning。
- 保留项目显式关闭 gate 的最终权力，但必须让关闭/忽略可见。

**Files**：

- `src/core/change-gate.ts`
- `src/init/gate-runner-template.ts`
- `src/detect/verification.ts`
- `src/detect/checklist.ts`
- `skills/dab-self-governance/SKILL.md` / `.agents/skills/dab-self-governance/SKILL.md`
- `docs/user/gates.md` / `.zh.md` / `.i18n.yaml`
- tests: `test/core/change-gate.test.ts`、`test/init/gate-runner.test.ts`、`test/detect/checklist.test.ts`

**测试**：

- `change.ignore` 包含 `.agents/gates.yaml` 或 `AGENTS.md` → `required` FAIL，`check`/`advisory` WARN，`--strict` FAIL。
- 治理路径同时出现在 `change.paths` 和 `change.ignore` → ignore 优先，仍 warning。
- 只 ignore 生成的 `.claude/**` 或 build 输出 → 不误报。
- `--strict` 对治理 ignored 失败；非 strict 显示 warning。
- 显式 `change.mode: off` 仍可见为关闭，而不是通过。

**change base 初始化**：

- 首次 gate starter 按 spec 6.1 解析：`origin/main`、`origin/master`、`origin/HEAD`、本地 `main`、本地 `master`、`HEAD`。
- 无 git、无 commit 或解析失败时写 `change.mode: off`，不生成必然 CONFIG 的 base。
- 已有 authored `.agents/gates.yaml` 不被 init/normalize 改写；schema 默认 `origin/main` 保持不变。
- 新增 `src/init/change-base.ts` 的解析 helper；`renderGateStarter` 接受显式 base/null；`planGateArtifacts` 在首次生成时使用解析结果。
- 文件：`src/init/change-base.ts`、`src/init/gate-templates.ts`、`src/init/gate-artifacts.ts`、`src/commands/init.ts`、`src/init/adoption.ts`、`src/init/practice-gates.ts`、`src/detect/verification.ts`、`docs/user/gates.md` / `.zh.md` / `.i18n.yaml`。
- 测试：有 `origin/main`、只有本地 `main`、只有 `HEAD`、空 git、无 git、已有 authored config、init/detect 集成；无 base 时 `change.mode: off`。

### WS3：多平台 gate 命令

**问题**：DAB v1 每个维度只支持一条命令；pilot 只能 gate iOS，Android 命令只写在 `AGENTS.md`，实际未执行。

**决策草案**：

- `code.commands.<dimension>.command` 固定为 `string | string[] | null`；`null` 继续被 schema 接受（运行时 `CONFIG`），结构化的 `xcodebuild` 保持兼容，多命令只能使用 shell 字符串。
- 数组命令的稳定名称是 `<dimension>[<zero-based-index>]`；单字符串继续使用维度名。
- runner 顺序执行所有命令；任一失败按当前 mode 处理；输出每个命令的名称、退出码、耗时和 WARN/FAIL 原因。
- `dab detect`/JSON 报告多命令状态；scanner 仍只负责检测候选命令，不推断平台覆盖。
- 保持单命令和 `xcodebuild` 旧配置有效；`command: null` 继续被 schema 接受，但运行时按 `CONFIG` 处理，不改变 exit code 规则。
- 新增可选 `timeoutMs` 作为维度总预算；未设置时无 DAB 总超时，由项目负责；预算耗尽时维度失败，剩余命令 `SKIPPED (timeout)`。

**Files**：

- `src/model/gates.ts` / `src/model/schemas.ts`
- `src/core/gate-config.ts` / `src/core/gate-artifacts.ts`
- `src/init/gate-runner-template.ts`
- `src/init/gate-templates.ts`
- `docs/user/gates.md` / `.zh.md` / `.i18n.yaml`
- tests: `test/model/gates.test.ts`、`test/core/gate-config.test.ts`、`test/init/gate-runner.test.ts`

**测试**：

- 单命令旧配置继续有效。
- iOS + Android 两命令都执行；第一个失败后第二个仍执行并分别报告。
- `xcodebuild` 旧配置仍然有效；`command: null` 仍被 schema 接受，但运行时为 `CONFIG`；数组命令名称为 `test[0]`/`test[1]`。
- `timeoutMs` 耗尽后剩余命令为 `SKIPPED (timeout)`，维度失败；`xcodebuild` 配置也受同一维度预算约束。
- `--json` 输出每条命令状态。
- 命令数组为空 / 空命令 / 非正 timeout schema error。

### WS4：adoption 文件未跟踪提示

**问题**：pilot 的 DAB source 全部未跟踪，但 `detect` 22/22；干净 CI 不会包含这些文件。

**决策草案**：

- project scope 的 `dab detect` 或 `dab-check source` 在 initialized project 检查 DAB authored source 是否被 git 跟踪：
  - `AGENTS.md`
  - `dab.yaml`
  - `.gitignore`
  - `docs/AGENTS.md`
  - `docs/architecture.md`
  - `.agents/` 下的 authored source
  - 文本中包含 `dab-check`、`.agents/gates.yaml` 或 `@saydone/dab` 的 `.github/workflows/` 文件
- 未跟踪或 gitignored 时报告 `adoption.source-untracked` warning，列出路径和 `untracked`/`ignored` 原因；不在 DAB 内自动 commit。
- `dab-check --strict` 可以让该 warning 失败；非 strict 显示 warning。
- uninitialized/partial 阶段不执行该检查，由 source 缺失诊断负责。
- 不检查 `.claude/`（生成且忽略）和 `.dab/`；非 git 项目报 `adoption.git-unavailable` info。

**Files**：

- `src/detect/preflight.ts` / `src/detect/checklist.ts`
- `src/init/gate-runner-template.ts`
- `docs/user/claude-code.md` / `.zh.md` / `.i18n.yaml`
- tests: `test/detect/preflight.test.ts`、`test/init/gate-runner.test.ts`

**测试**：

- 未跟踪 `AGENTS.md`、`dab.yaml`、`.gitignore`、`docs/AGENTS.md` 或 `.agents/` → warning。
- gitignored `dab.yaml`/`.agents/` → warning，不能因 ignored 而漏报。
- 已跟踪 → OK；DAB 相关 workflow 未跟踪 → warning。
- `.claude`/`.dab` 未跟踪不误报。
- 非 git 项目报告 `adoption.git-unavailable` info，不伪造已跟踪。

### WS5：gate 结果的强制级别

**问题**：pilot 的 gate 输出 `GATE RESULT PASS`，同时 code.test/code.build WARN，CI 非 strict；容易被读成全部通过。

**决策草案**：

- runner 每条命令/gate 状态区分：
  - `PASS`
  - `WARN`
  - `FAIL`
  - `CONFIG`
  - `ERROR`
  - `TIMEOUT`
  - `SKIP` / `OFF`
- `CONFIG`/`ERROR` 保持 exit 2，不因为 check/advisory 降级为 warning；`TIMEOUT` 为 fail；`warnings` 列表只包含 `WARN`。
- 输出/config 显示每个 gate 的 mode（required/check/advisory/off）和 `enforced`。
- `enforced = mode === 'required' || (strict && mode !== 'off')`；`off` 永远 false。
- JSON 增加顶层 `status`，每个 gate 的 `status`、`mode`、`enforced`、`warnings`；不改变 exit code。
- CI 文档明确：`check`/`advisory` 不会阻断，只有 `required` 或 `--strict` 才阻断。
- 不在 pilot 未构建 native deps 时伪造 `--strict` 通过；必须显式 WARN。

**Files**：

- `src/init/gate-runner-template.ts`
- `src/init/gate-runner-template` tests
- `docs/user/gates.md` / `.zh.md` / `.i18n.yaml`

**测试**：

- required PASS → PASS，`enforced: true`。
- check WARN → `PASS (warnings)`，非 strict exit 0，strict exit 1；`enforced` 分别为 false/true。
- advisory WARN → 普通 `PASS (warnings)`，strict FAIL；`enforced` 分别为 false/true。
- required FAIL → FAIL。
- `command: null` 通过 schema 但在运行时为 `CONFIG`，exit 2，不被 check/advisory 降级，也不是 SKIP。
- 命令无法启动 → ERROR，exit 2。
- `timeoutMs` 耗尽 → 当前命令 TIMEOUT，剩余命令 SKIP (timeout)，顶层 FAIL。
- off → SKIP/OFF，`enforced: false`。
- 全部 gate 都是 off，或完全没有配置任何 gate → 顶层 `skip`；已配置维度的 `command: null` 仍为 `CONFIG`，不是 skip。

### WS6：本地 adoption matrix pilot

**性质**：验证工作流，不新增 DAB 契约；验证 spec 第 11 节的干净环境和 5.5 升级契约，不替代 L3。

**目标**：用固定的 DAB 版本对代表性项目类型执行 init/normalize/detect，记录 adoption 反馈；hardening 前后各跑一次，用同一矩阵比较。当前 baseline 结果：[2026-12-03-adoption-baseline.md](2026-12-03-adoption-baseline.md)。

**环境约束**：

- 固定 `DAB_BIN` 或本地 tarball，记录 DAB commit/version。
- 不使用 npm link、无版本 `npx @saydone/dab` 或 PATH 中的裸 `dab`。
- 每个 fixture 在独立临时目录；需要 git 的 fixture 先 `git init` 并做 baseline commit。
- global fixture 使用临时 `HOME`，不污染本机 `~/.agents`。
- 不直接修改真实用户项目；pilot 项目使用干净副本。
- 不把 `.claude` 当 authored source，不手工编辑生成物。

**fixture 矩阵**：

| fixture | 重点 |
|---|---|
| 空目录/无 git | 最小 scaffold、非 git 行为 |
| 空 git 仓库 | 首次 init、gitignore、detect；无 `origin/main` 的 gate 行为 |
| Node/TypeScript 单包 | package manager、test/build 识别 |
| Node monorepo | workspace、根 AGENTS、命令选择 |
| Python | pyproject/命令/docs 识别 |
| Go | go.mod/命令/docs 识别 |
| Rust | Cargo/命令/docs 识别 |
| Java/Gradle Android | Gradle、多平台 gate 边界 |
| Swift/Xcode | Xcode 命令、native deps 边界 |
| 已有 AGENTS.md/.claude | import/adoption，不覆盖已有内容；`--fix` 前先 review |
| 已有 DAB 0.2.0 生成物 | 一次 normalize 升级 |
| 当前 pilot 的干净副本 | 完整 authoring 后的 strict 基线；dev-link/untracked 例外复现 |
| global 临时 HOME | global scope，不写真实 home |
| 含空格/非 ASCII 的路径 | 路径和 JSON 输出稳定性 |

**每个 fixture 的固定序列**：

```bash
git status --porcelain=v1 -b > before.txt
"$DAB_BIN" init --json > init.json
"$DAB_BIN" detect --json > detect.json
"$DAB_BIN" normalize --dry-run --json > normalize.dry.json
"$DAB_BIN" normalize --json > normalize.json
"$DAB_BIN" init --json > init.second.json
"$DAB_BIN" detect --strict --json > detect.strict.json
git status --porcelain=v1 -b > after.txt
```

- 如果生成 `scripts/dab-check.mjs`，运行 `node scripts/dab-check.mjs` 并记录输出。
- 已有未管理 `.claude/settings.json` 的 fixture：先 review，再执行 `normalize --fix`；记录备份路径。
- `git diff`/`git status` 确认只写允许的文件；未跟踪/未管理文件不能被删除或覆盖。
- `--json` 不可用时使用对应的人类输出并保留完整日志；不要伪造 JSON。

**反馈记录**：

每个问题记录：

- fixture、DAB version/commit、OS/Node；
- 命令、flags、exit code；
- 期望 vs 实际；
- 生成/修改/删除的文件；
- 幂等性、dry-run/apply 一致性；
- 未管理文件是否被触碰；
- 可复现步骤；
- 影响的 spec/plan 章节；
- 严重级别。

**分级与处理**：

- `P0`：数据丢失、覆盖 unmanaged 文件、生成不安全配置、版本契约错误。阻塞 0.2.1。
- `P1`：init 无法完成、dry-run/apply 不一致、生成物不可复现、gate 假通过、adoption 被阻塞。阻塞 0.2.1。
- `P2`：扫描不准、错误信息、默认值、性能。默认进入后续 roadmap，除非涉及契约。
- `P3`：文案和输出格式。进入后续 roadmap。

确认的问题先补 failing test，再改代码/文档；如果问题来自设计，先更新 spec 或 plan，不做 drive-by 修改。

**执行节奏**：

1. 当前代码跑 baseline，记录现有 init/normalize 问题。
2. WS1–WS5 实现后，用同一矩阵重跑，做前后对比。
3. 只把 P0/P1 或直接验证 hardening 契约的问题纳入 0.2.1；P2/P3 不扩大发布范围。
4. 矩阵结果不构成 L3 evidence；L3 仍需真实 harness、三个真实任务和人工 review。

**2026-12-03 baseline 发现**：

- 15 个 fixture 的 init/二次 init/normalize 成功；只有完整 pilot-copy 达到 `detect --strict` 22/22。
- 纯 init 的 `detect --strict` 因 TODO 文档失败是预期状态；不得作为 init 失败或 CI gate PASS。
- 无 `origin/main` 的本地 git 和非 git fixture 在 change gate 以 `CONFIG` 失败；已由 WS2 的 change base 初始化修复，baseline 保留复现记录。
- 已有 `.claude/settings.json` 需要 review 后 `normalize --fix`；已备份原文件。
- 0.2.0 -> 0.2.1 normalize 可执行，但当前没有 version contract；hardening 后重跑同一 fixture。

**验收**：

- 所有 fixture 的 init 成功或 fail loud，且没有未管理写入；
- 重复 init/normalize 幂等；
- dry-run 与 apply 的文件计划一致；
- pure init 后 `detect` 非 strict 通过；`detect --strict` 只在 filled-authoring/pilot-copy fixture 上要求通过；纯 init 的 TODO exit 3 作为预期记录；
- 已有 `.claude` 的 fixture 在 review + `normalize --fix` 后记录备份和结果；
- 旧生成物 fixture 一次 normalize 升级；
- local no-origin/no-git 的 gate 结果被记录并作为 P1 triage，不伪装成 gate PASS；
- 版本固定、无 npm link 污染；
- P0/P1 问题全部关闭或有明确发布阻断记录。

### WS7：文档、Agent Note 和发布

- 文档说明：
  - DAB version pin / `DAB_BIN` / CI recipe；
  - 常规升级契约：升级 DAB 后一次 `dab normalize`，不是重新 adoption；
  - `change.ignore` 的治理路径风险；
  - 多命令 gate 语义；
  - adoption 未跟踪提示；
  - `PASS (warnings)` 语义。
- Agent Note 记录 pilot 发现、替代方案和验证边界。
- 更新 `AGENTS.md`、README、roadmap、CHANGELOG 和 superpowers 索引。
- 0.2.1 发布边界：真实项目加固，不证明 L3；L3 仍需真实 harness。
- 不在本计划中发布 L3 或 L4。

## 6. 建议顺序

1. WS1 版本契约（P0）。
2. WS2 治理 ignored（P0）。
3. WS3 多命令 gate（P1，真实项目阻塞）。
4. WS4 adoption 未跟踪（P1）。
5. WS5 gate 结果语义（P1）。
6. WS6 本地 adoption matrix（P0/P1 验证）。
7. WS7 文档和 0.2.1 发布准备。
8. WS8–WS16 pilot 反馈项（需 spec 更新后决定是否进入 0.2.1；WS11/WS12 是 gate 可信度优先项，WS13/WS14/WS16 是 adoption 体验优先项）。

WS1/WS2 可以同一个 PR；WS3 单独 PR，因为会改 gate schema 和 runner；WS4/WS5 可以合并；WS6 必须在 0.2.1 发布前完成，并覆盖 baseline 与 hardening 后两轮。

## 7. Pilot 验收

在干净环境中重新跑 pilot，不使用 npm link：

- 使用已发布 0.2.1 或本地 tarball，通过 `DAB_BIN` 固定版本。
- `dab detect --strict` 与生成物版本一致，达到 22/22。
- `dab-check` 的 source gate 校验 `DAB_BIN` 版本，不匹配时失败。
- `change.ignore` 如果包含治理路径，`dab detect`/runner 明确 WARN/FAIL。
- iOS 与 Android 的 test/build 命令都进入 gate；失败时不会显示为无警告 PASS。
- 未提交的 `dab.yaml`/`.agents` 在 CI 前会提示 `adoption.source-untracked`。
- `node scripts/dab-check.mjs` 在没有 `--strict` 且 code 命令 WARN 时显示 `PASS (warnings)`，不显示裸 PASS。
- 区分一次性 pilot clean re-adoption（source 未提交、dev link）与普通已 adoption 项目的升级；后者必须通过一次 `dab normalize` 完成。
- WS6 adoption matrix 覆盖不同项目类型；pilot clean re-adoption 只是其中一个 fixture，不是完整 adoption 验证。
- 不产生 L3 evidence 声明；L3 仍待真实 harness、三个真实任务和人工 review。

## 8. 已由 spec 固定的决策

本节不再保留开放问题；实现以 [spec](../specs/2026-12-03-real-project-hardening-design.md) 为准：

- 版本记录在 `dab.yaml.generated.dabVersion`；snapshot 版本是生成物，可由 normalize 更新，不要求与 manifest 同步一致。
- 当前 DAB 低于或高于生成版本时 `--strict` 失败；普通模式给出明确诊断；旧 DAB 的 normalize 在写入前失败，不能降级。
- `DAB_BIN` 非空不回退；项目本地 `node_modules/.bin/dab` 优先于固定版本 npx；PATH 裸 `dab` 不参与选择。
- 治理路径使用固定集合 `change.governance-ignored`，包含 `AGENTS.md`、docs practice files、`.agents`、`.github`、`dab.yaml`、`.gitignore` 和 gate scripts；required FAIL，check/advisory WARN，`--strict` FAIL。`ignore` 优先于 `paths`。
- 多命令使用 `command: string | string[] | null`，保留 `xcodebuild`；数组命令名为 `dimension[index]`；`timeoutMs` 是维度总预算。
- 非 git 项目报 `adoption.git-unavailable` info，不伪造已跟踪。
- 未跟踪或 gitignored DAB source 使用 `adoption.source-untracked` warning，`--strict` FAIL。
- gate `enforced` 遵循 `required || (strict && !off)`；普通 check/advisory warning 为 `PASS (warnings)`，strict 为 FAIL。
- per-command/gate 状态保留 `PASS`/`WARN`/`FAIL`/`CONFIG`/`ERROR`/`TIMEOUT`/`SKIP`；CONFIG/ERROR 保持 exit 2，TIMEOUT 为 fail。

## 9. 验收标准

- 版本契约有测试和清晰的 CLI 诊断。
- WS6 adoption matrix 完成 baseline 和 hardening 后两轮；所有 fixture 的 init、幂等、dry-run/apply 一致性、detect 结果有记录；P0/P1 问题关闭或有明确阻断记录。
- 已 adoption fixture 从 0.2.0 生成物升级到 0.2.1，只需一次 `dab normalize`，无需清理重跑。
- 治理 ignored 不再能静默消除 unclassified 警告。
- 多平台命令有可执行 gate 配置和 runner 测试。
- 未跟踪 DAB source 有 warning。
- gate 结果区分 PASS/PASS (warnings)/FAIL。
- 若 WS11 纳入 0.2.1：manual-only CI 有 `verification.ci-manual-only` 诊断和 fixture；若 WS12 纳入：notes-only 治理路径有 `change.governance-unchecked`，默认 ignore 不再隐藏治理配置。
- 若 WS13 纳入：uninitialized dry-run 与 apply 的 settings 阻断一致；若 WS14 纳入：minimal AGENTS 不引用未创建的文件/skill。
- 若 WS16 纳入：有 warning 时 `nextActions` 不为空，checklist warning 行带 next，adoption/CI 动作去重。
- 文档、Agent Note、0.2.1 changelog 和 roadmap 同变更更新。
- `pnpm test`、`pnpm typecheck`、`pnpm doc-sync`、`pnpm build`、`node scripts/dab-check.mjs --strict` 通过。
- 不声称 L3 或 L4 已通过。

## 10. 2026-12-04 pilot feedback backlog

来源：Orca session `028eac09-554c-4022-b488-becac706787e`，项目 `jingyang-habit-coach-app`。会话状态 `done`，未 commit，未运行昂贵 build/test。

### 观察结果

- `AGENTS.md`、`docs/AGENTS.md`、`docs/architecture.md` 已由 authoring skills 补齐；19 个 TODO 清除。
- `normalize` 写入 `generated.dabVersion: 0.2.1`。
- `dab detect --strict`：exit 3，17/31，0 errors，14 warnings，1 info。
- 12× `adoption.source-untracked`：AGENTS.md、dab.yaml、`.agents/**`、docs practice files。
- `verification.commands-empty`：`.agents/gates.yaml` 的 code commands 为空。
- `verification.ci-missing`。
- `change` gate：warn，unclassified `.agents/adapters`、`.agents/gates.yaml`、`.agents/policies`、`.gitignore`。
- 会话使用 `npx @saydone/dab` / `command -v dab`，依赖本机 global link；没有使用显式 `DAB_BIN`。
- L1 未完成（source 未提交），L2 未完成（无真实 code commands/测试），L3 未开始。

第二个 pilot：Orca session `5b446696-9d92-44c7-99ee-3aa1e794c652`，项目 `geoclar-java`。

- `dab detect --strict`：33/33，0 warnings；真实 `./mvnw test` 和 build 通过；DAB source 已 commit。
- CI workflow 的 DAB job 只在 `workflow_dispatch` 触发，但 `verification.ci-missing` 已消失。
- `.agents/**`、`.github/**`、`.gitignore` 被放入 `change.paths.notes`，change gate 因此 PASS；治理变化没有进入 tests/docs 检查。
- CI 安装 `@saydone/dab@0.2.1`，但 npm 仍只有 0.2.0；本地 33/33 依赖 global link。
- `.claude` 生成目录已从 git 跟踪移除；`.claude/commands` 仍保留，属于项目自定义内容。

第三个 pilot：Orca session `4e892ece-cddb-4ee6-b452-837d9cee8b49`，项目 `geoclar-admin`。

- `dab detect --strict`：25/26（96%），0 errors，1 warning（`verification.ci-missing`），1 info。
- DAB source 已提交，分支 `chore/dab-adoption`，commit `54756c2`。
- 未 push、未改 CI、未运行 `pnpm lint` / `pnpm build`；lint/build 只是 advisory。
- `normalize --dry-run` 在 uninitialized 阶段 exit 0 且无诊断，实际 apply exit 3（`claude-settings.unmanaged`）；dry-run/apply parity 失败。
- minimal adoption 生成的 `AGENTS.md` 引用未创建的 `.agents/rules/testing.md`、`.agents/rules/generated-files.md` 和 `feature-delivery` skill；agent 手工移除。
- `AGENTS.md` 仍引用 `.claude/rules/*`，而规则已迁移到 `.agents/rules/`。

第四个 pilot：Orca session `c1331d2c-e120-4889-9cff-b9f1c8da4584`，项目 `geoclar-portal`。

- `dab detect --strict`：exit 3，27/40，0 errors，13 warnings，1 info。
- 12× `adoption.source-untracked`，1× `verification.ci-missing`。
- `detect --json` 的 `nextActions` 为空；checklist 中的 warning 也没有 next。
- CI 有 push/PR workflow，但没有 DAB step。
- `pnpm test` 仍未运行；gate 没有实际执行。
- 未 commit、push 或 merge；DAB source 仍是 untracked。
- AGENTS.md 从 161 行收敛到 87 行，架构事实移入 docs/architecture.md；normalize 刷新了 stale manifest。

### P1：嵌套 iOS/Android 项目扫描

项目结构为 `src/ios/Minis.xcodeproj`、`src/android/gradlew`，scanner 没有生成任何 code commands，导致 gate 的 `code` 维度和真实构建/测试脱节。

拟增加 **WS8 nested stack detection**：

- scanner 识别嵌套的 Xcode/Gradle/Android 目录，或使用显式项目根；
- gate starter 使用识别到的命令；
- 至少报告 `scan.nested-stack-unresolved`，而不是静默生成空 commands；
- 增加嵌套 iOS/Android fixture。
- 该改动改变 scanner 契约，需先更新 spec。

### P1：Starter 未分类 DAB 治理路径

pilot 没有显式 `change.ignore`，但 change gate 仍对 DAB authored files 报 unclassified：

```text
.agents/adapters/claude-code.yaml
.agents/gates.yaml
.agents/policies/project.yaml
.gitignore
```

拟增加 **WS9 starter governance classification**：

- 首次生成的 `change.paths` 默认包含 DAB governance paths；
- 至少覆盖 `.agents/**`、`.gitignore`、`dab.yaml`、gate scripts 和 `.github/**`；
- 与 `change.governance-ignored` 配合：分类不是 ignore，不能隐藏变化；
- 增加 starter/detect 测试。
- 该改动改变 starter 契约，需先更新 spec。

### P2：Aggregate adoption source warnings

12 个 `adoption.source-untracked` 各自占一个 checklist/warning，淹没了 `commands-empty` 和 `ci-missing`，并使 score 明显偏低。

拟增加 **WS10 adoption source aggregation**：

- 按 DAB source root 聚合成一条诊断；
- message 或 structured field 列出路径；
- 仍让 `--strict` 失败；
- 增加多路径测试。

### P1：CI manual-only 假绿

`geoclar-java` 的 `.github/workflows/docker-build.yml` 只有：

```yaml
on:
  workflow_dispatch:
```

但 DAB 的 CI 检查只看到 `dab-check` 文本，不判断 trigger。项目因此得到 33/33，但 PR/push 不会运行 gate。

拟增加 **WS11 CI trigger verification**：

- 解析 `.github/workflows/*.yml` 的 `on` 和 job/step；
- 有 DAB step 但没有 `push`/`pull_request`/`merge_group` 时报告 `verification.ci-manual-only`；
- 该 warning 在 `--strict` 下失败，next 指向编辑 workflow；
- 没有 DAB step 仍报告 `verification.ci-missing`；
- 增加 manual-only、push、pull_request、无 DAB step 的 fixture。
- 该改动改变 CI 检查契约，需先更新 spec。

### P1：治理路径只分类到 notes

`geoclar-java` 把 `.agents/**`、`.github/**`、`.gitignore` 放入 `change.paths.notes`，change gate 通过，但 notes 不参与 tests/docs 检查。

拟增加 **WS12 governance classification guard**：

- 治理配置路径只命中 `change.paths.notes`、没有进入 `code`/`docs` 时，报告 `change.governance-unchecked`；
- `required` 报 error，`check`/`advisory` 报 warning，`--strict` 失败；
- 不能把 `.agents/notes/**` 当作治理配置；decision notes 仍合法；
- 从 `DEFAULT_CHANGE_IGNORE` 移除 `dab.yaml`、gate scripts 等治理路径的默认隐藏；
- 首次 starter 的 `change.paths.code` 默认包含治理配置路径；
- 增加 detect/starter/default-ignore 测试。
- 该改动改变 change classification 契约，需先更新 spec。

### P1：normalize dry-run/apply parity

`geoclar-admin` 的 uninitialized adoption 出现：

```text
normalize --dry-run -> exit 0, no claude-settings.unmanaged
normalize apply     -> exit 3, claude-settings.unmanaged
```

已用临时项目复现。dry-run 在 minimal adoption 阶段提前返回，没有执行 apply 时才会触发的 target/settings 预检。

拟增加 **WS13 settings preflight parity**：

- uninitialized/partial dry-run 也预检已有 `.claude/settings.json`；
- 或在 adoption preparation 阶段统一产生 `claude-settings.unmanaged`；
- dry-run 和 apply 的 blocking diagnostics 必须一致；
- 增加 uninitialized + unmanaged settings 的 parity 测试。
- 该改动改变 normalize 预检契约，需先更新 spec。

### P1：minimal adoption 的 AGENTS dead references

minimal source 生成的 `AGENTS.md` 引用了只有 full profile 才创建的：

```text
.agents/rules/testing.md
.agents/rules/generated-files.md
feature-delivery skill
```

`geoclar-admin` 的 agent 只能手工移除。拟增加 **WS14 minimal AGENTS template**：

- minimal adoption 使用简化 AGENTS 模板，不引用 full-profile 文件；
- 或 minimal source 同时创建被引用的 rules/skills；
- 增加 uninitialized normalize 的 dead-reference 测试。
- 该改动改变 minimal adoption 模板，需先更新 spec。

### P2：AGENTS 引用 `.claude/` 路径

`geoclar-admin` 的 `AGENTS.md` 仍引用 `.claude/rules/*`，而规则已迁移到 `.agents/rules/`。拟增加 **WS15 generated-path reference warning**：

- `AGENTS.md` 引用 `.claude/` authored path 时报告 warning；
- hint 指向 `.agents/` 对应路径；
- 不阻断已存在的 symlink 引用，但要求作者确认；
- 该改动是 detect 增量检查，需 spec 更新。

### P1：Warning 没有 nextActions

`geoclar-portal` 有 13 个 warning，但 `detect --json`：

```json
"nextActions": []
```

checklist 中 adoption/CI 的 warning 也没有 `next`。结果是 agent 必须自己推断“提交 DAB source”和“补 DAB CI step”。

拟增加 **WS16 actionable warning next actions**：

- `adoption.source-untracked` 的 next 指向 commit/review DAB source；
- `verification.ci-missing` 的 next 指向加入 `node scripts/dab-check.mjs --strict`；
- 同一动作在 `nextActions` 中去重；
- checklist 的 warning 行也要带 next；
- 增加 `nextActions` 和 checklist 的测试。
- 该改动改变 detect 输出契约，需先更新 spec。

### P2：本地 CLI 和发布后 CI 固定方式

本地测试阶段不作为 blocker。当前目标是先用 local build/link 完成 pilot，再发布正式版本；`DAB_BIN` 只作为发布前/纯净 CI 的可选固定方式，不纳入本地 pilot 的优化重点。

发布后 CI 使用已发布版本，或在发布前用本地 tarball/`DAB_BIN`；不能依赖 npm link。最终 pilot prompt 可以显式给出本地路径，但这不是 0.2.1 的本地优化项。

### 处理顺序

1. 先决定 WS8/WS9/WS11/WS12/WS13/WS14/WS15/WS16 是否纳入 0.2.1；这些都需要 spec 更新。
2. WS10/WS16 可独立做，只改诊断聚合和 nextActions；WS13/WS14/WS16 应优先于发布。
3. 本地 pilot 继续使用 local build/link；DAB_BIN 不作为本地 blocker，发布后再处理 CI 固定版本。
4. 当前 pilot 先由人决定是否提交 DAB source、补 code commands 和 change paths；DAB 不自动 commit。
5. 本 backlog 不改变现有 0.2.1 实现状态，也不声称 L3。
