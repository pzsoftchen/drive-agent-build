# 0.2.3 Agent Notes 完整生命周期与归档冻结实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 0.2.3 中为 DAB 项目补齐 Agent Notes 的 proposed/implemented/rejected/archived 生命周期、supersession/链接校验、归档 manifest 和冻结归档工作流，并保持 0.2.2 项目结构兼容。

**Architecture:** 把 active note 模型、中文/英文标题别名、supersession metadata、archive manifest schema 和 hash 校验收敛到共享模块；`init`/`normalize` 只负责幂等 scaffold 和空 manifest 初始化，`dab notes verify`/`archive` 负责归档验证与受控冻结，`dab detect` 通过共享 verifier 覆盖项目 gate，DAB 自身 dogfood 使用同一实现。

**Tech Stack:** TypeScript ESM、Node `>=24.9`、现有 `yaml`/`zod` 依赖、现有 Markdown scanner/配对工具、Vitest。不新增运行时依赖。

**Spec:** [0.2.3 Agent Notes 完整生命周期与归档冻结设计](../specs/2026-12-16-agent-notes-lifecycle-design.md)

状态：已批准；执行中。本文档只写实现计划，不包含代码。

## Global Constraints

- TypeScript ESM、Node `>=24.9`，不新增运行时依赖。
- 0.2.2 的活跃 note 路径、格式、英文/中文章节和 `.gitkeep` 继续有效；新能力 additive，不自动移动/删除/归档 authored note。
- 不新增 `dab notes` 之外的 public command；不改变现有 `init`/`detect`/`normalize` 的默认行为和 JSON `schemaVersion: 1`。
- 中文和英文标题别名、DAB 自身双语 notes 和项目单语 notes 都通过同一个共享校验器。
- Archive 文件、manifest 和 frozen 校验必须 fail loud；`dab normalize` 永不修改 archived 内容，归档只能是显式 `dab notes archive`。
- `docs/superpowers/` 保持中文单语；其他用户文档、Agent Note、测试和 `.i18n.yaml` 在同一次变更中更新。
- 每个任务先写失败测试，再实现；提交前跑 focused test、`pnpm test`、`pnpm typecheck`、`pnpm doc-sync` 和 dogfood gate。
- 不自动 commit、push、merge、publish 或修改 `x-style-translator`；它已在 0.2.2 完成迁移，0.2.3 只做兼容回归和 dotfile 修复验证。

## Review Focus

- 归档 note 被修改、删除、未登记或 class 错误时，必须在 `dab detect` 和 `dab notes verify` 中 fail loud；不能被当作“archived 跳过”而静默通过。
- `dab notes archive` 移动 note 后，active note 中指向旧路径的链接不能悄悄失效；能确定的 notes 内相对链接要修复，notes 外链接要报告，不能留下不可见的断链。
- 0.2.2 生成但被项目修改过的 notes 指南不能被覆盖；只有逐字节匹配旧模板的指南才允许升级，修改过的版本保留并报告 stale warning。
- 归档命令在 manifest 写入失败、目标已存在或中间文件缺失时必须回滚已移动文件，不能留下半移动状态；manifest 过去 entries 不能改写。
- 中文标题别名、双向 language switcher、DAB 自身双语 notes 和项目单语 notes 必须共享同一规则，不能出现项目通过而 DAB dogfood 失败或相反的分叉。
- `.agents/notes/.../.gitkeep` 等隐藏路径段必须被 `.agents/**` / `.agents/notes/**` 正确分类，core 与 generated runner 不能出现一个 notes、一个 unclassified 的分叉。

---

### Task 1: 共享 Agent Note 模型与 active 校验

**Files:**
- Create: `src/model/agent-notes.ts`
- Modify: `src/docs/notes.ts`, `src/detect/notes.ts`, `src/docs/config.ts`
- Test: `test/model/agent-notes.test.ts`, `test/docs/notes.test.ts`, `test/detect/notes.test.ts`

