# 0.2.3 Agent Notes 完整生命周期与归档冻结设计

状态：已批准；实现中。实现计划：[2026-12-16-agent-notes-lifecycle.md](../plans/2026-12-16-agent-notes-lifecycle.md)。前置：0.2.2 项目 notes 脚手架和格式检测（PR #33）。本文档只定义契约和设计，不包含实现代码。

## 1. 问题

0.2.2 已经让项目具备 Agent Notes 的最小闭环：生成 `.agents/notes` 指南、`.gitkeep`、格式检测和 `practice.notes-missing` 修复。但它还没有实现 [Practice Layer 差距登记](2026-11-23-practice-layer-gap-register.md) 中的 G2 完整生命周期：

- 项目只生成 `implemented/{architecture,bug-fix,process}`；`proposed`、`rejected` 和完整 class 集合没有生命周期说明或初始入口；
- `archived/` 只是目录和文字约定，项目校验器跳过 archived，没有 manifest、hash、冻结校验或归档命令；
- DAB 仓库自身和项目使用两套 note 校验器（`src/docs/notes.ts` 与 `src/detect/notes.ts`），英文/中文标题规则和归档规则容易分叉；
- 0.2.2 生成的 notes 指南不是可演进的管理文件，已有项目不会自动获得新的生命周期说明；
- supersession 只有 skill 文字约定，没有可校验的交叉链接或替代关系检查；
- note 内链接没有像 DAB 自身文档那样被项目检测覆盖；
- `x-style-translator` 使用 0.2.2 迁移时发现 change gate 的 `.agents/**` / `.agents/notes/**` 无法匹配嵌套的 `.gitkeep` 等隐藏路径段，DAB 生成的 marker 被报为 unclassified，默认 starter 和自定义 paths 都会踩坑。

`x-style-translator` pilot 直接暴露了前两个问题：flat note 可以通过旧检测，而归档只是“不要编辑”的行为约定；0.2.2 实际迁移又暴露了 dotfile change gate 问题。DAB 需要让生命周期和归档成为仓库内可检查的事实，而不是只存在于 skill 的期望。

## 2. 目标

在 0.2.3 内完成 Agent Notes 的完整生命周期和归档冻结，不推迟到 0.3.0，不引入 memory promote/expiry 或 L3/L4：

1. 定义并校验 `proposed`、`implemented`、`rejected` 三个活跃生命周期，以及独立的冻结 `archived/{class}` 树。
2. 让 `dab init` / `dab normalize` 生成完整生命周期入口、指南和初始归档 manifest，同时不覆盖已修改的项目文件。
3. 为归档建立 manifest、SHA-256 哈希、append-only 规则、冻结校验和受控归档命令。
4. 让 `dab detect`、`dab-check --strict` 和 DAB 自己的 `doc-sync` 使用同一套 Agent Notes 模型和验证器。
5. 为 supersession 和 note 内链接提供可执行的检查；为归档命令提供安全的路径变更、链接修复和失败回滚语义。
6. 保持 0.2.2 已生成 notes 结构、路径、格式和 `.gitkeep` 的向后兼容。
7. 给已有 0.2.2 项目一条确定的升级路径；不自动移动 authored note，不自动归档。
8. 修复 change gate 对 `.gitkeep`/dotfile 的路径匹配，使 DAB 生成的 marker 不产生 unclassified 假阳性，并保持 core/runner/starter 语义一致。
9. 保持 0.3.0 范围不变：memory promote、expiry/supersession 的 memory 部分、其他 roadmap v0.3 加固仍属于 0.3。

## 3. 非目标

- 不实现 `dab memory promote`、memory expiry、memory 与 notes 的合并或跨 harness 行为。
- 不实现 L3 真实 harness 证据或 L4 goal loop。
- 不自动为每次代码变更生成 note，不自动推断 class，不自动判断内容的语义正确性。
- 不自动删除 active note；删除仍由项目 owner/agent 在 review 中完成。
- 不自动修改 `docs/`、`README.md` 或代码中指向 note 的链接；只对 `.agents/notes` 内的活跃 note 链接做受控修复，其他位置由 detect 报告。
- 不生成项目 CI workflow，不自动 commit、push、merge 或 publish。
- 不把冻结 archive 作为安全边界；manifest 防止误改和漂移，但任何能写仓库的人仍能同时修改 manifest 和 note，最终依赖 review/CI 可见 diff。
- 不复制 `deepseek-harness` 的领域内容或全部私有约定；只采用与 DAB 项目侧一致的 lifecycle/class/archive 原则。

