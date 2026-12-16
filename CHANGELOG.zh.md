[English](CHANGELOG.md) | 中文

# 变更日志

## 0.2.4 — 2026-12-16

- 为 `dab-self-governance` 增加 DAB 版本检测和更新指引：当前 DAB 落后于项目的 `dab.yaml.generated.dabVersion` 或 skill 固定版本时先更新 DAB，生成物落后时运行 normalize。
- 将 self-governance 指引与 Agent Notes 生命周期、冻结归档、supersession 校验和 `dab-archive-agent-notes` 对齐，并记录可选的 superpowers 工作流共存方式。
- 修复 change-gate 分类优先级，使 `.agents/notes/README.md`、`.agents/notes/AGENTS.md` 和 lifecycle 指南归类为 notes 而不是通用 docs glob，并重新生成 runner。

## 0.2.3 — 2026-12-16

- 新增项目 Agent Note 完整生命周期：`proposed`、`implemented`、`rejected` 和冻结的 `archived/{class}` 路径，支持英文/中文章节别名和双向 `Supersedes`/`Superseded by` metadata 校验。
- 新增共享 Agent Note 与归档校验器，由 DAB `doc-sync`、项目 `dab detect` 和 `dab notes` 共用；默认检查活跃 note 链接和归档 manifest 完整性。
- 新增 `dab notes verify` 和 `dab notes archive <path>`，支持 `Archived: YYYY-MM-DD`、companion 文件移动、入站链接修复/拒绝、append-only SHA-256 归档 manifest 和失败回滚。
- 新增 lifecycle/supersession/archive 指南、managed guide marker、`.gitkeep` class seed 和 0.2.2 指南精确模板迁移；修改过的指南保留并报 `practice.notes-guide-stale`。
- 新增受管 `dab-archive-agent-notes` skill，并更新 `dab-decision-notes`。
- 修复 change gate 路径匹配，使 `.gitkeep` 和嵌套 dotfile 由 `.agents/**` / `.agents/notes/**` 分类，而不是 unclassified。

## 0.2.2 — 2026-12-16

- 新增项目 Agent Notes practice pack。`dab init` 和 `dab normalize` 现在创建 `.agents/notes/README.md`、`AGENTS.md`、`implemented/AGENTS.md`、`archived/AGENTS.md` 以及初始 `implemented/{architecture,bug-fix,process}` 目录；生成的指南遵循项目 docs 语言。
- 为任何 DAB 规划后仍为空的目录添加 `.gitkeep` marker，使 adoption 目录和 class 目录能在干净 checkout 中保留。
- 扩展 `dab detect` 校验项目 Agent Notes。记录必须位于 `{lifecycle}/{class}/YYYY-MM-DD-topic.md`，带匹配的 `Status:` 和必需章节（英文或中文标题）；flat 或格式错误的记录是错误，缺失指南报告 `practice.notes-missing`，由 `dab normalize` 修复。
- 更新受管 `dab-decision-notes` skill 和生成文档模板，加入 lifecycle/class 指南与冻结归档位置。

## 0.2.1 — 2026-12-04

