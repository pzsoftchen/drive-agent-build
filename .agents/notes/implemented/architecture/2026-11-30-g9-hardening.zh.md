# Agent Note: G9 change gate 加固

Status: implemented

[English](2026-11-30-g9-hardening.md) | 中文

## 问题

G9 把 `change` 作为可选门禁，但 0.1.4 仍可能让 `required` 在变更路径没有命中 `paths.code` 时静默通过。使用 `backend/` 或 `apps/` 的项目因此得到 `PASS (no code changes)`，而不是“源码变更缺少 tests 或 docs”的证据。Gate 也会排除未跟踪文件，Git 的路径引用还可能让特殊文件名落入 `other`。

DAB 自己的 CI 没有运行项目 runner，本地和 CI 的 gate 路径不一致，dogfood 停留在 `27/28`。

## 决策

- 把每个未分类路径视为信号。`required` 失败；`check` 和 `advisory` 产生 warning；`--strict` 把 warning 提升为失败。消息列出有限数量的样例，并指向 `change.paths` 或 `change.ignore`。
- 用 `git ls-files --others --exclude-standard -z` 纳入本地未跟踪文件；`.gitignore` 和 `change.ignore` 仍然优先。
- 用 NUL 分隔读取 committed、staged、unstaged 和 untracked 路径，移除 `core.quotePath=false` 规避手段。
- 只在 Windows 归一化反斜杠；POSIX 文件名保留字面反斜杠。人类输出转义换行和控制字符。
- 不从 scanner 推导 code 根。scanner 只识别固定目录集合，自动推导仍会漏掉自定义布局，并把 scanner 演化带进 snapshot。
- 不默认 ignore 治理路径。`.github/**`、`**/package.json` 和 `.agents/gates.yaml` 除非项目显式分类，否则进入 `other`。DAB dogfood 在 `change.paths.code` 中分类它们。
- DAB CI 运行 `node scripts/dab-check.mjs --strict`，其 `DAB_BIN` 指向本地构建的 binary；生成项目 CI 仍不在产品范围内。
- Schema 不变。新行为位于生成的 runner 中，需要 `dab normalize`；modified、newer 和 unversioned runner 保留旧行为。

## 备选方案

**从 scanner 推导 code 根。** 推迟：scanner 只知道固定顶层名称，仍会漏掉 `backend/` 和任意布局，并让分类依赖 scanner 演化。

**把所有 `other` 当作 code。** 拒绝：配置和数据变更会被要求 tests/docs，产生噪声，最终促使项目关闭 gate。

**只 warning，不让 `required` 失败。** 拒绝：false pass 仍然存在，只是多了输出。

**为 dotfile 支持引入 glob 依赖。** 拒绝：显式 paths 和未分类保护已经能防止静默通过，不值得为这个版本增加依赖。

**继续排除未跟踪文件。** 拒绝：新的本地源码文件可能在 staged 之前通过，这是本版本要消除的常见本地/CI 偏差。

**默认 ignore 治理文件。** 拒绝：gate 配置、CI 移除或测试脚本变更可能因此对 gate 不可见。项目应显式分类。

## 后果

- 已有的 `required` 项目可能因为以前被视为 `other` 的路径而失败。迁移方式是显式 `paths`/`ignore`，不是退回 advisory。
- 隐藏路径仍没有完整的 dotfile glob；未显式配置时进入 `other`，不能静默通过。
- 本地运行现在会看到未跟踪文件。项目必须通过 `.gitignore` 或 change `ignore` 忽略临时文件。
- DAB CI 会重复 build/test/typecheck，因为 runner 是真实 dogfood 路径。本版本接受这份成本。
- 项目仍可把 `change.mode: off` 或移除 CI runner 步骤。Branch protection 和外部审计不属于 DAB。
- 不新增命令、schemaVersion 或 snapshot 字段。

## 验证

- `pnpm test`：74 files / 1104 tests 通过。
- `pnpm typecheck`：无错误。
- `pnpm doc-sync`：无问题。
- `pnpm build`：通过。
- `DAB_BIN="$PWD/dist/cli.js" node scripts/dab-check.mjs --strict`：通过，dogfood 为 `28/28`。
- `node dist/cli.js detect --strict`：通过。
- `node dist/cli.js normalize --dry-run`：无待写入项。

## 相关

- [G9 change gate 记录](2026-11-28-g9-change-gate.zh.md)
- [G9 加固设计](../../../../docs/superpowers/specs/2026-11-30-0.1.5-gate-hardening-design.md)
- [项目门禁](../../../../docs/user/gates.zh.md)
- [架构](../../../../docs/architecture.zh.md)
