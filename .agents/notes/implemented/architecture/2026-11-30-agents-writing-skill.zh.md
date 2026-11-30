# Agent Note: 根 AGENTS 写作 skill

Status: implemented

[English](2026-11-30-agents-writing-skill.md) | 中文

## 问题

当 scanner 找不到 build、lint 或 typecheck 命令时，`dab init` 会在根 `AGENTS.md` 写入 `TODO: add a command`。现有 authoring skill 集合覆盖项目 docs、architecture 和 decision notes，但没有 skill 负责根 `AGENTS.md`。`dab detect` 的内容检查也只到 `docs/AGENTS.md` 和 `docs/architecture.md`，因此这些根 TODO 既不会被 skill 初始化，也不会成为 checklist 的下一步。

## 决策

- 新增第四个受管 authoring skill `dab-agents-writing`，通过同一个 authoring pack 和 managed-skill 机制安装、更新。
- 根 `AGENTS.md` 指向 `dab-agents-writing`；`docs/AGENTS.md` 和 CLI skill 列表也列出它。
- skill 从仓库证据初始化项目事实和命令。只有仓库证明存在的命令才保留；缺失命令对应行删除，而不是发明命令或留下无法回答的 TODO。真正需要 owner 决定的内容可以保留 `TODO(owner): question`。
- `dab detect` 扫描根 `AGENTS.md` 的 `TODO:`/`TODO(owner):` 标记，包括 inline code 中的命令占位符。它报告 Instructions warning，next 为 `use dab-agents-writing`。该 warning 非 strict，因此缺少命令的新项目可以先采用门禁，再由项目 agent 调用 skill。
- `init` 和 `normalize` 不生成内容；项目 agent 在具备证据后调用 skill。

## 备选方案

**扩展 `dab-doc-writing`。** 被拒绝：根 `AGENTS.md` 是 agent 指令，不是项目文档；混合职责会让放置规则和所有权变模糊。

**让 `dab init --ai` 填充根 AGENTS。** 被拒绝：`init` 是一次性脚手架，而根 AGENTS 会随命令和项目边界演进。skill 可重复使用且由证据驱动。

**删除模板中的命令 TODO，不提供 skill。** 被拒绝：这会隐藏命令知识缺口，而不是给项目初始化流程。

**把根 AGENTS TODO 设为 strict。** 被拒绝：没有 build/lint/typecheck 命令的新项目会在用户拥有证据之前 strict 失败。warning 应可见、可操作，但不阻塞采用。

## 后果

- Authoring pack 现在安装四个受管 skills；`dab detect`、normalize JSON 和文档列表都必须包含第四个。
- 根 AGENTS 命令 TODO 会出现在 Instructions 组，并指向 `dab-agents-writing`。
- skill 不能发明命令；真正缺少 build/lint/typecheck 的项目删除对应行，真正的 owner 问题保留为 `TODO(owner): question`。
- DAB 通过普通 normalize 路径 dogfood 新 skill；没有手工复制。
- 存量项目下次 normalize 会获得新 skill；已有 authored skills 和根 AGENTS 内容保持不变。

## 验证

- `pnpm test` 覆盖新 skill 安装、受管更新、detect skill 条目和根 TODO warning。
- Dogfood normalize 后 DAB 的 `dab detect --strict` 保持干净；带根命令 TODO 的生成项目报告一条非 strict Instructions warning，next 为 `use dab-agents-writing`。
- `pnpm doc-sync` 校验更新后的 EN/ZH/i18n 文档和 Agent Note。

## 相关

- [实践层](2026-11-23-practice-layer.zh.md)
- [受管 authoring skills](2026-11-24-managed-skills.zh.md)
- [文档指南](../../../../docs/AGENTS.md)
- [CLI](../../../../docs/user/cli.zh.md)