- 完成 DAB 仓库治理收尾：`main` 需要 pull request 和 `verify` 检查，禁止 force push 和删除，并在文档中明确 branch protection 是托管配置而不是生成产物。
- 为 initialized gate-config normalize 的 `agentActions` 审批增加命令级覆盖；单元测试覆盖 global、importable、初始化、`--fix` 和 dry-run 边界。
- 记录 `run.json` format v2 迁移规则：旧记录以 `eval.run-version-unsupported` 失败，必须重新记录，不能手改版本号。
- 修复生成的 gate starter 的 `change` base 解析：使用实际存在的 `origin/main`、`origin/master`、`origin/HEAD`、本地 `main`/`master` 或 `HEAD`。没有 remote 的本地 git 仓库现在使用真实的本地 base；非 git 或空仓库写入 `change.mode: off`，而不是生成会以 `CONFIG` 失败的 base。已有 authored gate 配置不会被改写。
- 新增 DAB 版本契约。`dab init` 和 `dab normalize` 记录 `dab.yaml.generated.dabVersion`；`dab detect` 报告缺失、较旧或较新的版本，并让 `--strict` 失败；`dab normalize` 拒绝降级生成物。生成的 gate runner 使用 `DAB_BIN`、项目本地 `node_modules/.bin/dab` 或固定版本的 `npx --no-install @saydone/dab@<generated.dabVersion>`，并把缺失或不匹配的版本报告为 `CONFIG`。
- 新增 `change.governance-ignored`：被 `change.ignore` 隐藏的治理路径在 `required` 下报错，在 `check`/`advisory` 下告警；`--strict` 会失败。self-governance skill 要求 agent 在 `change.paths` 中分类治理路径，而不是 ignore。
- 新增 G1 治理完整性：生成的 starter 把治理路径分类到 `change.paths.code`；只分类到 `change.paths.notes` 的治理配置报告 `change.governance-unchecked`；默认 ignore 不再隐藏 `dab.yaml`、gate scripts 或受管 gate skills。
- 新增 G2 CI 证据：解析 GitHub workflow 的 DAB step 和 trigger。缺少 DAB 接线报告 `verification.ci-missing` 并带 next action；只有手动触发的 workflow 报告 strict-fatal 的 `verification.ci-manual-only`；DAB workflow 的 YAML 无法解析时报告 `verification.ci-unparseable`；push/pull_request/merge_group 的 workflow 通过。
- 新增 G3 adoption 可行动性：`adoption.source-untracked` 按 source root 聚合，带 structured paths 和 review/commit next action；`--strict` 仍会失败。不可读 source 和 git 错误有独立诊断；tracked 指 committed `HEAD`，不是仅 staged。
- 新增 G4 首次 adoption 正确性：uninitialized/partial `dab normalize --dry-run` 与 apply 一致预检未管理的 `.claude/settings.json`；minimal adoption 使用不引用 full-profile rules/skills 的 AGENTS 模板；AGENTS 链接到生成的 `.claude/` 路径时报告非 strict 的 `instructions.generated-reference`。
- 新增多命令 gate 条目。`code.commands.<dimension>.command` 接受非空字符串数组；runner 以 `test[0]` 等稳定名称执行每条命令，可选 `timeoutMs` 是该维度的总预算，并产生 `TIMEOUT`/`SKIP` 结果。单命令、`null` 和 `xcodebuild` 配置保持兼容。
- 新增 project-scope `adoption.source-untracked`：未跟踪或 gitignored 的 authored DAB source 会被 `detect` 报告，并让 `--strict` 失败，因为干净的 CI checkout 看不到它。非 git 项目报告 `adoption.git-unavailable` info。
- 新增 gate 结果语义：存在非 strict 的 check/advisory warning 时输出 `GATE RESULT PASS (warnings)`；JSON 增加顶层 `status`（`pass`、`pass-with-warnings`、`fail`、`skip`），以及每个 gate 的 `mode`、`enforced`、`warnings`；预算耗尽的命令报告 `TIMEOUT`。退出码仍为 `0`/`1`/`2`。
- 修复 `dab normalize --dry-run` 的 `.gitignore` 计划：managed block 创建或更新时 `gitignore.changed` 不再始终返回 `false`；实际 apply 原本已会更新文件。
- 更新 v0.2.0 的发布/roadmap 状态，并明确 L3 evidence gate 仍待真实 harness 运行和人工 review。
- 不新增 CLI command、schema 或 runtime 能力。

## 0.2.0 — 2026-12-01