**Interfaces:**
- Consumes: existing `scanMarkdown`、`Diagnostic`、`readTextFile`、`compareStrings`。
- Produces:
  - `AGENT_NOTE_LIFECYCLES = ['proposed', 'implemented', 'rejected']`
  - `AGENT_NOTE_CLASSES = ['feature', 'bug-fix', 'simplification', 'architecture', 'process', 'testing']`
  - `AGENT_NOTE_FILENAME`
  - `parseNoteHeader(text: string): NoteHeader`，返回 `title`、`status`、`archivedDate`、`supersedes`、`supersededBy`、`metadataDiagnostics`
  - `validateActiveNote(input: { relativePath: string; text: string }): Diagnostic[]`
  - `requiredSections(lifecycle): readonly (readonly string[])[]`，包含英文/中文别名
  - `NOTE_FORBIDDEN_IMPLEMENTED_HEADINGS`（英文和中文）
  - `NOTE_DIAGNOSTIC_CODES`（`note.class`、`note.filename`、`note.header`、`note.status`、`note.section`、`note.link`、`note.supersede`）
  - `parseNoteLinks(text: string): NoteLink[]`

- [ ] **Step 1: 写失败测试**

在 `test/model/agent-notes.test.ts` 覆盖：
- 三个 lifecycle、六个 class、英文/中文章节别名；
- `proposed` → `implemented` 后 proposal-era 标题在 `implemented` 中报 `note.section`；
- `rejected` 缺少 status reason 报 `note.status`；
- metadata `Supersedes` / `Superseded by` 的合法、缺失目标、自指和 reciprocal 失败；
- active note 本地链接存在/缺失/指向旧归档路径的 `note.link`；
- 0.2.2 DAB 自身英文双语 note 和项目中文 note 都通过。

- [ ] **Step 2: 运行 focused test 确认失败**

Run: `pnpm exec vitest run test/model/agent-notes.test.ts`
Expected: FAIL，模块/函数不存在。

- [ ] **Step 3: 实现共享模型和 active validator**

- 把 `src/docs/config.ts` 中重复的 note 常量迁入 `src/model/agent-notes.ts`；`src/docs/config.ts` 只 re-export 或引用，避免两套 lifecycle/class/headings。
- `validateActiveNote` 处理 header、status/path、必需/禁止章节、metadata 语法；链接/交叉引用解析由 `parseNoteLinks` 和调用方传上下文。
- `src/docs/notes.ts` 与 `src/detect/notes.ts` 删除重复的类/章节逻辑，委托共享模块；保持现有诊断 code/消息兼容。

- [ ] **Step 4: 运行测试并修复**

Run: `pnpm exec vitest run test/model/agent-notes.test.ts test/docs/notes.test.ts test/detect/notes.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/model/agent-notes.ts src/docs/notes.ts src/detect/notes.ts src/docs/config.ts test/model/agent-notes.test.ts test/docs/notes.test.ts test/detect/notes.test.ts
git commit -m "refactor: share Agent Note model and active validation"
```

### Task 2: 活跃链接和 supersession 校验

**Files:**
- Modify: `src/model/agent-notes.ts`, `src/detect/notes.ts`, `src/docs/notes.ts`
- Test: `test/detect/notes.test.ts`, `test/model/agent-notes.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `parseNoteLinks`、`parseNoteHeader`、`validateActiveNote`。
- Produces:
  - `validateNoteLinks(root: string, notesRoot: string, relativePath: string, text: string): Promise<Diagnostic[]>`
  - `validateSupersession(root: string, notesRoot: string, relativePath: string, header: NoteHeader): Promise<Diagnostic[]>`

- [ ] **Step 1: 写失败测试**

覆盖：
- active note 链接到存在的 note/文件通过；缺失目标报 `note.link`；`archived` note 的 outbound 链接不检查；
- `Supersedes` 指向 active 旧 note 时，旧 note 必须有 `Superseded by` 指回；缺失 reciprocal 报 `note.supersede`；
- `Superseded by` 指向 archived note 时，保留冻结 metadata，不要求 archived 修改；
- 归档前未建立 supersession、归档后直接新增 backlink 的迁移失败场景。

- [ ] **Step 2: 运行 focused test 确认失败**

Run: `pnpm exec vitest run test/detect/notes.test.ts test/model/agent-notes.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现链接和 reciprocal 校验**