## 4. 设计原则

- **Repository is the source of truth.** 生命周期状态、分类、替代关系和归档冻结状态都由仓库内路径、文件内容、manifest 和门禁决定，不依赖外部数据库或会话记忆。
- **Path is state.** 活跃 note 的 lifecycle 和 class 编码在 `{lifecycle}/{class}/` 路径中；归档编码在 `archived/{class}/` 路径中，避免 manifest 成为唯一状态来源。
- **Freeze is verified, not assumed.** archived 文件不在普通 validator 中跳过；它由 manifest verifier 检查，任何内容、缺失或未登记文件都 fail loud。
- **Fail loud, preserve authored work.** 不覆盖修改过的指南或 note；不自动修复内容；迁移前先检查；归档失败必须回滚或保持可恢复状态。
- **One model, two surfaces.** DAB 自身和项目使用同一套 constants、路径规则、标题别名、manifest schema 和 verifier；只在文档语言和配对策略上参数化。
- **Additive first.** 0.2.2 的活跃 note 路径和格式继续有效；新字段、生命周期目录和 manifest 是增量能力。
- **Explicit transition, explicit archive.** active lifecycle 转换是显式文件移动和内容改写；归档只能通过受控命令或等价 workflow，不能在 `normalize` 中静默移动。

## 5. 活跃生命周期模型

### 5.1 路径与命名

活跃 note 路径：

```text
.agents/notes/{proposed|implemented|rejected}/{class}/YYYY-MM-DD-topic.md
```

- Lifecycle 封闭集合：`proposed`、`implemented`、`rejected`。
- Class 封闭集合：`feature`、`bug-fix`、`simplification`、`architecture`、`process`、`testing`。
- 文件名：`YYYY-MM-DD-kebab-case.md`；日期为首次提出日期，不随生命周期变化。
- 中文/双语项目的翻译文件和 `.i18n.yaml` 沿用项目现有规则：项目没有配对规则时不生成；DAB 自身保留双语三件套和 `.i18n.yaml`。
- 不允许 `INDEX.md`；active tree 本身就是清单，避免集中索引竞争和重复路径元数据。

### 5.2 生命周期和转换

- `proposed`：提案或尚未交付的工作；必须可被后续实现或拒绝。
- `implemented`：已交付决策；事实（路径、名称、默认值、机制）必须随代码在同一次变更中更新，但不改写原决策的动机与 alternatives。
- `rejected`：已明确拒绝的提案；`Status: rejected <reason>` 必须在 status 行给出单行原因。
- 活跃生命周期转换由 authored 编辑完成，validator 校验转换结果：
  - `proposed` → `implemented`：移动路径，`Status: implemented`，将 `Proposal`/`Acceptance criteria`/`Risks` 等 proposal 章节改写为 `Decision`/`Consequences` 等 implemented 章节。
  - `proposed` → `rejected`：移动路径，保留 proposal 章节，改为 `Status: rejected <reason>`。
  - `implemented` → `archived`：只能通过归档工作流；见第 6 节。
  - `proposed` 不能直接进入 `archived`；过时提案先进入 `rejected` 或删除。
- 不实现 `dab notes move` 自动转换；章节改写包含语义判断，不能静默自动化。`dab-decision-notes` 和 `dab-archive-agent-notes` skill 指导转换，`dab detect` 强制结果。

### 5.3 class 分类

维持 0.2.2 的封闭集合和边界：

| Class | 覆盖 |
|---|---|
| `feature` | 新的用户或 Agent 可见能力。 |
| `bug-fix` | 缺陷或缺口修复，包括兼容性决策。 |
| `simplification` | 不增加能力的表面删减。 |
| `architecture` | 已交付源码的结构和模块关系。 |
| `process` | 围绕代码的工具、策略或工作流。 |
| `testing` | 测试基础设施和策略。 |

