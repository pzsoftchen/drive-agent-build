# 0.2.1 真实项目加固实现计划

状态：WS1–WS5、G1–G4 已实现；G5 推迟到 0.3。Spec：[0.2.1 真实项目加固设计](../specs/2026-12-03-real-project-hardening-design.md) 已加入 G1–G4。0.2.1 已于 2026-12-04 发布为 `v0.2.1`；PR #28、#29、#30 已合入，PR #29 的 gitignore dry-run 修复包含在发布中。本文档只写实现计划，不包含代码。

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
10. 把四类 pilot 反馈合并为 G1–G4，并在 0.2.1 发布前完成。
11. 将嵌套项目 scanner（G5）和 L3 真实证据留到 0.3。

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
- `scripts/dab-check.mjs` 的 `source` gate 使用 `DAB_BIN`、项目本地 `node_modules/.bin/dab` 或固定版本 `npx`。source gate 不把 snapshot 当作版本权威，而是运行所选 binary 的 `dab detect --strict`，由它按 manifest 执行版本检查；snapshot 只在没有 DAB_BIN/本地依赖时决定 npx fallback 的版本。
- 二进制缺失、不可执行或固定 npx 的 404/网络失败返回 `CONFIG`（exit 2），不执行 source gate。`DAB_BIN` 设置后不读取本地或 npx；项目本地二进制优先于 npx；PATH 中的裸 `dab` 不参与选择。
- `dab detect` 增加 `dab.version-older`/`dab.version-newer`/`config.dab-version-missing`：低版本和缺失在 `--strict` 下失败，高版本 warning 且 `--strict` 失败。snapshot 落后不是 `dab detect` 的版本错误。
- `dab normalize` 在当前 DAB 低于 manifest/生成版本时，写入前以 `dab.version-older` 失败，禁止静默降级；高版本允许升级并同步 snapshot。
- 版本校验必须在 `prepareNormalizeAdoption` 之后、任何 adoption/practice/target 写入之前完成；失败时项目文件和备份保持不变。
- 生成/更新 `AGENTS.md`、`dab-self-governance` skill 和 CI 文档时，使用固定版本或 `DAB_BIN`，不再推荐无版本 `npx @saydone/dab`。
- 未发布版本只能通过 tarball、本地 `DAB_BIN` 或项目 toolchain 使用；文档不得把 npm link 当发布版本。

**Files**：

- `src/model/schemas.ts` / `src/model/types.ts` / `src/model/project-manifest.ts`
- `src/core/version-contract.ts`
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
- snapshot 版本落后于 manifest 时，`normalize` 更新 snapshot；`detect` 不以 snapshot 落后阻断正常升级。
- `DAB_BIN`、本地 `node_modules/.bin/dab` 和固定版本 `npx` 的优先级分别验证；`DAB_BIN` 设置后不回退到本地或 `npx`；PATH 中的裸 `dab` 不参与选择。
- snapshot 落后但 `DAB_BIN` 是匹配 manifest 的当前版本时，source gate 通过；source gate 不把 snapshot 当作版本权威。
- snapshot 落后且没有 `DAB_BIN`/本地依赖时，固定 snapshot 的 npx 可能运行旧版本，`dab detect --strict` 必须以版本诊断失败；先 normalize 才能通过。
- `DAB_BIN` 版本与 manifest 不一致 → source gate 的 `dab detect --strict` 失败；不是静默 PASS。
- `DAB_BIN` 不可执行、二进制无法启动或固定版本 `npx` 404/网络失败 → `CONFIG`/exit 2，不执行 source gate。
- 当前 DAB 低于生成版本 → `dab.version-older`，`--strict` 失败；当前高于生成版本 → `dab.version-newer` warning，`--strict` 失败。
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

1. WS1 版本契约（已实现）。
2. WS2 治理 ignored / change base（已实现）。
3. WS3 多命令 gate（已实现）。
4. WS4 adoption 未跟踪（已实现）。
5. WS5 gate 结果语义（已实现）。
6. WS6 本地 adoption matrix（baseline 与 hardening 后两轮已完成）。
7. WS7 文档和发布准备（部分完成）。
8. G1 治理变化可信度（已实现）。
9. G2 CI 证据可信度（已实现）。
10. G3 adoption source 可行动性（已实现）。
11. G4 首次 adoption 正确性（已实现）。
12. 发布 0.2.1。
13. G5 嵌套 scanner（0.3）。
14. L3 真实任务证据（0.3 及之后）。

G1/G2 是 gate 可信度；G3/G4 是 adoption 正确性和可行动性。四组完成后再发布 0.2.1；G5 不作为 0.2.1 的 release blocker，期间要求项目显式配置 gate commands。

## 7. Pilot 验收

在干净环境中重新跑 pilot，不使用 npm link：