- 解析 Markdown 相对链接和 metadata 链接；只允许 `.agents/notes` 内路径；解析不到/越界/缺失文件分别报 `note.link` 或 `note.supersede`。
- active/archived 交互遵循 spec 5.5：archived 是冻结目标，不要求编辑 archived 建立新 backlink；归档前必须已经存在 reciprocal。
- 保留 `dab detect` 的 Notes 组和 `nextFromHint`，`note.*` 错误附 `use dab-decision-notes` 或对应修复 next。

- [ ] **Step 4: 运行测试并修复**

Run: `pnpm exec vitest run test/detect/notes.test.ts test/model/agent-notes.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/model/agent-notes.ts src/detect/notes.ts test/detect/notes.test.ts test/model/agent-notes.test.ts
git commit -m "feat: validate Agent Note links and supersession"
```

### Task 3: Archive manifest 与冻结 verifier

**Files:**
- Create: `src/model/agent-notes-archive.ts`（或并入 `src/model/agent-notes.ts`，计划采用独立文件）
- Modify: `src/detect/notes.ts`, `src/docs/notes.ts`, `src/docs/config.ts`
- Test: `test/model/agent-notes-archive.test.ts`, `test/docs/notes.test.ts`, `test/detect/notes.test.ts`

**Interfaces:**
- Consumes: Task 1/2 的 header/active validator、`scanMarkdown`、`compareStrings`。
- Produces:
  - `ARCHIVE_MANIFEST_PATH = '.agents/notes/archived/manifest.json'`
  - `ArchiveManifest`、`ArchiveManifestSchema`
  - `hashNoteFile(bytes: Uint8Array): string`（SHA-256 hex）
  - `readArchiveManifest(root: string): Promise<...>`
  - `verifyArchivedNotes(root: string): Promise<Diagnostic[]>`
  - `emptyArchiveManifest(): ArchiveManifest`

- [ ] **Step 1: 写失败测试**

在 `test/model/agent-notes-archive.test.ts` 覆盖：
- 空 `archived/AGENTS.md` + `manifest.json {version:1,files:{}}` 通过；
- archived source/companion 文件 hash 匹配通过；
- manifest 缺失（空 archive vs 有 archived notes）、版本错误、JSON 非法、未登记文件、缺失文件、hash 改变、非法 class、缺失 `Archived:` 行、proposal-era 标题分别报对应 `note.archive-*`；
- `archived` note outbound link 不检查，但 manifest 文件完整性和元数据检查执行。

- [ ] **Step 2: 运行 focused test 确认失败**