### 5.4 文件格式和语言

头部块保持 0.2.2 兼容：

```markdown
# Agent Note: <title>

Status: <proposed|implemented|rejected>
```

- 可选 metadata 行紧跟 `Status:` 行，位于 `Status:` 行之后、紧接的空白行之前；见 5.5 的精确 grammar。
- `Status:` 及可选 metadata 行之后的第一个空白行之后，可有语言切换行（DAB 自身双语 notes）或直接进入章节；0.2.2 的无 metadata note 仍保持原始三行 header。
- 必需章节：
  - `proposed`：Problem、Proposal、Alternatives considered、Acceptance criteria、Risks。
  - `implemented`：Problem、Decision、Alternatives considered、Consequences。
  - `rejected`：Problem、Proposal、Alternatives considered。
- 标题支持英文和中文别名：
  - `Problem`/`问题`
  - `Decision`/`决策`
  - `Proposal`/`提案`
  - `Alternatives considered`/`曾考虑的替代方案`/`备选方案`
  - `Consequences`/`后果`
  - `Acceptance criteria`/`验收标准`
  - `Risks`/`风险`
- `implemented` 不允许 proposal-era 标题：`Proposal`、`Plan`、`Migration plan`、`Acceptance criteria` 及对应中文 `提案`、`计划`、`迁移计划`、`验收标准`。
- `Verification`/`验证` 保持可选；`Verification` 不是 lifecycle 必需章节，但有测试或命令证据时推荐写入。
- 标题和正文可本地化；`# Agent Note:` 和 `Status:` 关键词保持固定，便于共享 validator。

### 5.5 Supersession

在 `Status:` 行之后、紧接的空白行之前允许零到两行可选 metadata；顺序为 `Supersedes`、`Superseded by`：

```markdown
# Agent Note: <title>

Status: <proposed|implemented|rejected>
Supersedes: [<title>](<relative markdown link>)
Superseded by: [<title>](<relative markdown link>)

<optional language switch line>
## Problem
```

未使用 metadata 的 0.2.2 note 保持原格式不变。metadata 行只能是 `Key: [<title>](<relative path>)` 形式；其它位置或其它形式的 metadata 不是 header 的一部分，按普通正文处理。

约束：

- 每条 metadata 行只允许一个相对 Markdown link；链接目标必须存在于 `.agents/notes/` 内。
- 新 note 取代旧 note 时，新 note 声明 `Supersedes` 指向旧 note；旧 note 声明 `Superseded by` 指向新 note。
- 两条声明必须互相对应：active note 的 `Superseded by` 目标必须声明 `Supersedes` 指回本 note；`Supersedes` 的目标如果是 active note，也必须声明 `Superseded by` 指回本 note。
- 如果旧 note 已归档，冻结文件保留原有 `Superseded by`；新 note 的 `Supersedes` 指向 archived 路径。归档已经冻结的旧 note 不需要、也不允许新增 backlink；因此必须在归档前建立 supersession。
- archived note 的 metadata 链接是冻结时的历史快照；archived outbound links 不做存在性检查，后续新 note 移动/再次归档不要求改写旧 frozen note。active note 仍必须指向当前存在的路径，不能沿用过期 archived 路径。
- 部分替代（partial supersession）保持两个 note 都处于活跃状态并交叉链接，不声明完整替代；不得为了归档而强行声明 supersession。
- 不引入自动 supersession 推断、自动合并或自动删除；`dab detect` 只在显式 metadata 存在时校验链接和 reciprocal 关系。
- `dab-decision-notes` skill 负责解释何时声明 supersession；`dab-archive-agent-notes` skill 负责归档前检查。

### 5.6 链接检查

- active note 中的所有本地 Markdown 链接（含 metadata）必须指向存在的文件或 `.agents/notes` 内路径；支持同文件 anchor 检查时与现有 `scanMarkdown` 一致。
- archived note 冻结，不检查其 outbound links（与 deepseek-harness 的冻结语义一致）；active note 指向 archived note 的链接必须存在。
- active note 链接指向旧路径、归档后移动路径或缺失文件时，报 `note.link` error，并给出修复提示。
- note 内链接检查不扩展到 `docs/`、`README.md` 或代码；这些位置由项目 docs gate/`dab detect` 现有链接检查负责。