- 新增 `dab run --record`，记录单个项目任务。它在 detached task worktree 和 clean verification worktree 中运行项目提供的 harness，校验 JSONL harness 事件，并记录尝试、工具、权限、预算、人工干预、diff、scope、protected change、setup 和 evidence。
- 新增 `dab eval --suite <id> --compare baseline` 和 `--write-baseline`。它选择每个 task 的最新 run，不回退；只有 verification/scope/feature coverage 完整时才为 `complete`，并派生 canonical `EvidenceReport`。
- 加固任务证据：harness evidence 必须是自报，DAB 验证证据保持独立；setup checkpoint 同时比较 working tree 和 index；harness 自报的 scope violation 会进入报告；`run.json` 使用 format version 2。旧 run 记录必须重新记录。
- 新增受管的 `dab-self-governance` skill、Agent bootstrap 指南，以及结构化 `agentActions`（位于 `dab detect --json` 中）。Agent 可以运行 detect、normalize 和 gate 循环，developer 保留策略、baseline 验收和外部操作职责。
- 新增 authored `evals/suites/` task suite，包含 feature map、setup、allowed/protected scope、automated verification 和 reference tasks。验证使用 base-safe 的 tests/helpers/fixtures，并把 protected change 标记为 `untrusted`。
- DAB 仍是控制面：不运行模型、agent loop、goal loop 或 PR 集成。Reference tasks 只验证 recorder/eval 契约；L3 evidence gate 仍待真实 harness 运行和人工 review。

## 0.1.5 — 2026-11-30

- 加固可选的 `change` gate。未分类路径现在会让 `required` 失败，并在 `check`/`advisory` 下产生 warning；本地 diff 纳入未跟踪文件；git 路径使用 NUL 分隔；治理文件不再默认 ignore。运行 `dab normalize` 更新未修改的较旧 runner；被修改、较新和无版本的 runner 保留旧行为。
- DAB 自己的 CI 现在用本地构建的 binary 运行 `node scripts/dab-check.mjs --strict`。项目仍自行负责 CI 接线；DAB 不生成 CI 文件。
- `dab detect` 推荐 `superpowers@claude-plugins-official` 插件。已安装并启用时报告 OK；缺失或禁用时报告非 strict warning，并给出 install 或 enable 命令。DAB 从不安装插件，也不保存插件状态。
- 仍可把 `change.mode` 设为 `off` 或移除 CI runner；`paths.code` 不是 branch protection 或外部审计边界。
- 没有 schema 变更，也没有新增 `dab` 命令。

## 0.1.4 — 2026-11-30

- 新增 provider-scoped facts。Agent、skill 和 rule 支持可选的 `providers` 列表；未声明时为 common fact，声明后只适用于列出的 target。Claude adapter 现在只投影适用事实，并把被排除的事实报告为 `not-applicable`。
- Provider 专属 frontmatter 未声明 `providers: [claude-code]` 时，`dab detect` 会报告并且 `--strict` 失败。`dab policy explain` 和 adoption 也会遵守 provider scope；reviewer agent 声明 `providers: [claude-code]`，因为它使用 `permissionMode: plan`。
- 新增受管 `dab-agents-writing` authoring skill，用于根 `AGENTS.md` 的项目事实和真实命令。根命令 TODO 现在会出现在 Instructions 组，next 为 `use dab-agents-writing`；skill 会删除仓库无法证明的命令，而不是发明命令。
- 项目门禁新增可选的 `change` gate。它用 base ref 比较已提交、已暂存和未暂存路径，分类 `code`/`tests`/`docs`/`notes` 路径，并在 code 变更缺少配置的 tests 或 docs 时报告。没有 `change` 的配置视为 off；生成的 starter 为 advisory；`required` 需要显式选择。未跟踪文件不进入 diff，`DAB_CHANGE_BASE` 覆盖 base。
- `dab detect` 只报告解析后的 `change` mode、checks 和 base，不运行 `git diff`；没有 `change` 的旧配置和旧快照保持有效。
- DAB 现在用 tests 和 docs 检查 dogfood 一个 advisory `change` gate。
- 记录门禁从 `behavioral` 提升到 `check` 和 `required` 的路径，补充把重复 review 纠正转成检查的指引，并扩展 v0.2 L3 证据要求：feature map、evidence artifacts、verification depth、生成/验证成本拆分、revert rate 和 follow-up fixes。

