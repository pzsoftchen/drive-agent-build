# Agent 决策记录：同变更门禁

Status: implemented

[English](2026-11-28-g9-change-gate.md) | 中文

## 问题

G1 给项目提供了稳定的门禁 runner，但 runner 看不到一次变更改了什么。Agent 可以只改源码、不补测试、文档或决策记录，而所有门禁仍然通过。缺少的是可见性，不是代码正确性：G9 要让“这次 code 变更带有匹配的 tests 和 docs”可见、可配置且可移植。

## 决策

- G9 扩展 G1 而不是替代它：复用同一份 authored `.agents/gates.yaml`、稳定的 `scripts/dab-check.mjs`、生成快照、detect `Verification` 组和受管更新规则。它不新增 `dab` 命令，也不生成 CI 文件。
- `change` 是可选的第四个门禁维度。缺少 `change` 等价于 off。该段存在时 `mode` 必填，`checks` 默认 `[tests, docs]`，`base` 默认 `origin/main`，`notes` 需要显式加入。生成的 starter 写入 advisory 段，但 normalize 永不改写已有配置。
- 路径分组默认使用保守的静态 glob：`code` 覆盖 `src/**`、`app/**`、`lib/**`、`packages/**`、`cmd/**` 和 `server/**`；`tests` 使用任意深度的 `**/test/**`、`**/tests/**`、`**/__tests__/**` 和 `**/androidTest/**`，加上 `**/*.test.*` 和 `**/*.spec.*`；`docs` 使用 `**/docs/**`、`**/README*`、`**/CHANGELOG*`、`**/AGENTS.md` 和 `**/CONTRIBUTING*`；`notes` 覆盖 `.agents/notes/**`；默认 ignore 覆盖任意深度的 `**/dist/**`、`**/build/**` 和 `**/node_modules/**`，同时保持 `.claude/**`、生成的 gate 文件、受管 skills 和 lockfile 为根锚定。因此嵌套 monorepo、Android `androidTest` 和 `src/docs` 路径不会被误分类为 code。显式分组按字段覆盖，显式 `ignore` 完全替换默认 ignore 列表；替换列表必须非空，因此 `ignore: []` 会被拒绝。实现不使用 scanner source dirs，因此非常规布局必须配置 `paths.code`。
- 分类依次应用 ignore、tests、notes、docs、code 和 other。tests 优先于 notes、docs 和 code，因此 `src/foo.test.ts` 是 test。notes 优先于通用 docs glob 和宽泛的 code glob，因此 `.agents/notes/README.md`、`.agents/notes/AGENTS.md` 和 `.agents/notes/**` 保持 notes，不是 source。
- runner 用 `git diff --name-only --diff-filter=ACMR --relative <merge-base>...HEAD` 采集已提交路径，并采集已暂存和未暂存路径，然后去重排序。删除不计入，rename 使用新路径。Git 只读：不 fetch、不访问网络、不写工作区。
- 未跟踪文件不进入 diff。新增文件必须先暂存或提交，gate 才能分类它；这是三种只读 diff 的有意限制，并记录在用户文档中。
- 没有 code 变更时输出一条聚合 `PASS`，detail 为 `no code changes; change checks skipped`；不产生每个 check 一行的 SKIP。存在 code 变更时，每个配置的检查都有匹配路径则一行通过；否则输出一条 `WARN`，required 下为 `FAIL`，并列出缺失分组。
- 退出行为沿用 G1：advisory 和 check warning 退出 `0`（不带 `--strict`），带时退出 `1`；required 失败退出 `1`；无法解析的 base、无效快照或 git 错误是 `CONFIG`，无论 mode 都退出 `2`。`mode: off` 是唯一豁免，且不运行 git。
- `DAB_CHANGE_BASE` 覆盖 `base`，用于本地和 CI。`dab detect` 只报告解析后的 mode、checks 和 base，从不运行 `git diff`；runner 是唯一执行 diff 的地方。
- 没有 `change` 的旧配置和旧快照保持有效并报告 `SKIP`。Normalize 只在 authored 配置包含 `change` 时编译进快照，快照 hash 覆盖解析后的段。
- CI 用户必须提供历史：GitHub Actions 需要 `fetch-depth: 0`，其他 provider 设置 `DAB_CHANGE_BASE` 或 `change.base`。缺少 base 绝不是静默通过。

## 备选方案

**对每个 code 变更硬性要求 tests 和 docs。** 被拒绝：路径规则只能证明某个文件没有变化，不能证明它应该变化。配置、生成器、重构和实验会产生大量误报。Advisory first 保持信号可信，`required` 是显式的项目选择。