## 6. 归档与冻结

### 6.1 目录和 manifest

归档路径：

```text
.agents/notes/archived/
├── AGENTS.md
├── manifest.json
└── {class}/
    └── YYYY-MM-DD-topic.md
```

- `archived/{class}/...` 不包含 `implemented` 层级；`archived` 只保存从 `implemented` 归档的 note。
- 归档 note 保留 `Status: implemented`，并在 `Status:` 之后插入 `Archived: YYYY-MM-DD`；`Supersedes`/`Superseded by` metadata 行保持原样。归档 header 的精确顺序是 `Status: implemented`、`Archived: YYYY-MM-DD`，然后可选 `Supersedes`/`Superseded by`，最后是空白行：
```markdown
# Agent Note: <title>

Status: implemented
Archived: YYYY-MM-DD
Supersedes: [<title>](<relative markdown link>)
Superseded by: [<title>](<relative markdown link>)

<optional language switch line>
## Problem
```

- `archived/AGENTS.md` 是冻结树说明，不进入 manifest；`archived/AGENTS.md` 和 `manifest.json` 自身不被视为 note artifact。
- manifest 固定位于 `.agents/notes/archived/manifest.json`，格式：

```json
{
  "version": 1,
  "files": {
    "archived/architecture/2026-12-16-topic.md": "<sha256>",
    "archived/architecture/2026-12-16-topic.zh.md": "<sha256>",
    "archived/architecture/2026-12-16-topic.i18n.yaml": "<sha256>"
  }
}
```

- `files` 的 key 是相对 `.agents/notes/` 的 POSIX 路径，必须位于 `archived/{class}/` 下；value 是文件原始字节的 SHA-256 hex。
- manifest 的 key 按稳定字符串顺序排序，末尾带换行；JSON 使用 2 空格缩进。
- 只有同一 note 的 companion 文件（`.md`、`.zh.md`、`.i18n.yaml`）可以位于同一 class 目录；class 必须是封闭集合。
- manifest 自身不列在 `files` 中；manifest 的改动必须通过归档命令或 review，不能被视为普通 note。

### 6.2 冻结校验

新增 `verifyArchivedNotes(root)`，由 `dab detect`、`dab notes verify`、`dab-check --strict` 和 DAB 自身 `doc-sync` 共用：

- manifest 存在、可解析、`version === 1`、`files` 为对象；缺失或无效是 `note.archive-manifest` error。若目录中只有 `archived/AGENTS.md` 且没有 archived note artifact，`dab normalize` 可初始化空 manifest；已有 archived note 但没有 manifest 时不得自动生成，必须 fail loud。
- `archived/` 下除 `AGENTS.md`、`manifest.json` 外的每个文件必须在 `files` 中；未登记文件 `note.archive-unlisted` error，缺失文件 `note.archive-missing` error，hash 不一致 `note.archive-changed` error。
- `archived/{class}/...` 的 class 必须是封闭集合；非法 class `note.archive-class` error。
- archived note 源文件必须：
  - 满足 `archived/{class}/YYYY-MM-DD-topic.md` 路径和文件名；
  - 以 `# Agent Note: <title>`、空行、`Status: implemented`、`Archived: YYYY-MM-DD` 开头；
  - 满足 implemented 必需章节（英文/中文别名）和禁止的 proposal-era 标题；
  - 不以 `proposed`/`rejected` 状态存在。
- translation/companion 文件只由 manifest 的完整性和归档命令负责；不强制每个项目都有配对，DAB 自身的配对记录继续由 DAB `doc-sync` 处理。
- 冻结文件在 `dab detect` 中不再被“跳过”；它们由 archive verifier 负责。active validator 仍跳过 `archived/` 目录。
- 验证失败是 error，`--strict` 和普通 detect 都失败；不提供自动修复，`dab normalize` 不得改写 archived 文件。
- archive 校验不是安全边界：manifest 和 note 同时被修改仍可能通过，因此依赖 CI 和 review 的 diff 可见性；文档必须明确这一点。