Run: `pnpm exec vitest run test/model/agent-notes-archive.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 manifest/hash/verifier**

- 使用 `node:crypto` 计算 raw bytes SHA-256；manifest keys 排序并 relative to `.agents/notes/`；忽略 `AGENTS.md` 和 `manifest.json`。
- `verifyArchivedNotes` 检查 schema、class、所有文件、hash、archived header/status/`Archived` 行、implemented 必需章节和禁止标题。
- `src/docs/notes.ts` 与 `src/detect/notes.ts` 都调用 `verifyArchivedNotes`；DAB 自身和项目不再“跳过 archived”。
- archive verifier 不修改文件；`normalize` 不提供 archive 自动修复。

- [ ] **Step 4: 运行测试并修复**

Run: `pnpm exec vitest run test/model/agent-notes-archive.test.ts test/docs/notes.test.ts test/detect/notes.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/model/agent-notes-archive.ts src/detect/notes.ts src/docs/notes.ts src/docs/config.ts test/model/agent-notes-archive.test.ts test/docs/notes.test.ts test/detect/notes.test.ts
git commit -m "feat: verify frozen Agent Note archive"
```

### Task 4: 完整生命周期 scaffold、指南和 0.2.2 迁移

**Files:**
- Modify: `src/init/practice-notes.ts`, `src/init/practice.ts`, `src/init/practice-docs.ts`, `src/init/templates.ts`, `src/commands/normalize.ts`, `test/init/practice-notes.test.ts`, `test/detect/notes.test.ts`, `test/init/practice.test.ts`
- Test: `test/init/practice-notes.test.ts`, `test/detect/notes.test.ts`

**Interfaces:**
- Consumes: Task 1/3 的 constants、empty manifest、guide paths。
- Produces:
  - `NOTES_LIFECYCLE_ROOTS = ['proposed', 'implemented', 'rejected', 'archived']`
  - `NOTES_IMPLEMENTED_CLASSES = [...6 classes]`
  - `NOTES_GUIDE_FILES` 扩展为 README、AGENTS、proposed/AGENTS、implemented/AGENTS、rejected/AGENTS、archived/AGENTS
  - `notesPack` 生成 manifest 初始化/指南；0.2.3 指南在首个标题行后带 `<!-- dab-note-guide: <path>@<version> sha256=<hex> -->` marker
  - `normalize` 执行 0.2.2 英文/中文固定 legacy 指南模板精确迁移和 0.2.3 marker/hash/version 升级
  - `practice.notes-guide-stale` warning（next：`review .agents/notes`）

- [ ] **Step 1: 写失败测试**

覆盖：
- 新项目 init/normalize 创建 lifecycle roots、implemented 六个 class seed、`.gitkeep`、`archived/manifest.json`、proposed/rejected/archived/implemented AGENTS；
- 0.2.2 fixture（英文/中文旧指南、旧 `.gitkeep`、已有 implemented note、无 manifest 空 archive）normalize 后升级并写入 marker，已有 note 不移动；
- 0.2.3 marker 匹配旧版本升级；marker hash 不匹配、版本较新、无 marker 且不匹配 0.2.2 固定模板的指南保留并报 `practice.notes-guide-stale`；flat note 仍 error；
- 有 archived note 但 manifest 缺失时 normalize fail loud，不 seed；
- 重复 normalize 幂等。

- [ ] **Step 2: 运行 focused test 确认失败**

Run: `pnpm exec vitest run test/init/practice-notes.test.ts test/detect/notes.test.ts test/init/practice.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 scaffold、manifest 初始化和指南迁移**

- 扩展 `practice-notes.ts` 的 guide 文件和 directories；`implemented` 六个 class seed + proposed/rejected roots；其他 class 按需创建；`.gitkeep` 继续由 `addEmptyDirectoryMarkers` 处理，不创建 archived class 空目录。
- 保留 0.2.2 英文/中文 guide 模板常量；仅 byte-identical legacy guide 升级为 0.2.3 marker guide；0.2.3 marker/hash/version 规则与 managed skill 同构；修改版/未知版保留并 warning，不覆盖。
- `normalize` 只在无 archived note artifact 时初始化空 manifest；不移动/归档/修改 archived 文件。
- 更新 `src/init/practice.ts` / `practice-docs.ts` / `templates.ts` 的 notes 说明和链接；测试更新已有 guide 数量、directories、practice.created 期望。

- [ ] **Step 4: 运行测试并修复**

Run: `pnpm exec vitest run test/init/practice-notes.test.ts test/detect/notes.test.ts test/init/practice.test.ts test/commands/normalize-adoption.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/init/practice-notes.ts src/init/practice.ts src/init/practice-docs.ts src/init/templates.ts src/commands/normalize.ts test/init/practice-notes.test.ts test/detect/notes.test.ts test/init/practice.test.ts test/commands/normalize-adoption.test.ts
git commit -m "feat: scaffold full Agent Note lifecycle"
```

### Task 5: `dab notes verify` 与 `dab notes archive`

