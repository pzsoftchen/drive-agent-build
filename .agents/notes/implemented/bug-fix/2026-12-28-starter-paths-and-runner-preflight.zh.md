# Agent Note: Starter change paths 与 runner Node 预检

Status: implemented

[English](2026-12-28-starter-paths-and-runner-preflight.md) | 中文

## Problem

生成的 gate starter 写入了只包含治理路径的显式 `change.paths.code` 列表。由于显式 `paths` 会按字段替换默认值，新项目中的 `src/content.js` 等源码文件以及 `package.json`、`manifest.json` 等根清单文件会被归类为 `other`。生成的 runner 还在未检查 Node.js 运行时的情况下调用 `path.matchesGlob`，因此较旧的运行时会以 `TypeError` 失败，而不是报告配置结果。

## Decision

- 为 starter `change.paths.code` 从 `DEFAULT_CHANGE_PATHS.code`、项目清单 `**/package.json` 和 `**/manifest.json` 以及治理配置路径构建列表。
- 对生成的 runner 预检 Node.js `>= 20.17.0` 或 `>= 22.5.0` 且带 `path.matchesGlob`；不支持的运行时在运行任何 gate 前报告 `config.node CONFIG` 并退出 `2`。
- 保持现有 authored `.agents/gates.yaml` 不变，并为更早 DAB 版本生成的项目记录手动更新 `change.paths.code`。
- 重新生成 `scripts/dab-check.mjs`（通过 `dab normalize`），并更新成对的 gates 和 architecture 文档。

## Alternatives considered

**保留仅含治理路径的 starter 列表并依赖默认 paths。** 拒绝：任何显式 `paths.code` 都会替换默认分组，因此 starter 列表无法隐式继承默认值。

**把 runner 的 Node.js 下限提高到 24.8 或 24.9。** 本次修复拒绝：runner 需要 `path.matchesGlob`，Node 20.17 和 22.5 已提供；在文档中说明 ExperimentalWarning 和 DAB CLI 的 `>= 24.9` 要求即可保持兼容。

**在 normalize 中重写现有 authored gate 配置。** 拒绝：authored 配置属于项目，不应被静默改写；改为在文档中提供手动更新说明。

## Consequences

- 新 starter 把默认源码 glob、`**/package.json` 和 `**/manifest.json` 归类为 code，因此之前落入 `other` 的变更也会触发代码检查。
- Node 20.17–20.x 和 22.5–24.7 会输出 `ExperimentalWarning`（change gate 调用 `path.matchesGlob` 时）；Node 21.x 和 22.0–22.4 会以 `config.node CONFIG` 预检失败。
- 现有项目保留旧 `paths`，直到更新 `.agents/gates.yaml`。
- 由于匹配是 dot-aware 的，清单和源码 pattern 也会匹配隐藏目录下的文件。

## Verification

- Starter 测试把 `src/content.js`、`package.json` 和 `manifest.json` 归类为 code。
- Generated runner 测试覆盖低于 20.17 的 Node.js 版本、20.17 边界，以及缺失 `path.matchesGlob` API；预检失败时不运行任何 gate。
- `pnpm test`、`pnpm typecheck`、`pnpm doc-sync` 和 `node scripts/dab-check.mjs --strict` 通过。

## Related

- [项目门禁](../../../../docs/user/gates.zh.md)
- [治理变更完整性](../architecture/2026-12-04-governance-integrity.zh.md)
- [G9 change gate](../architecture/2026-11-28-g9-change-gate.zh.md)