### 6.3 归档命令

新增 `dab notes archive <path>` 和 `dab notes verify`（建议的子命令组）：

```text
dab notes verify [--json]
dab notes archive <path> [--date YYYY-MM-DD] [--dry-run] [--json]
```

`dab notes verify` 执行 active note + archive manifest 校验，作为 `dab detect` 的 Notes 校验入口复用；不修改文件。

`dab notes archive <path>` 语义：

1. `path` 必须是 `.agents/notes/implemented/{class}/YYYY-MM-DD-topic.md` 中的普通文件，class 合法，source note 通过 active implemented 校验，且没有 `Archived:` 行。
2. 目标路径为 `.agents/notes/archived/{class}/YYYY-MM-DD-topic.md`；目标已存在、manifest 已登记、manifest 当前无效或 archive 中存在非法文件时失败，不写入。
3. 预检并收集同一 note 的 `.zh.md` 和 `.i18n.yaml`（如果存在）；它们一起移动。
4. 在源 note（以及存在时的 `.zh.md`）的 `Status: implemented` 后插入 `Archived: YYYY-MM-DD`；除插入行外不改写正文、标题、语言切换行和 metadata。
5. 预检并修复 `.agents/notes` 内 active note 中指向旧路径的相对 Markdown 链接：能确定解析到 source note 的链接，只改写目标为新 archived 路径，保持链接文本和 anchor；修改 active `.md` 时，如果同目录存在 `.i18n.yaml`，重新记录配对 hash。无法安全解析、位于 `.agents/notes` 外（如 `docs/`、README 或代码）或不能确定性改写的入站链接必须在移动前报 `note.archive-inbound` error 并中止归档，不写入任何文件；不允许“成功归档但留下已知断链”。
6. 更新 `archived/manifest.json`：保留已有 entries，追加移动 note 的 source/companion 文件 hash；不修改已有 entries；写入顺序稳定。
7. 写入必须先完成全部预检；文件移动/manifest 更新失败时回滚已移动文件，并 fail loud；`--dry-run` 只返回计划，不写入。
8. `--json` 返回 `schemaVersion: 1`、`ok`、`exitCode`、`action: "archive"`、`source`、`target`、`moved`、`linksUpdated`、`manifestUpdated` 和 diagnostics；错误使用现有错误 envelope/退出码约定。
9. 归档不是 `dab normalize` 的副作用；`normalize` 不移动 active note，不归档，不修改 archived。

### 6.4 归档 skill

- 新增 managed authoring skill `dab-archive-agent-notes`，指导：
  - 何时归档（决策完成、理由不再指导未来工作且有历史价值；局部机械 note 直接删除）；
  - 绝不手工编辑 `archived/`；
  - 先检查 supersession、inbound links 和 companion 文件；
  - 通过 `dab notes archive` 归档并运行 `dab notes verify`/`dab detect --strict`；
  - 不自动删除 active/rejected note。
- 更新 `dab-decision-notes` skill：覆盖 proposed/implemented/rejected、class 边界、必需章节、supersession、归档入口和“archive 不是 normalize 副作用”。
- 新 skill 加入 `AUTHORING_SKILL_NAMES`、`skills/` 包、managed skill 更新、DAB dogfood 和现有 skill contract 测试。

## 7. 与 0.2.2 的兼容和迁移

- 0.2.2 活跃 note 路径和格式继续有效：`implemented/{class}/YYYY-MM-DD-topic.md`、英文/中文章节别名、status/header 规则保持不变。
- 0.2.2 生成的 `.agents/notes/archived/AGENTS.md` 保持可读；0.2.3 在 `archived/` 中增加 `manifest.json`。若没有 archived note artifact，`normalize` 初始化空 manifest；若存在 archived notes 但无 manifest，检测和 normalize fail loud，要求先走显式迁移，不静默 seed。
- 0.2.2 项目已有的 `implemented/{architecture,bug-fix,process}` 保留；0.2.3 新增 `implemented/{feature,simplification,testing}` seed 目录（带 `.gitkeep`）以及 `proposed/`、`rejected/` lifecycle root；其他 class 目录按需创建，`.gitkeep` 只用于 DAB 规划后为空的目录。
- 0.2.3 项目指南集合为 `.agents/notes/README.md`、`AGENTS.md`、`proposed/AGENTS.md`、`implemented/AGENTS.md`、`rejected/AGENTS.md`、`archived/AGENTS.md`；`proposed`/`rejected` guide 说明对应 lifecycle 的转换规则，`implemented`/`archived` guide 说明保持事实最新和冻结规则。
- 0.2.3 起生成的指南在首个标题行之后携带 managed marker：