**Files:**
- Create: `src/commands/notes.ts`
- Modify: `src/cli.ts`, `src/detect/notes.ts`, `src/docs/cli.ts`（如复用 verify 入口）
- Test: `test/commands/notes.test.ts`

**Interfaces:**
- Consumes: Task 1/2/3 的 `validateActiveNote`、`validateNoteLinks`、`validateSupersession`、`verifyArchivedNotes`、`readArchiveManifest`。
- Produces:
  - `runNotes(options, io): Promise<number>`（CLI dispatch）
  - `verifyNotes(options): Promise<NotesVerifyResult>`
  - `archiveNote(options): Promise<NotesArchiveResult>`
  - CLI syntax `dab notes verify [--json]`、`dab notes archive <path> [--date YYYY-MM-DD] [--dry-run] [--json]`
  - JSON shape：`{ ok, exitCode, action, source?, target?, archivedDate?, moved, linksUpdated, manifestUpdated, diagnostics }`；`schemaVersion: 1`

- [ ] **Step 1: 写失败测试**

在 `test/commands/notes.test.ts` 覆盖：
- `verify` 对 active + archive 返回正确 diagnostics 和退出码；
- `archive` dry-run 不写入且返回计划；apply 移动 `.md`/`.zh.md`/`.i18n.yaml`，插入 `Archived: YYYY-MM-DD`，更新 manifest；
- `--date` 校验、默认日期、目标已存在、非法 lifecycle/class、manifest 损坏、source 非 implemented、已含 `Archived` 等 refusal；
- active note 链接旧路径的 `linksUpdated`；notes 外或无法安全修复的 inbound link 在移动前报 `note.archive-inbound` error，命令中止且零写入；
- manifest 写入失败/移动失败回滚；重复 archive 幂等或明确拒绝；
- `dab --help` 和 `--json` contract。

- [ ] **Step 2: 运行 focused test 确认失败**