## 0.1.3 — 2026-11-27

- 新增项目门禁：authored `.agents/gates.yaml`、生成的 `scripts/dab-check.mjs` 和 `scripts/dab-gates.json`，以及执行固定 `dab detect --strict` source gate 和已配置 code、docs 命令的 runner。门禁 mode 为 `required`、`check`、`advisory` 和 `off`；runner 退出码为 `0`、`1` 和 `2`。
- `dab init` 和 `dab normalize` 创建缺失的门禁产物，更新未修改的较旧 runner 和过期快照，并保留被修改、无版本和较新的生成文件且产生 warning。无效门禁配置会阻止所有写入。
- 新增 Java Maven、Java Gradle、Android、iOS SwiftPM 和 iOS Xcode 技术栈检测，优先 wrapper，Android 优先于 Gradle，SwiftPM 优先于 Xcode。Xcode 只从显式的 shared scheme 和 destination 或 Fastlane 命令解析；在配置之前不猜测并报告 `CONFIG`。
- `dab detect` 增加 project-only 的 `Verification` 组，为 config、runner、快照和命令接线提供 strict 映射；缺失或过期产物会让 `--strict` 失败，而被修改、无版本和较新的产物、空命令集和缺少 CI 接线保持非 strict。
- DAB 不生成 CI 文件，也不为 `dab` 增加门禁命令。项目在自己的 CI provider 中调用 `node scripts/dab-check.mjs --strict`；DAB 自己也 dogfood 同一个 runner。
- GitHub Release 正文现在支持中英文：release workflow 组合英文 `CHANGELOG.md` 和中文 `CHANGELOG.zh.md` 的对应版本章节，通过 `node dist/release/cli.js`，使用 `--notes-file` 写入，并在重跑时刷新已有 Release。

## 0.1.2 — 2026-11-24