```markdown
<!-- dab-note-guide: .agents/notes/README.md@0.2.3 sha256=<hex> -->
```

  marker 的 `sha256` 覆盖移除 marker 行后的 UTF-8 body（与 managed skill 同一算法）；DAB 自身 `.agents/notes` 的英文双语 guide 是 DAB authored 内容，不使用该 marker，但共享 validator 仍检查其 notes。
- 0.2.2 已生成的无 marker 指南只有在与已知 0.2.2 DAB 生成模板（按项目语言解析）逐字节一致时，`normalize` 才升级到 0.2.3 模板并写入 marker；legacy template 常量/hash 在实现中固定保留，测试覆盖英文和中文。
- 已有 0.2.3 marker 且 hash 匹配、版本严格较旧时，`normalize` 可升级到当前模板；marker/正文不匹配、版本较新或无法比较、无 marker 且不匹配 0.2.2 legacy template 时，保留并报告 `practice.notes-guide-stale` warning（next：`review .agents/notes`，不是自动覆盖），不覆盖项目修改。
- 新项目直接生成 0.2.3 指南；guides 升级不按语义猜测，只按 marker/hash 或精确 legacy template 匹配。
- 0.2.2 的 flat note、错误格式或未归档的 `implemented` note 不会被自动移动或归档；`dab detect` 继续 fail loud，由项目/agent 按 `dab-decision-notes` 迁移。
- 0.2.2 的 `.gitkeep` 机制保留；0.2.3 不会删除已有 `.gitkeep`，只对缺失且为空的计划目录补 marker。
- DAB 版本为 0.2.3；受管 skill 通过版本更新到新模板；不要求手工删除/重建 DAB source。
- `x-style-translator` 已在 0.2.2 发布后迁移：flat note 已移到 `implemented/feature/2026-12-16-panel-anchor.md`，并补齐 0.2.2 notes 指南、`.gitkeep` 和 CI pin；迁移暴露的 `.gitkeep` change gate 分类问题纳入 8.4，在 0.2.3 修复。

## 8. `dab detect` / `dab normalize` / `dab notes` 契约

### 8.1 `dab detect`

- Project scope 的 Notes 组继续报告：
  - active note path/class/filename/header/status/sections/link/supersession 错误；
  - missing notes guides（`practice.notes-missing` warning，next `dab normalize`）；
  - archive manifest/frozen 错误；
  - missing 空 manifest（仅当没有 archived notes）为 warning，next `dab normalize`；有 archived notes 但 missing manifest 为 error。
- `--strict` 对任何 warning/error 按现有规则失败；错误码全部为 error。
- global scope 不做 project notes 校验；global 的 `.agents/notes` 保持 0.2.2 行为。
- 不新增 change gate 强制 note 规则；note 记录仍是行为/格式纪律，不把每个代码变更强制绑定一条 note。

### 8.2 `dab normalize`

- Project scope 补齐缺失的生命周期根目录、implemented 六个 class seed 目录、指南、初始空 archive manifest 和 managed `dab-archive-agent-notes` skill。
- 不移动、不归档、不修改 active note；不覆盖修改过的 guide/note；不修改 archived 文件。
- 按第 7 节升级可识别的 0.2.2 指南；不可识别的修改版保留并报告 warning。
- Archive 相关写入只通过 `dab notes archive`（或显式归档 workflow）；`normalize` 只初始化空 manifest。

### 8.3 `dab notes`

- 新增 command group `dab notes`：
  - `dab notes verify [--json]`：只读，复用 shared active/archive validator；输出 diagnostics；退出码与 detect 一致（0 无 error，3 validation error）。
  - `dab notes archive <path> [--date YYYY-MM-DD] [--dry-run] [--json]`：按 6.3 执行；`--date` 必须为 `YYYY-MM-DD` 且不能早于 note 日期；默认当前日期。