- 使用已发布 0.2.1 或本地 tarball，通过 `DAB_BIN` 固定版本。
- `dab detect --strict` 与生成物版本一致，达到 22/22。
- `dab-check` 的 source gate 校验 `DAB_BIN` 版本，不匹配时失败。
- `change.ignore` 如果包含治理路径，`dab detect`/runner 明确 WARN/FAIL。
- iOS 与 Android 的 test/build 命令都进入 gate（0.2.1 要求项目显式配置；自动 nested scanner 是 0.3）；失败时不会显示为无警告 PASS。
- 未提交的 `dab.yaml`/`.agents` 在 CI 前会提示 `adoption.source-untracked`。
- `node scripts/dab-check.mjs` 在没有 `--strict` 且 code 命令 WARN 时显示 `PASS (warnings)`，不显示裸 PASS。
- 区分一次性 pilot clean re-adoption（source 未提交、dev link）与普通已 adoption 项目的升级；后者必须通过一次 `dab normalize` 完成。
- WS6 adoption matrix 覆盖不同项目类型；pilot clean re-adoption 只是其中一个 fixture，不是完整 adoption 验证。
- 不产生 L3 evidence 声明；L3 仍待真实 harness、三个真实任务和人工 review。

## 8. 已由 spec 固定的决策

本节不再保留开放问题；实现以 [spec](../specs/2026-12-03-real-project-hardening-design.md) 为准：

- 版本记录在 `dab.yaml.generated.dabVersion`；snapshot 版本是生成物，可由 normalize 更新，不要求与 manifest 同步一致。
- source gate 的 DAB binary 由 `DAB_BIN`/本地依赖/固定 snapshot npx 选择；选中 binary 执行 `dab detect --strict`，由 manifest 完成版本检查；snapshot 落后不是 detect 版本错误。
- 当前 DAB 低于或高于生成版本时 `--strict` 失败；普通模式给出明确诊断；旧 DAB 的 normalize 在写入前失败，不能降级。
- `DAB_BIN` 非空不回退；项目本地 `node_modules/.bin/dab` 优先于固定版本 npx；PATH 裸 `dab` 不参与选择。
- 治理路径使用固定集合 `change.governance-ignored`，包含 `AGENTS.md`、docs practice files、`.agents`、`.github`、`dab.yaml`、`.gitignore` 和 gate scripts；required FAIL，check/advisory WARN，`--strict` FAIL。`ignore` 优先于 `paths`。
- G1：starter 默认分类治理配置；治理路径只进 notes 报 `change.governance-unchecked`；default ignore 不隐藏治理配置。
- G2：CI missing/manual-only 都必须有 next；manual-only `--strict` FAIL。
- G3：`adoption.source-untracked` 聚合为一条并带 next。
- G4：dry-run/apply settings 阻断一致；minimal AGENTS 无死引用；`.claude` authored path 报 `instructions.generated-reference`。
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
- G1：notes-only 治理路径有 `change.governance-unchecked`；starter 默认分类治理配置；default ignore 不隐藏治理文件。
- G2：manual-only CI 有 `verification.ci-manual-only`，unparseable workflow 有 `verification.ci-unparseable`，missing/manual-only/unparseable 都有 next action；push/pull_request fixture 通过。
- G3：`adoption.source-untracked` 聚合为一条诊断并带 next action；strict 仍失败。
- G4：uninitialized dry-run 与 apply 的 settings 阻断一致；minimal AGENTS 不引用未创建的文件/skill；`.claude` 引用有 warning。
- 文档、Agent Note、0.2.1 changelog 和 roadmap 同变更更新。
- `pnpm test`、`pnpm typecheck`、`pnpm doc-sync`、`pnpm build`、`node scripts/dab-check.mjs --strict` 通过。
- G5 和 L3 不进入 0.2.1 验收；不声称 L3 或 L4 已通过。

## 10. 四类 pilot 反馈合并与取舍

2026-12-04 决定：采纳推荐选项。G1–G4 进入 0.2.1 发布前范围；G5 进入 0.3；L3 仍单独推进。

### 10.1 证据

| 项目 | 类型 | 结果 | 主要反馈 |
|---|---|---|---|
| `jingyang-habit-coach-app` | iOS/Android app | 本地 22/22；后续 17/31 | 嵌套 Xcode/Gradle 未识别；DAB source 未提交；governance ignore |
| `geoclar-java` | Java/Maven | 33/33，真实 test/build 通过 | CI 仅 manual；治理路径进 notes；0.2.1 未发布 |
| `geoclar-admin` | React/admin | 25/26 | CI 缺失；dry-run/apply 不一致；minimal AGENTS 死引用；未跑 lint/build |
| `geoclar-portal` | TypeScript/React | 27/40 | 13 warnings；`nextActions` 为空；source 未提交；CI/test 未完成 |

### 10.2 合并后的工作流

#### G1：治理变化可信度（0.2.1）

合并前期 pilot 治理忽略反馈：