- `dab init` 默认写入 `profile: generic` 和 `docs.language: auto`。`--profile generic|feature` 选择 manifest profile；`feature` 是行为相同的兼容别名。`docs.language` 接受 `auto`、`en` 或 `zh`；`auto` 从项目内容和 locale 解析，并在人类输出和 JSON 中报告 `{ value, source }`。
- `dab init` 和 `dab normalize` adoption 不再生成高级 `.agents/hooks/` 或 `.agents/memory/` 文件；generic profile 聚焦漂移检测/修复，以及 docs、notes 和 skills 纪律。已有的 authored hooks 和共享记忆保持不变：hooks 仍会被校验并在适用时编译，记忆仍会被保留和校验；缺失时 `dab detect` 会省略它们的 checklist 组。
- `dab init` 和 `dab normalize` 生成单语 `docs/AGENTS.md` 和 `docs/architecture.md`，不生成 `.zh.md` 或 `.i18n.yaml` 配对，并安装 `dab-doc-writing`、`dab-architecture-writing` 和 `dab-decision-notes` authoring skills。已有 docs 和 skill 目录永不被覆盖；受管 `dab-*` skills 仅在 marker hash 证明其未被修改时更新。
- Authoring skills 现在来自 npm 包内发布的 canonical `skills/<name>/SKILL.md` 模板。已安装的 `.agents/skills/dab-*` 副本带 `<!-- dab-skill: <name>@<version> sha256=<hash> -->` 标记，其 hash 覆盖移除 marker 后的 body；DAB 直接读取包内模板，从不调用 `npx skills` 或网络安装器。
- `dab normalize` 现在在 target planning 之前管理已安装的 `dab-*` skills：创建缺失 skills，更新 marker 版本较旧且未修改的副本，并在无 hash 的 legacy marker 去掉后 body 与当前模板一致时迁移它。它会保留并警告已修改 body、较新或无法比较的版本、不同的 legacy body、缺失 marker 和指向其他 skill 的 marker，且受管更新不创建备份。`dab detect` 报告对应状态：`practice.skill-stale` 仍为 strict，保留类状态不会让 `--strict` 失败。`normalize --json` 新增 `practices.skills.updated`、`migrated`、`modified`、`newer`、`legacy`、`unversioned`、`markerMismatch` 和 `concurrent`。
- 受管 skill 写入会在写入前立即重新读取目标并校验计划的 marker、版本和 body hash。planning 之后被修改、删除或新建的文件会以 `practice.skill-concurrent-change` warning 保留；缺失 skill 使用独占创建，因此并发文件不会被替换。
- `.agents/skills/dab-*/SKILL.md` 上的 root 内符号链接现在是受管的 `practice.skill-path` 错误；只有所在 skill 目录可以是 root 内符号链接。受管更新要求稳定的数字 DAB 版本，因此 prerelease DAB 版本会保留已安装 skills 而不是更新它们。
- `dab init` 现在会把可导入的物理 `.claude/skills/dab-*` 目录标记为 pending，跳过对应的 authoring 模板，并把 import 留给 `dab normalize`；非目录条目以 warning pending 报告为 `practice.skill-import-conflict`，不提供 import 提示。它从不写入或替换该物理条目。
- Generic skeleton 不再生成 `.agents/rules/docs-bilingual.md`；已有的 authored 规则会保留，并以 `practice.docs-bilingual-policy` 对缺失的单语 docs 做 policy skip。已有 docs 作为 skipped 保留，悬空的 docs 路径不会阻断它们。Authoring skills 和 target 写入继续。
- `dab normalize` 在 target planning 之前为未初始化、partial 和已初始化 project scope 补齐缺失的实践文件。`--json` 为 project scope 追加 `practices`，包含 `profile`、`mode`、`language`、`created`、`skipped`、`policySkipped`、`directories`、`skills` 和 `diagnostics`；dry run 和 practice 写入前被阻断的运行保留计划条目，被后续 target 失败阻断的运行报告已写入的文件，global scope 省略该对象。
- Practice 路径校验拒绝逃逸符号链接、特殊文件和不可读 target。已有 docs 必须是可读普通文件或指向它的仓库内符号链接；skill 目录必须是真实目录或指向具备读与搜索权限目录的仓库内符号链接。`.agents/rules` 或 `.agents/skills` 处的普通文件在 `init`、`normalize` 和 `detect` 中是受治理的诊断，而不是内部错误。`.agents/agents`、`.agents/hooks`、`.agents/memory`、`.agents/notes`、`.agents/policies` 或 `.agents/adapters` 处的普通文件、悬空链接、访问拒绝或符号链接循环是受治理的 `path.conflict`，project 和 global 运行都会在写入或发现之前阻断。缺少读与搜索权限的 source parent 同样受治理；best-effort secret scan 可能跳过不可读子树，但访问错误由 parent probe 报告。
- 不可读的嵌套 skill 目录会报告为 `skill.unreadable`，而不是静默清空所有 skill 事实。同级 skills 仍会被校验和投影，`init`、`normalize` 和 `detect` 绝不会把项目报告为健康；该次 `normalize` 不会写入任何 Claude target 输出。
- `dab normalize` converge 在 `AGENTS.md` 存在时从生成的 `docs/AGENTS.md` 链接它，缺失时省略 `AGENTS.md` 链接。
- `dab detect` 增加 `Documentation` 组和 `Skills` 中的 authoring skill 条目，检查链接、行首 TODO 标记、空架构章节和 skill 版本标记。缺失的实践文件、TODO、空章节和落后 skills 会让 `--strict` 失败；双语 policy skip 和保留类 skill 状态保持信息性。
- DAB 现在 dogfood 实践层：自身的 `docs/AGENTS.md` 指南和 `dab-*` authoring skills 位于 authored source tree，并由 `dab detect` 检查。
- `dab detect` 为未初始化、partial 和已初始化的 project/global scope 输出只读 checklist，包含 `[OK]`、`[MISSING]`、`[WARN]`、`[ERROR]` 和 `[IMPORTABLE]` 状态、score 和 next actions；JSON 追加 `scope`、`root`、`phase`、`profile`、`checklist`、`score` 和 `nextActions`。已初始化 scope 也会把可导入的物理条目报告为 importable，而不是 unmanaged 或 physical-copy 漂移。
- 未初始化和 partial 的 `dab detect --json` 结果现在是完整 checklist 对象，包含 `ok: false` 和 `exitCode: 2`，不再使用错误信封；`schemaVersion` 仍为 `1`。
- `dab normalize` 采用缺失的最小 source，并把物理 `.claude/agents` 和 `.claude/skills` 条目导入 `.agents`，将原文件备份到 `.dab/backups/` 后替换为逐项符号链接。非法 import 会阻止所有写入，`--fix` 仍只处理非 import 冲突。
- `dab normalize --dry-run` 列出 import、backup 和 symlink 动作以及计划备份路径；真实运行时人类输出也会显示 adoption source 动作、import 动作和备份。
- Managed projection 符号链接漂移无需 `--fix` 即可修复；有 authored source 的 unmanaged 条目符号链接由 `--fix` 修复，没有 authored source 的链接需要手动移除。`dab init` 从不导入现有 `.claude` 条目。
- Global scope 获得相同的 checklist 和 adoption/import 行为；`~/.claude/settings.json` 和 `$HOME/.gitignore` 保持只读，Global source 完全缺失时仍以 `dab init ~/.agents` 作为显式入口。
- `dab init` 仍是一次性 full profile 初始化入口；已有项目使用 `dab detect` 和 `dab normalize`。