- `dab --help`、`docs/user/cli.md` 和 README 增加命令说明；不改变现有命令的默认行为或 JSON schema 版本。

### 8.4 Change gate 的 dotfile / `.gitkeep` 分类

0.2.2 迁移 `x-style-translator` 时实际发现：Node 的 `posix.matchesGlob` 不会让 `**` 匹配隐藏路径段，`.agents/**` 和 `.agents/notes/**` 无法匹配 `.agents/notes/implemented/architecture/.gitkeep` 等 DAB 生成的 marker，导致 `change` gate 报 unclassified。x-style 暂时用显式 `.agents/**/.*` / `.agents/notes/**/.*` 修复，但这不能保护 DAB 默认 starter 和其他自定义 paths。

0.2.3 修复要求：

- 在 DAB change path matcher 中让 `**` 正常匹配隐藏路径段（包括 `.gitkeep`），并保持 core `classifyChangePaths` 与 generated runner 行为一致；不改变 ignore → tests → docs → notes → code 的顺序。
- `.agents/notes/**/.gitkeep` 归入 `notes`；`.agents/agents/**`、`.agents/rules/**` 等其他治理目录下的 `.gitkeep` 归入 `code`；`change.ignore` 仍优先。
- 生成 starter、governance ignored/unchecked 检查和 detect 的 change 检查使用同一 matcher 语义；已有显式 dotfile patterns 继续兼容。
- 不把 `.gitkeep` 加入默认 ignore 来掩盖问题；治理路径仍须可见。
- 测试覆盖 `.agents/notes/.../.gitkeep`、`.agents/agents/.../.gitkeep`、普通隐藏文件、ignore 优先、governance ignored/unchecked，以及 core/runner 的 parity fixture。

## 9. 共享模型与验证器

- 新建共享模块（建议 `src/model/agent-notes.ts` 或 `src/core/agent-notes.ts`）拥有：
  - `AGENT_NOTE_LIFECYCLES`、`AGENT_NOTE_CLASSES`、文件名模式、标题/章节别名表、禁止的 implemented 标题；
  - header/metadata 解析器、active note 校验器、archive manifest schema、SHA-256 计算、archive verifier；
  - 统一的 Diagnostic code/消息/提示生成。
- `src/docs/notes.ts`（DAB 自身 `doc-sync`）和 `src/detect/notes.ts`（项目 `dab detect`）只负责 I/O 收集和语言/配对上下文，校验逻辑委托共享模块；不再各自维护 lifecycle/class/heading 常量。
- `src/docs/config.ts` 的 note 常量和预算引用共享模型，避免两套规则；DAB 自身的英文标题、双语 notes 作为参数化实例继续通过。
- `dab detect` 和 `dab notes verify` 共用同一结果形状；`dab-check` 通过 detect 覆盖项目 gate。

## 10. 验收标准和测试矩阵

- 生命周期：
  - 三个 lifecycle、六个 class、英文和中文标题、必需/禁止章节、status 与路径匹配；
  - `proposed` → `implemented`/`rejected` 转换后的合法与非法状态；
  - `implemented` → `archived` 只能经 archive 命令。
- 归档：
  - manifest 缺失/损坏/版本错误/未登记文件/缺失文件/哈希变化/非法 class 全部 fail loud；
  - archived note 的 `Archived` 行、Status、路径和章节校验；
  - `dab notes archive` 的 dry-run/apply、日期、companion 文件、链接修复、manifest append-only、回滚和幂等；
  - `dab normalize` 不移动/归档/改写 archived note；有 archived notes 无 manifest 时 fail loud。
- 迁移：
  - 0.2.2 fixture（含旧指南、旧 `.gitkeep`、已有 implemented note、无 manifest 空 archive）normalize 后通过；反复 normalize 幂等；
  - 修改过的旧指南保留并 warning；flat note 仍 error，不自动移动；
  - DAB 自身 `.agents/notes` 和 `archived/manifest.json` 通过共享 archive verifier。