- 首次 starter 的 `change.paths.code` 默认包含治理配置路径；
- `.agents/notes/**` 仍属于 notes，不算治理配置；
- 治理配置只命中 `change.paths.notes` 时报告 `change.governance-unchecked`；
- `required` error；`check`/`advisory` warning；`--strict` fail；
- 从 `DEFAULT_CHANGE_IGNORE` 移除 `dab.yaml`、`scripts/dab-check.mjs`、`scripts/dab-gates.json`、`.agents/skills/dab-*/**` 等治理路径的默认隐藏；
- 保留项目显式分类权力，但分类不能绕过检查；
- 测试：starter、notes-only、default-ignore、required/strict。

已实现；spec 已记录该组。

#### G2：CI 证据可信度（0.2.1）

合并前期 pilot 的 CI next action 反馈：

- 解析 `.github/workflows/*.yml` 和 `*.yaml` 的 `on` 和 job/step；
- DAB step 识别 `node scripts/dab-check.mjs`、`@saydone/dab` 或 `dab detect`；
- 有 DAB step 但没有 `push`/`pull_request`/`merge_group`（`workflow_dispatch`、`workflow_call`、`schedule`、`workflow_run` 等）：`verification.ci-manual-only` warning；`--strict` fail；
- 有 DAB step 但 workflow YAML 无法解析：`verification.ci-unparseable` warning；`--strict` fail；
- 没有 DAB step：`verification.ci-missing`；
- 这些 CI 诊断都必须有 next：加入 `node scripts/dab-check.mjs --strict`；
- 支持 `push`/`pull_request`/`merge_group`；只有 `workflow_call` 的文件按 manual-only 处理，除非它同时显式声明 push/pull_request/merge_group；
- trigger truth table：`push`/`pull_request`/`merge_group` = automated；只有 `workflow_dispatch`/`workflow_call`/`schedule`/`workflow_run` = manual-only；无 DAB step = missing；
- 测试：manual-only、push、pull_request、merge_group、schedule、`.yaml`、unparseable、missing。

已实现；spec 已记录该组。

#### G3：adoption source 可行动性（0.2.1）

合并前期 pilot 的 source next action 反馈：

- 将 `adoption.source-untracked` 按 source root 聚合成一条诊断；
- 扩展 `Diagnostic.details`（additive）/detect JSON，提供 `details.sourceRoot` 和 `details.paths: [{ path, state: 'untracked' | 'ignored' }]`，message 只保留摘要；
- next 指向 review/commit DAB source，并加入 `nextActions` 去重结果；
- 不可读目录报告 `adoption.source-unreadable`；git 错误/超时报告 `adoption.git-error`；
- tracked 以 committed `HEAD` 为准，staged-only 仍为 untracked；
- `--strict` 仍失败；
- 测试：多路径、忽略路径、非 git info、unreadable、git error、staged-only、next action。

已实现；spec 已记录该组。

#### G4：首次 adoption 正确性（0.2.1）

合并前期 pilot 的首次 adoption 反馈：

- uninitialized dry-run 也预检 `.claude/settings.json`，与 apply 的 `claude-settings.unmanaged` 一致；与计划生成内容字节相同时接受；
- minimal adoption 固定使用简化 AGENTS 模板，只引用 minimal adoption 实际创建的文件和 skill；full profile 才引用 full-profile rules/skills；
- `AGENTS.md` 引用 `.claude/` authored path 时给 `instructions.generated-reference` warning，指向 `.agents/`；
- 测试：dry-run/apply parity、minimal dead references、generated-path reference。

已实现；spec 已记录该组。

#### G5：嵌套项目 scanner（0.3）

合并前期 pilot 的 nested scanner 反馈：

- 识别嵌套 `src/ios/Minis.xcodeproj`、`src/android/gradlew`；
- 或明确报告 `scan.nested-stack-unresolved`；
- 不静默生成空 code commands；
- 测试：嵌套 iOS/Android fixture。

取舍：0.2.1 不做自动 nested scanner；期间要求项目显式配置 gate commands。0.3 再处理，避免 DAB 变成构建系统探测器。

#### G6：发布与版本（0.2.1 发布边界）

- 本地测试继续使用 local build/link；`DAB_BIN` 不作为本地 pilot blocker；
- G1–G4 完成后发布 0.2.1；
- 发布后 CI 可使用正式版本；
- L3 不随 0.2.1 发布。

### 10.3 采纳的取舍

- CI manual-only：warning + `--strict` fail，不做永久 warning。
- 治理路径：默认进入 `code`，notes-only 报 `change.governance-unchecked`；不允许多数治理路径绕过 tests/docs。
- adoption source：聚合 + next action，保留路径细节。
- nested scanner：0.3 自动识别；0.2.1 先依赖显式 gate commands。
- DAB_BIN：本地不阻塞；发布后 CI 使用正式版本。

### 10.4 发布和后续

- 0.2.1：WS1–WS5 已实现；G1–G4 完成并通过测试后再 tag/publish。
- 0.3：G5 nested scanner + L3 真实任务证据；L3 仍需真实 harness、三个任务和人工 review。
- 不把 G5 或 L3 算入 0.2.1 验收，也不声称 L4。
