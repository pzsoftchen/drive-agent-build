# Agent Note: 推荐的 superpowers 插件检测

Status: implemented

[English](2026-11-30-superpowers-plugin.md) | 中文

## 问题

Superpowers 是 DAB 推荐用于 planning、TDD、subagent 和 review 的 workflow 插件，但 DAB 没有信号表明它不可用。用户只能从外部文档了解插件，`dab detect` 也无法区分推荐环境和缺失的项目依赖。

## 决策

- 把 superpowers 定位为推荐的 Claude Code 插件，而不是必需的项目事实。
- 通过只读公共命令 `claude plugin list --json` 检查 `superpowers@claude-plugins-official`。
- 已安装并启用时报告信息性的 `[OK] superpowers` 行；可用时显示安装版本。
- 缺失或禁用时报告非 strict warning，并提供 `next` 命令：
  - `claude plugin install superpowers@claude-plugins-official`
  - `claude plugin enable superpowers@claude-plugins-official`
- 不把该 warning 作为 `--strict` 失败条件。项目可以使用其他 workflow，插件状态也是机器本地的。
- Claude Code 缺失或版本不兼容，或 `plugin list --json` 失败、不可读时，省略该行，而不是声称插件缺失。
- 从不从 `dab`、`normalize` 或 detect 安装或启用插件。DAB 不访问网络，也不把插件状态保存进项目；它只读取命令输出。

## 备选方案

**直接扫描 `~/.claude/plugins`。** 拒绝：这是内部缓存布局，不是公共契约，会把 DAB 绑定到机器状态。

**把 superpowers 设为严格依赖。** 拒绝：不能因为开发者或 CI 缺少可选全局插件就把项目报告为不健康。

**从 `normalize` 安装插件。** 拒绝：normalize 是项目级、离线和确定性的；插件安装是机器级副作用。

**不在检测安装状态的情况下对所有项目显示 warning。** 拒绝：会把推荐变成持续噪音，也不告诉用户插件是否已经可用。

## 后果

- 该行依赖环境：安装了 superpowers 的机器显示 OK；有 Claude Code 但没插件的机器显示 warning。
- 没有 Claude Code 的 CI 省略该行；有 Claude Code 但没插件的 CI 得到 warning，但不会让 `--strict` 失败。
- install 和 enable 命令必须由单一文档位置维护，以便跟进 marketplace 变化。
- 不新增 `dab` 命令、项目 schema 或生成产物。

## 验证

- 单元测试覆盖 installed、missing、disabled、命令失败和无效 JSON。
- Detect 集成测试覆盖 OK、missing 和不可读 plugin list 行为。
- `pnpm test`、`pnpm typecheck` 和 `pnpm doc-sync` 通过。
- 本地插件已安装并启用时，`dab detect` 显示 `[OK] superpowers`。

## 相关

- [Claude Code 集成](../../../../docs/user/claude-code.zh.md)
- [项目门禁](../../../../docs/user/gates.zh.md)
- [路线图](../../../../docs/roadmap.zh.md)