- Supersession/链接：
  - reciprocal metadata 正确/缺失/指向不存在/自指/归档前未建立关系的错误；
  - active note 本地链接缺失、指向旧路径、归档后链接修复；archived outbound link 跳过；
  - notes 外或不可确定性修复的 inbound link 在 archive 前报 `note.archive-inbound` error 且零写入。
- Guide 迁移：
  - 0.2.2 英文/中文 legacy guide 精确匹配可升级并写 managed marker；
  - modified/unknown 0.2.2 guide 保留并报 `practice.notes-guide-stale`；0.2.3 marker hash/版本升级矩阵正确。
- Change gate dotfile：
  - `.agents/notes/.../.gitkeep` 归类为 notes，`.agents/agents/.../.gitkeep` 归类为 code，`change.ignore` 优先；
  - core 与 generated runner 对同一路径产生相同分类；governance ignored/unchecked 使用相同 dotfile 语义；
  - 新 starter 不需要项目手写 `.agents/**/.*` 也能正确处理 `.gitkeep`，已有显式 pattern 仍有效。
- DAB 自身：
  - `test/docs/notes.test.ts`、`test/detect/notes.test.ts`、`test/core/change-gate.test.ts` 和 `test/init/gate-runner.test.ts` 共用/验证共享行为；
  - `pnpm test`、`pnpm typecheck`、`pnpm doc-sync`、`DAB_BIN="$PWD/dist/cli.js" node scripts/dab-check.mjs --strict` 通过；
  - `pnpm build`、`npm pack` 包含新 skill 和模型；DAB 自身 `dab detect --strict` 通过。

## 11. 备选方案

**只在 skill 中约定归档，不提供命令或 manifest。** 拒绝：归档哈希和冻结状态需要确定性写入；手工编辑 manifest 容易出错，且无法验证“未被修改”。

**让 `dab normalize` 自动归档或自动移动 note。** 拒绝：normalize 是幂等配置收敛，不是内容决策/归档工作流；自动移动会绕过 review 和 supersession 判断。

**继续使用 `archived/implemented/{class}` 路径。** 拒绝：archived 只保存已实现 note，额外 `implemented` 层级重复状态；`archived/{class}` 与 deepseek-harness 的路径语义一致。

**把 archive manifest 放在 `.dab/` 或外部存储。** 拒绝：归档冻结事实必须跟随仓库和 note 一起评审；manifest 放在 `archived/` 内使路径自描述且可被 CI 检查。

**一次 scaffold 全部 lifecycle×class 目录。** 拒绝：18–24 个空目录增加噪音；`proposed`/`rejected` 和各 class 按需创建，`.gitkeep` 只在 DAB 创建空目录时使用；`implemented` 保留并扩展六个 seed class。

**保留 DAB 与项目两套校验器。** 拒绝：生命周期、中英文标题、archive manifest 和诊断会继续分叉；共享模块让 DAB dogfood 与项目行为可比较。

**自动删除或合并被替代的 note。** 拒绝：删除/合并是语义决策；0.2.3 只检查显式 supersession 元数据和归档冻结，不改变删除策略。

**只给新 starter 追加 `/**/.*` patterns，不修复 matcher。** 拒绝作为唯一修复：已有项目和自定义 `change.paths` 仍会踩坑，core 与 starter 语义继续分叉；显式 patterns 可以作为已发布项目的兼容 workaround，但根因必须在 matcher 层修复。

## 12. 待批准后锁定的细节

- `dab notes archive` 对 `.agents/notes` 外（如 `docs/`）入站链接采用 fail-loud：notes 内可确定的相对链接自动修复；notes 外或不可确定性修复的入站链接报 `note.archive-inbound` error 并中止，不自动改跨目录内容。
- 0.2.2 legend guide 的精确模板升级需要保留 0.2.2 指南模板常量；若项目已有修改版，保留并报告 `practice.notes-guide-stale`。
- `dab notes verify` 与 `dab detect` 的 diagnostic code 统一使用 `note.*`；`practice.notes-missing` 继续保留给缺失指南，避免破坏 0.2.2 的 next/code 契约。

批准后以 [实现计划](../plans/2026-12-16-agent-notes-lifecycle.md) 执行。