Run: `pnpm exec vitest run test/commands/notes.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 CLI 命令和文件事务**

- 在 `src/cli.ts` 添加 `notes` 子命令解析、help、usage/错误处理；保持未经授权的 `dab` 子命令行为和退出码约定。
- 归档预检全部通过后执行文件移动；使用临时/原子写入和失败回滚；manifest 采用 sorted JSON 并 append-only。
- 修复 `.agents/notes` 内指向 source 的 active relative links；notes 外或无法安全修复的入站链接在预检阶段报 `note.archive-inbound` error 并中止，不写入。
- `dab notes verify` 复用 shared validator；不实现 `dab notes move`。

- [ ] **Step 4: 运行测试并修复**

Run: `pnpm exec vitest run test/commands/notes.test.ts test/detect/notes.test.ts test/docs/notes.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/commands/notes.ts src/cli.ts src/detect/notes.ts src/docs/cli.ts test/commands/notes.test.ts test/detect/notes.test.ts test/docs/notes.test.ts
git commit -m "feat: add Agent Note verify and archive commands"
```

### Task 6: 归档 skill 和 decision-notes skill 更新

**Files:**
- Create: `skills/dab-archive-agent-notes/SKILL.md`
- Modify: `skills/dab-decision-notes/SKILL.md`, `src/init/practice-authoring.ts`, `src/init/skill-templates.ts`, `.agents/skills/dab-*`（通过 normalize）
- Test: `test/init/practice-authoring.test.ts`, `test/init/skill-templates.test.ts`, `test/self.test.ts`

**Interfaces:**
- Consumes: Task 5 CLI contract、Task 4 lifecycle/guide paths。
- Produces: `AUTHORING_SKILL_NAMES` 新成员 `dab-archive-agent-notes`；两个 skill 的合同文本和 marker 更新。

- [ ] **Step 1: 写失败测试并运行**

覆盖新 skill 在包内存在、`renderAuthoringSkill` 生成 marker、新 skill contract 包含 archive workflow/永不编辑 archived、`dab-decision-notes` 提及 lifecycle/supersession、所有 skill 通用 section 和预算；Run: `pnpm exec vitest run test/init/practice-authoring.test.ts test/init/skill-templates.test.ts`
Expected: FAIL（新 skill 不存在）。

- [ ] **Step 2: 实现 skill 模板和注册**

- 新 skill 指导检查 supersession/inbound links/companion、调用 `dab notes archive`/`dab notes verify`、绝不手工编辑 archived、何时删除/归档。
- `dab-decision-notes` 补充 lifecycle/class、supersession metadata 和 archive 入口，不再声称“不能归档”。
- 更新 `AUTHORING_SKILL_NAMES`、package `skills/`、managed skill 目录；`dab normalize` 更新 DAB 自身副本。

- [ ] **Step 3: 运行测试并修复**

Run: `pnpm exec vitest run test/init/practice-authoring.test.ts test/init/skill-templates.test.ts test/self.test.ts`
Expected: PASS。

- [ ] **Step 4: Commit**

```bash
git add skills/dab-archive-agent-notes/SKILL.md skills/dab-decision-notes/SKILL.md src/init/practice-authoring.ts src/init/skill-templates.ts test/init/practice-authoring.test.ts test/init/skill-templates.test.ts
git commit -m "feat: add archive skill and lifecycle guidance"
```

### Task 7: Detect / normalize 集成与归档诊断

**Files:**
- Modify: `src/commands/detect.ts`, `src/detect/practice.ts`, `src/detect/notes.ts`, `src/commands/normalize.ts`, `src/docs/notes.ts`, `src/commands/notes.ts`
- Test: `test/detect/notes.test.ts`, `test/commands/detect.test.ts`, `test/self.test.ts`, `test/docs/notes.test.ts`

**Interfaces:**
- Consumes: Task 1-6 的 shared validators、archive verifier、CLI。
- Produces: `dab detect` Notes 组包含 active/link/supersession/archive 状态；`practice.notes-missing` 覆盖新增 guide；`dab normalize` 初始化 manifest 和 guide 迁移；`dab-check` source gate 覆盖所有 notes 诊断。

- [ ] **Step 1: 写失败测试**

覆盖：
- initialized project 的 flat/错误 lifecycle/错误 class/缺失 guide/损坏 archived manifest/篡改 archived file 在 `dab detect --strict` 中的 error/warning；
- 有 archived notes 无 manifest 时 detect/normalize fail loud；空 archive 无 manifest 时 warning + normalize 补齐；
- `dab normalize` 不移动 note、不改 archived、重复运行幂等；
- DAB 自身 `doc-sync` 使用 shared archive verifier 且通过。

- [ ] **Step 2: 运行 focused test 确认失败**

Run: `pnpm exec vitest run test/detect/notes.test.ts test/commands/detect.test.ts test/docs/notes.test.ts`
Expected: FAIL。

- [ ] **Step 3: 接入共享 verifier 和诊断**

- `detectProject` 项目 scope 调用 shared active+archive verifier；`inventoryEntries` 在 Notes 组反映错误/缺失，不重复 OK 行；`diagnosticEntries` 映射 `note.*`。
- `checkPracticePackages` 报告新 guide 缺失和 guide stale；`normalize` 使用相同 manifest/guide 逻辑。
- `src/docs/doc-sync.ts` 使用 shared archive verifier；DAB 自身 archive manifest 兼容。

- [ ] **Step 4: 运行测试并修复**

Run: `pnpm exec vitest run test/detect/notes.test.ts test/commands/detect.test.ts test/docs/notes.test.ts test/self.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/commands/detect.ts src/detect/practice.ts src/detect/notes.ts src/commands/normalize.ts src/docs/notes.ts src/commands/notes.ts test/detect/notes.test.ts test/commands/detect.test.ts test/self.test.ts test/docs/notes.test.ts
git commit -m "feat: enforce Agent Note lifecycle and archive in detect"
```

### Task 8: Change gate dotfile / `.gitkeep` 分类

**Files:**
- Modify: `src/core/change-gate.ts`, `src/init/gate-runner-template.ts`, `src/detect/verification.ts`（若 governance 检查需要同一 matcher）
- Test: `test/core/change-gate.test.ts`, `test/init/gate-runner.test.ts`, `test/helpers/change-gate-cases.ts`, `test/detect/verification.test.ts`（如需要）

**Interfaces:**
- Consumes: 现有 `change.paths`、`change.ignore` 和 governance path sample 契约。
- Produces: `matchesChangePath(path: string, pattern: string): boolean`（core）和 generated runner 内同语义 matcher；`classifyChangePaths` 与 governance ignored/unchecked 使用同一 dotfile 匹配语义。
- 默认 starter 的 `.agents/**` / `.agents/notes/**` 不改；已有显式 `.agents/**/.*` / `.agents/notes/**/.*` patterns 继续有效。

- [ ] **Step 1: 写失败测试**

在 `test/core/change-gate.test.ts`、`test/init/gate-runner.test.ts` 和 `test/helpers/change-gate-cases.ts` 覆盖：
- `.agents/notes/implemented/architecture/.gitkeep` 命中 `paths.notes`，不进入 `other`；
- `.agents/agents/.gitkeep`、`.agents/rules/.gitkeep` 命中 `paths.code`；
- `change.ignore` 优先于 notes/code；`src/.env` 等普通隐藏文件按 matcher contract 分类；
- governance ignored/unchecked 对 dotfile 路径使用同一语义；
- core 和 generated runner 对同一批 fixture 的输出一致；
- 不新增默认 ignore，不要求项目手写 `/**/.*` 才能通过。

- [ ] **Step 2: 运行 focused test 确认失败**

Run: `pnpm exec vitest run test/core/change-gate.test.ts test/init/gate-runner.test.ts test/helpers/change-gate-cases.ts`
Expected: FAIL；`.gitkeep` 出现在 unclassified/`other`。

- [ ] **Step 3: 实现 dotfile-aware matcher**

- 在 core 和 generated runner 中实现同一 dotfile-aware glob 匹配语义，保持 ignore → tests → docs → notes → code 顺序和现有 patterns 兼容。
- 使用共享 helper（runner 内联等价实现）替换直接 `posix.matchesGlob` 的 change classification/governance matching；不改变 `.gitignore` 或 `.gitkeep` 文件内容。
- 不把 `.gitkeep` 加入默认 ignore；保持 fail loud。
- Task 9 的 `pnpm build && node dist/cli.js normalize` 会刷新 DAB 自身 `scripts/dab-check.mjs`/`scripts/dab-gates.json` 并做最终 full verification。

- [ ] **Step 4: 运行测试并修复**

Run: `pnpm exec vitest run test/core/change-gate.test.ts test/init/gate-runner.test.ts test/detect/verification.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/core/change-gate.ts src/init/gate-runner-template.ts src/detect/verification.ts test/core/change-gate.test.ts test/init/gate-runner.test.ts test/helpers/change-gate-cases.ts test/detect/verification.test.ts
git commit -m "fix: match dotfile paths in change gate"
```

### Task 9: DAB dogfood、文档、Agent Note 和 0.2.3 准备

**Files:**
- Modify: `AGENTS.md`, `docs/architecture.md` / `.zh.md`, `docs/user/cli.md` / `.zh.md`, `docs/user/agent-governance.md` / `.zh.md`, `docs/concepts/engineering-discipline.md` / `.zh.md`, `README.md` / `.zh.md`, `CHANGELOG.md` / `.zh.md`, `docs/superpowers/README.md`, `docs/superpowers/plans/README.md`, `package.json`, `skills/`, `.agents/notes/`
- Create: `.agents/notes/implemented/process/2026-12-16-agent-note-lifecycle.md` / `.zh.md` / `.i18n.yaml`（或 `architecture`，按内容分类）
- Test: `test/release.test.ts`, `test/docs/doc-sync.test.ts`, `test/self.test.ts`

**Interfaces:**
- Consumes: Task 1-8 的实现。
- Produces: 0.2.3 文档、Agent Note、changelog、版本和 DAB dogfood 配置。

- [ ] **Step 1: 更新 DAB 自身 notes 指南/说明和 docs**

- 更新 `.agents/notes/README.md`/`AGENTS.md`/`implemented/AGENTS.md`/`archived/AGENTS.md` 中的 lifecycle/supersession/archive manifest 说明（保持 DAB 英文标题和双语配对）。
- 更新 architecture、CLI、governance、discipline、README 和 `docs/superpowers` 索引，写入 `dab notes`、archive 冻结、完整生命周期和 0.2.2 迁移说明。
- 在 DAB 自身新增并配对 Agent Note，记录生命周期/归档设计、替代方案、后果和验证；添加到 AGENTS.md 索引。

- [ ] **Step 2: 版本、changelog 和 dogfood**

- `package.json` 到 `0.2.3`；更新 README/CLI 版本示例和 `test/release.test.ts` 期望；
- 运行 `pnpm build && node dist/cli.js normalize` 更新 managed skills、`dab.yaml`、gate snapshot；检查 DAB 自身 `archived/manifest.json` 和新 skill；
- 不执行 tag/publish。

- [ ] **Step 3: 运行完整验证**

Run:
```bash
pnpm test
pnpm typecheck
pnpm doc-sync
pnpm build
DAB_BIN="$PWD/dist/cli.js" node scripts/dab-check.mjs --strict
npm pack
```
Expected: 全部 PASS；`dab detect --strict` 30+/30+；无 untracked DAB source warning；`npm pack` 包含新 skill 和模型。

- [ ] **Step 4: 迁移回归验证（不修改已迁移的 pilot）**

在临时 fixture 中模拟 0.2.2/0.2.3 迁移边界，并使用已迁移的 `x-style-translator` 做只读回归：
- 保留 flat note → detect 仍报 error；
- 把 note 移到 `implemented/feature` 并改为规范格式 → detect 通过；
- 运行 `dab notes verify` 和 `dab notes archive` → manifest/冻结检查通过；
- 修改 archived 文件或 manifest → detect/verify fail loud；
- `x-style-translator` 已在 0.2.2 完成迁移；Task 8 的 dotfile 修复后用它或 fixture 回归 `dab-check --strict`，不重复 0.2.2 迁移。

- [ ] **Step 5: Commit**

```bash
git add AGENTS.md README.md README.zh.md CHANGELOG.md CHANGELOG.zh.md docs .agents/notes .agents/skills package.json skills scripts/dab-check.mjs scripts/dab-gates.json
git commit -m "docs: complete Agent Note lifecycle and archive guidance"
```

## Self-Review

- Spec coverage:
  - lifecycle/path/class/format → Task 1、4、7；
  - archive manifest/freeze → Task 2、3、7；
  - archive command/skill → Task 5、6；
  - supersession/link → Task 2；
  - 0.2.2 compatibility/guide migration → Task 4、7；
  - DAB dogfood/docs/version → Task 9；
  - change gate dotfile / `.gitkeep` → Task 8。
- Type consistency: `validateActiveNote`、`validateNoteLinks`、`validateSupersession`、`verifyArchivedNotes`、`ArchiveManifest`、`NotesArchiveResult` 在所有任务中保持同名；Task 5 和 Task 7 均消费 Task 1-3 的 shared 接口；Task 8 的 `matchesChangePath` 与 runner helper 同语义。
- Review Focus 已绑定测试：archive tamper（Task 3/7）、archive links（Task 2/5）、legacy guide 修改（Task 4）、归档回滚（Task 5）、双语 heading（Task 1/7）、dotfile classification（Task 8）。
- Proportion: plan 只列出接口、文件、测试断言和步骤；具体实现留给 executor，没有复制完整函数体。