## 0.1.1 — 2026-11-23

- 以 `@saydone/dab` 发布 CLI，并增加 GitHub Actions release workflow、npm provenance 和逐 tag 的 GitHub Release。
- `schemaVersion: 1` 已加入每个 `--json` 结果，并拒绝 `--json` 与 `--help` 或 `--version` 组合使用。
- Agent、skill 和 rule frontmatter 现在保留未知顶层字段，并以 did-you-mean 提示发出警告（包含字母转置）；DAB 自有 YAML 仍然严格。
- 增加 `dab detect --strict`，在项目/配置类 warning 时让 CI 失败。
- `dab normalize --json` 包含绝对 `root`；`dab init --json` 包含 `root` 和 `scopeRoot`，生成与 backup 路径相对于它们。
- 统一所有命令的 Windows 平台守卫，并将 normalize 的 Claude Code 版本检查减少为一次。
- 文件与诊断排序不再依赖 locale，使哈希和 JSON 在不同机器上保持稳定。
- `dab --version` 现在从 `package.json` 读取版本。
- 增加相互独立的 project/global scope、v2 manifest 和逐 target 生成记录。
- 增加 target adapter 基础层和 symlink 优先的 Claude Code 指令产物。
- 增加 DAB、DAD 及其嵌套交付层级的中英文概念模型。
- 明确区分已实现的治理能力与计划中的证据能力。
- 将 Roadmap 重排为 DAD 优先，并以真实目标级交付失败作为 DAB 的研究门槛。

## 0.1.0 — 2026-11-16

- 初始 `dab` CLI，包含 `init`、`detect`、`normalize` 和 `policy explain`。
- Claude Code-first adapter，生成确定性的 `.claude/settings.json` 和逐项符号链接。
- 生成 `.claude/CLAUDE.md` 导入垫片，兼容 AGENTS.md。
- 双语文档门禁，覆盖配对、链接、排版、预算和 Agent 决策记录。
- 共享策略与 Claude Code adapter 分层，采用 deny 优先编译。