**只依赖 PR checklist。** 被拒绝作为唯一机制：checklist 不会运行，无法在本地或 CI 失败，也不留下 runner 证据。它可以作为补充。

**新增 `dab change` 命令。** 被拒绝：G1 的契约是一个项目本地 runner 且不新增命令。独立命令会重复二进制解析、CI 接线和退出语义。

**只为 GitHub Actions 实现。** 被拒绝：DAB 避免绑定单一 CI provider。只读 git diff 加 `DAB_CHANGE_BASE` 可运行于任何 provider 和本地。

**用 AST 或语义分析判断是否需要 tests 或 docs。** 被拒绝：这是语言特定且不可靠的，超出路径证据范围。G9 报告证据，不判断意图或代码质量。

## 后果

- Advisory 是 starter 默认值，因为路径模型可能产生误报。想要硬性同变更规则的项目显式选择 `required`。
- 缺失或不可读的 base 是响亮的 `CONFIG` 和退出 `2`，绝不是静默通过。CI 必须获取足够历史或覆盖 base。
- 本地运行包含已暂存和未暂存变更，因此脏工作区可能在提交前 warning。CI 只看到相对 base 的已提交分支变更。
- 未跟踪文件在暂存或提交前不可见。用户必须先 `git add` 新文件，再期待 gate 分类它。
- 默认 code 路径是静态的，而不是 scanner 推导的。使用 `backend/`、`apps/` 或其他布局的项目需要扩展 `paths.code`；否则其源码变更会被归类为 `other`，并可能以 `no code changes` 假 PASS。误分类不只是 warning：被错误匹配的 docs、tests 或生成路径会变成 code，可能让 `required` gate 假 FAIL；而 `.agents/notes/**` 优先级和 `ignore` 始终生效。默认 tests、docs 和 ignore glob 都是任意深度，因此嵌套的 `packages/foo/docs`、`packages/foo/test`、`packages/foo/dist`、`app/src/androidTest` 和 `src/docs` 保持在其目标分组。
- glob 不匹配 dotfile 或隐藏路径段，且即使设置 `core.quotePath=false`，Git 仍可能对特殊文件名使用 C 风格引用；除非显式配置，这两种情况都会落入 `other`。
- 旧配置和旧快照保持有效，因此采用是 add-only。被修改、无版本和较新的生成产物仍按原规则保留，因此过期的 runner 必须先 normalize 才能运行同变更维度。
- DAB 用 tests 和 docs 检查 dogfood 一个 advisory change gate。G9 分支能通过，是因为 Task 1-4 加了 tests，Task 5 加了 docs。
- G1 仍是执行基础：source 保持固定第一 gate，同变更维度是附加的。G9 不改变发布版本、tag 或 CI 生成。

## 验证

- `pnpm test`：74 个测试文件、1072 个测试通过，包含 `test/e2e/change-gate.test.ts`。同变更 runner 和 e2e 套件显式声明 60s 超时，因为它们会初始化真实 git 仓库；这让它们在负载较高的 CI 主机上保持稳定，且不改变被测行为。
- `pnpm typecheck`：无错误。
- `pnpm doc-sync`：配对、链接、排版、预算和 Agent 决策记录检查通过。
- `pnpm build`：TypeScript 编译通过。
- `node scripts/dab-check.mjs --strict`：退出 `0`；source、tests、typecheck 和 build 通过，docs 报告 `SKIP`，change 报告 `PASS`，因为分支同时包含 tests 和 docs。
- `node dist/cli.js detect --strict`：退出 `0`；change 行报告 `advisory; tests,docs; base origin/main`。
- `node dist/cli.js normalize --dry-run`：没有待写入内容。
- E2E 测试调用 `initializeProject` 和 `normalizeProject` 实现函数，再在真实 git 仓库中运行生成的 runner（不是编译后的 CLI）：code-only advisory 为 `WARN`，code 加 test 为 `PASS`，required 缺少 test 为 `FAIL` 并退出 `1`，缺失 base 为 `CONFIG` 并退出 `2`，没有 `change` 的快照为 `SKIP`。
- `git diff --check`：干净。

## 相关

- [架构](../../../../docs/architecture.zh.md)
- [项目门禁](../../../../docs/user/gates.zh.md)
- [CLI](../../../../docs/user/cli.zh.md)
- [G9 同变更门禁设计](../../../../docs/superpowers/specs/2026-11-27-g9-change-gate-design.md)
- [G1 项目门禁记录](2026-11-25-g1-gates.zh.md)
