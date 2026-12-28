[English](gates.md) | 中文

# 项目门禁

门禁是 `dab init` 和 `dab normalize` 生成的项目本地执行入口。runner 检查 DAB 源漂移，并运行项目自己的 code 和 docs 命令。门禁文件始终 project-only：global scope 不生成它们，门禁也不新增 `dab` 命令。

## 文件

| 路径 | 归属 | 用途 |
|---|---|---|
| `.agents/gates.yaml` | authored | 门禁 mode、命令和项目配置需求。 |
| `scripts/dab-check.mjs` | generated | 稳定 runner；不包含项目命令。 |
| `scripts/dab-gates.json` | generated | 从 `.agents/gates.yaml` 编译；scanner 只在配置缺失时生成 starter，永不回填已有配置。 |

- `.agents/gates.yaml` 是 authored source。`dab init` 和 `dab normalize` 只在缺失时创建，永不覆盖。
- `scripts/dab-check.mjs` 带 `// dab-gate-runner: <version> sha256=<hash>` 标记。`scripts/dab-gates.json` 记录 `generated.dabVersion` 和规范化 `gates` 对象的 SHA-256 hash。
- Normalize 更新未修改的较旧 runner 或过期快照。被修改、无版本或较新的生成文件会保留并产生 warning；永不覆盖或降级。
- runner 只读取 JSON 快照。它不解析 YAML，也不内嵌项目命令。

## 前置条件

- 生成的 runner 需要 Node.js `>=20.17`（或 `>=22.5`）并带 `path.matchesGlob`；Node 21.x 和 22.0–22.4 缺少该 API，Node 20.17–20.x 和 22.5–24.7 将该 API 标记为实验性（change gate 运行时会打印 `ExperimentalWarning`），24.8 起稳定。DAB CLI 本身需要 Node.js `>=24.9`；在较旧的宿主上，必需的 `source` gate 仍需要可在受支持 Node 运行时上执行的 DAB 二进制，例如通过 `DAB_BIN` 提供。运行时版本过低或缺少该 API 时，runner 会在执行 gate 前报告 `config.node CONFIG`。
- 固定 `source` gate 需要 DAB 二进制。runner 依次解析 `DAB_BIN`、`node_modules/.bin/dab`，最后是固定版本的 `npx --yes @saydone/dab@<snapshot.dabVersion>`；不使用裸 `dab`（位于 `PATH`）。固定版本 npx fallback 可以安装该精确版本；离线环境必须提供 `DAB_BIN` 或项目本地依赖。选中的 binary 执行 `dab detect --strict`，按 manifest 的 `generated.dabVersion` 检查；snapshot 落后本身不会覆盖 manifest。若没有 `DAB_BIN` 或本地依赖且 snapshot 落后，npx fallback 可能运行旧 DAB 并失败，直到 `dab normalize` 更新 snapshot。
- Xcode、Android SDK、Maven、Gradle 或 Swift 等项目工具必须已安装。缺少工具会让对应命令失败，绝不静默跳过。

## 配置

```yaml
version: 1
gates:
  source:
    mode: required
  code:
    commands:
      test:
        command: pnpm test
        mode: required
      typecheck:
        command: pnpm typecheck
        mode: required
      lint:
        command: pnpm lint
        mode: advisory
  docs:
    mode: check
```

- `version` 为 `1`；未知版本是配置错误。
- `source.mode` 始终是 `required`，不能关闭。
- `code.commands` 接受 `test`、`typecheck`、`lint` 和 `build`。命令条目必须有且只有一个 `command` 或 `xcodebuild`。
- `command` 是项目可信的命令字符串，由平台 shell 在项目根目录执行。`command: null` 表示命令需要项目配置，不是通过。
- `command` 是项目可信的命令字符串或非空字符串数组，由平台 shell 在项目根目录执行。数组按顺序执行每条命令；失败会以 `test[0]` 等稳定名称逐条报告。`command: null` 表示命令需要项目配置，不是通过。可选 `timeoutMs` 是该维度的总预算；预算耗尽报告 `TIMEOUT`，剩余命令报告 `SKIP`。
- `xcodebuild` 要求 `project` 或 `workspace` 二选一，并提供 `scheme` 和 `destination`；`configuration` 可选。Normalize 会把它编译成快照中等价的 `xcodebuild test ...` 命令。
- `docs.command` 可选。没有它时 docs gate 报告 `SKIP`，因为生成的 docs 和 practice 已由 `source` gate 检查。
- 显式空 `code.commands: {}` 是允许的。当配置和 scanner 都没有命令时，runner 报告 `WARN`，`dab detect` 报告 `verification.commands-empty`；两者都不是假通过。当 scanner 检测到命令而配置为空时，`dab detect` 改为报告 `verification.command-missing`。

`test` 和 `typecheck` 是 scanner 要求的维度。当 scanner 检测到其中一个而配置省略它时，`dab detect` 报告 error（`verification.command-missing`）。唯一的豁免方式是显式写入 `mode: off`；删除键不是豁免。

| Mode | 失败行为 |
|---|---|
| `required` | Runner 非零退出；`dab detect --strict` 把缺失的必需命令视为 error。 |
| `check` | 报告 `WARN`；只在 `--strict` 时阻断。 |
| `advisory` | 报告 `WARN`；只在 `--strict` 时阻断。 |
| `off` | 报告 `SKIP`；显式豁免，永不视为通过。 |

`check` 和 `advisory` 当前共享 runner 行为。`check` 用于项目计划提升的检查，`advisory` 用于可选或高成本工作。

## 何时添加门禁

重复出现的 review 纠正是添加门禁的信号。优先选择检查或模型改动，而不是 prose 规则。

1. 把检查加为项目命令或脚本。规则稳定前先用 `mode: check`。
2. 提升门禁前，先移除或修复已有违规；不要把旧例子留给下一个 Agent。
3. 当检查稳定且项目打算强制执行时，提升为 `mode: required`。
4. 如果规则无法检查，把它写进 `AGENTS.md` 或 skill，作为行为约定，并记录原因。

项目自己的验证命令可以使用门禁槽位。命令从项目根目录运行；DAB 执行它，但不实现 driver：

```yaml
  code:
    commands:
      lint:
        command: pnpm verify:ui
        mode: check
```

测试套件使用 `test`，检查或验证脚本使用 `lint`。`advisory` 用于可选或高成本工作，不用于项目打算强制的规则。提升路径见 [工程纪律](../concepts/engineering-discipline.zh.md)。

## 命令与退出码

```bash
node scripts/dab-check.mjs
node scripts/dab-check.mjs --strict
node scripts/dab-check.mjs --json
```

- Node 预检通过后，runner 先执行 `source`，再执行每个已配置的 code 和 docs 命令，最后执行可选的 `change` gate。失败后不会短路。预检失败时只报告 `config.node CONFIG` 并退出 `2`，不会执行任何 gate。
- 人类输出为每个 gate 打印一行 `GATE <id> <STATUS>`，最后打印 `GATE RESULT PASS|PASS (warnings)|FAIL|SKIP exit <code>`。
- `--json` 输出 `{ schemaVersion, status, gates, ok }`。每个 gate 包含 `id`、`status`、`required`、`mode`、`enforced`、`command`、`exitCode`、`durationMs` 和 `warnings`；命令输出只在人类模式下流式显示，不包含在 JSON 中。`status` 是 `pass`、`pass-with-warnings`、`fail` 或 `skip`；`enforced` 对 required gate 或 `--strict` 下的 check/advisory gate 为 true。
- `0`：所有 required gate 通过；check 和 advisory gate 可以有 warning。
- `1`：至少一个 required gate 失败，或 `--strict` 提升了 warning。
- `2`：不受支持的 Node.js 运行时、快照无效或缺失、命令未解析、缺少 DAB 二进制或其他 runner 错误。

每个 gate 状态是 `PASS`、`FAIL`、`WARN`、`TIMEOUT`、`SKIP`、`CONFIG` 或 `ERROR` 之一。`CONFIG` 覆盖 `config.node` 预检失败、`command: null` 条目和无效或缺失快照；缺少 DAB 二进制是 `ERROR`。两者都以 `2` 退出，且 `CONFIG` 无论条目 mode 如何都退出 `2`。使用 `mode: off` 显式豁免命令。

## 同变更门禁

`change` gate 是可选的第四个维度。它用 git base 比较变更路径，在 code 变更没有伴随配置的 tests、docs 或 notes 时报告。

```yaml
  change:
    mode: advisory
    checks: [tests, docs]
    base: origin/main
```

- `change` 可选。没有它的配置视为 off，没有它的旧快照也视为 off。DAB 生成的 starter 写入 advisory `change` 段，但不会改写已有配置。starter 会解析实际存在的 base ref（`origin/main`、`origin/master`、`origin/HEAD`、本地 `main`、本地 `master`，最后 `HEAD`）；非 git 仓库或没有 commit 时写入 `mode: off`，而不是无法解析的 base。在提升为门禁前，用 `change.base` 或 `DAB_CHANGE_BASE` 选择其他 ref。
- `mode` 在 `change` 存在时必填。`off` 是唯一显式豁免；`check` 和 `advisory` 保持 warning，`required` 以退出码 `1` 失败。
- `checks` 默认 `[tests, docs]`；`notes` 需要显式加入。除非 `mode` 为 `off`，否则至少需要一个检查。
- 对 authored 配置，`base` 默认 `origin/main`；生成的 starter 始终写入显式解析后的 base 或 `mode: off`。`DAB_CHANGE_BASE` 可在本地或 CI 实验中覆盖。无法解析的 base 是 `CONFIG` 和退出码 `2`，绝不是通过。
- `paths` 按字段覆盖一个或多个默认分组。`ignore` 完全替换默认 ignore 列表；替换列表必须非空，因此 `ignore: []` 会被拒绝。ignore 在分类前应用。
- 被 `change.ignore` 隐藏的治理路径会报告为 `change.governance-ignored`。`required` 下是 error；`check`/`advisory` 下是 warning，`--strict` 会失败。把这些路径从 `change.ignore` 移除，并在 `change.paths` 中分类。
- 只被分类到 `change.paths.notes` 的治理配置路径会报告为 `change.governance-unchecked`。`required` 下是 error；`check`/`advisory` 下是 warning，`--strict` 会失败。生成的 starter 把治理配置路径（`.agents/**`、`.github/**`、`.gitignore`、`dab.yaml`、`scripts/dab-check.mjs`、`scripts/dab-gates.json`）、默认 code glob（`src/**`、`app/**`、`lib/**`、`packages/**`、`cmd/**`、`server/**`）以及 `**/package.json` / `**/manifest.json` 放入 `change.paths.code`；`AGENTS.md`、`docs/AGENTS.md` 和 `docs/architecture.md` 归类为 docs，`.agents/notes/**` 仍然是决策内容。默认 ignore 不隐藏 `dab.yaml` 或 gate scripts。
- 现有项目保留其 authored `change.paths`；`dab normalize` 不会改写 `.agents/gates.yaml`。在 starter 包含默认 code glob 和清单文件之前生成的配置仍会把源码文件归类为 `other`；把默认 code glob 以及 `**/package.json` / `**/manifest.json` 加入 `change.paths.code` 即可采用新 starter 行为。
- 默认 `code` 分组是 `src/**`、`app/**`、`lib/**`、`packages/**`、`cmd/**` 和 `server/**`。布局在 `backend/`、`apps/` 或其他目录下的项目必须加入 `paths.code`；否则其源码变更会被归类为 `other`。未分类路径会让 `required` change gate 失败，在 `check`/`advisory` 下产生 warning，并提示加入 `paths` 或 `ignore`。
- 默认 tests、docs 和 ignore glob 都是任意深度，因此匹配这些模式的变更不会进入 `code`，也不会因缺少 tests 或 docs 让 `required` gate 假 FAIL。测试匹配 `**/test/**`、`**/tests/**`、`**/__tests__/**`、`**/androidTest/**`、`**/*.test.*` 和 `**/*.spec.*`；docs 匹配 `**/docs/**`、`**/README*`、`**/CHANGELOG*`、`**/AGENTS.md` 和 `**/CONTRIBUTING*`；ignore 覆盖 `**/dist/**`、`**/build/**` 和 `**/node_modules/**`。诸如 `packages/foo/test/setup.ts`、`packages/foo/docs/guide.md`、`packages/foo/dist/out.js`、`app/src/androidTest/...` 和 `src/docs/...` 的路径会由这些分组分类，而不是宽泛的 code glob；根路径如 `test/app.test.ts` 和 `docs/guide.md` 仍然匹配。位于 `build/`、`dist/` 或 `node_modules/` 下的真实源码默认会被 ignore；如果那是源码，请添加更窄的 `ignore` 或显式 `paths.code`。`.claude/**`、构建输出、`node_modules/**` 和 lockfile 保持根锚定 ignore；生成的 gate runner 和快照以及 DAB 受管 skills 故意不默认 ignore，以便治理变更被分类和 review。
- 分类顺序为 ignore、tests、notes、docs、code、other。测试路径优先于 notes、docs 和 code，因此 `src/foo.test.ts` 是 test；notes 优先于通用 docs glob，因此 `.agents/notes/README.md` 和 `.agents/notes/AGENTS.md` 保持 notes，不是 source。
- 只有至少一个 `code` 路径变化时才评估检查。未分类路径即使没有 code 变化也会被评估。没有未分类路径的 docs-only、tests-only 或 generated-only 变更报告一条聚合 `PASS`，detail 为 `no code changes`；不打印每个 check 一行。
- code 变化时，每个配置的检查在该分组有路径时通过，gate 报告一条 `WARN`（`required` 下变为 `FAIL`），列出缺失的分组。
- diff 是 `merge-base(base, HEAD)` 以来的已提交路径、已暂存路径、未暂存路径和 `git ls-files --others --exclude-standard` 的未跟踪路径的并集，去重并排序。rename 和 copy 使用新路径；删除不计入。本地运行纳入未跟踪变更；CI 只看到相对 base 的已提交分支变更。
- Git 路径使用 NUL 分隔（`-z`）读取，因此引号、反斜杠、控制字符和换行都会保留。POSIX 上的反斜杠是字面字符；Windows 反斜杠归一化为 `/`。人类输出在打印前会转义换行和控制字符。
- 已知限制：匹配通过 dot-aware 包装使用 Node 的 `path.matchesGlob`，因此隐藏路径段会像普通路径段一样匹配，`.agents/**`、`**/package.json` 和 `**/manifest.json` 等 pattern 也会匹配 `.github/` 或 `.cache/` 等隐藏目录下的文件。如果不需要匹配隐藏目录，请添加显式 `paths` 或 `ignore` 条目。`.github/**`、`**/package.json` 和 `.agents/gates.yaml` 不会默认 ignore；生成的 starter 会把它们分类到 `change.paths.code`，使用自定义 paths 的项目必须自行分类，否则会进入 `other`。未分类路径会失败或 warning，而不是静默通过。
- DAB dogfood 通过把 `.github/**`、`"**/package.json"` 和 `.agents/gates.yaml` 放进 `change.paths.code` 来显式分类治理路径；项目可以按需选择不同的 `paths` 或 `ignore`。
- 加固后的行为位于生成的 `scripts/dab-check.mjs`；运行 `dab normalize` 更新未修改的较旧 runner。被修改、较新和无版本的 runner 保留旧行为，`dab detect` 会报告这些状态。
- 项目仍可把 `change.mode: off` 或移除 CI runner 步骤。Branch protection、required workflows 和外部审计不属于 DAB，也不由 `paths.code` 保证。
- runner 从不 fetch。在 GitHub Actions 中使用 `actions/checkout` 并设置 `fetch-depth: 0`，保证 base ref 存在；其他 provider 设置 `DAB_CHANGE_BASE` 或 `change.base`。
- `dab detect` 不运行 `git diff`；它只报告配置的 mode、checks 和 base。runner 是唯一执行 diff 的地方。
- 不新增 `dab` 命令。同变更门禁在 `scripts/dab-check.mjs` 内运行，DAB 仍然不生成 CI 文件。

## Detect 集成

`dab detect` 增加 project-only 的 `Verification` 组，检查 config、runner、快照、命令接线和 CI 引用，不执行项目命令。`dab detect --strict` 是固定的 `source` gate。

- 缺失 config、runner 或快照，以及未修改但过期的产物，都是 warning，会让 `--strict` 失败。
- 无效、不可读或格式错误的配置是 error：`verification.config-invalid`、`verification.config-unreadable` 或 `verification.config-yaml`。
- scanner 检测到但配置省略的必需命令是 `verification.command-missing`，即 error。
- 未解析命令是 `verification.command-needs-config`，会让 `--strict` 失败的 warning；runner 报告 `CONFIG`。
- 被修改、无版本和较新的 runner 或快照会保留并保持非 strict：`verification.runner-modified`、`runner-unversioned`、`runner-newer`、`snapshot-modified`、`snapshot-unversioned` 和 `snapshot-newer`。
- 缺少 CI 引用是 `verification.ci-missing`，非 strict，并提供加入 runner 的 next action。GitHub workflow 引用了 DAB，但没有 `push`/`pull_request`/`merge_group` trigger 时是 `verification.ci-manual-only`，在 strict 下失败。DAB workflow 的 YAML 无法解析时是 `verification.ci-unparseable`，同样 strict-fatal。完全没有命令是 `verification.commands-empty`，非 strict。
- `Verification` 组增加一行 `change`。没有 `change` 的配置报告 `SKIP: change gate off` 并保持非 strict；有效配置报告 `mode`、checks 和 base。无效的 `change` 段是 `verification.config-invalid`。Detect 从不执行 `git diff`。
- 受管门禁路径不是普通文件或会逃逸项目时，`verification.artifact-path` 是 error；planning 和写入之间文件被并发修改时，`verification.artifact-concurrent-change` 是 normalize 阶段的 warning。
- `verification.starter-invalid` 表示 scanner 默认值生成了无效 starter；应作为 DAB bug 报告。

升级既有项目时，先运行 `dab normalize` 再运行 `dab detect --strict`，以便创建或刷新缺失、过期的门禁产物。被保留的 modified、unversioned 和 newer 产物需要人工评审。

空命令 warning 在不同工具间可能不同：`dab detect` 让 `verification.commands-empty` 保持非 strict，因为它描述项目状态；而 `node scripts/dab-check.mjs --strict` 会让 runner 的 `WARN` 变成退出码 `1`。

## 技术栈检测

`dab init` 和 `dab normalize` 在不执行构建工具的情况下检测这些技术栈：

| Stack | 证据 | Starter 命令 |
|---|---|---|
| Java Maven | `pom.xml`；`mvnw` 或 `mvnw.cmd` | `./mvnw test` 和 `./mvnw -DskipTests compile`，或 `mvn` 等价命令。 |
| Java Gradle | 没有 Android plugin 的 `build.gradle[.kts]` 或 `settings.gradle[.kts]` | `./gradlew test` 和 `classes`，或对应的 `gradle` 命令。 |
| Android | Android Gradle plugin 或 `app/src/main/AndroidManifest.xml` | `./gradlew test`、`lint`、`assembleDebug`；unit test，不是 connected test。 |
| iOS SwiftPM | `Package.swift` | `swift test`、`swift build`；`swiftlint` 在存在 `.swiftlint.yml` 时加入。 |
| iOS Xcode | `*.xcodeproj` 或 `*.xcworkspace`；`Podfile` 和 `Cartfile` 是附加证据 | test 为 `needs-config`；不猜 scheme 或 destination。 |
| Node、Python、Go、Rust | 现有 lockfile 和构建文件 | 保持现有 scanner 行为。 |

- 优先使用 wrapper。在 Windows 上，runner 把 `./mvnw` 映射为 `mvnw.cmd`，把 `./gradlew` 映射为 `gradlew.bat`。
- Maven 加 Gradle/Android 是有歧义的，保持 `needs-config` 并产生 scanner warning；保留一个构建系统或设置显式命令。
- Android 抑制重复的 Java Gradle 命令。SwiftPM 优先于 Xcode 证据；只有 Xcode 的项目始终是 `needs-config`。
- starter 选择一个主技术栈，每个维度一个命令。需要多个技术栈命令的混合仓库必须覆盖 `.agents/gates.yaml`；v1 没有多命令维度。

## Xcode 与 Fastlane

Xcode test 和 build 命令必须显式配置。不要依赖猜测的 scheme、configuration 或模拟器。

```yaml
      test:
        xcodebuild:
          workspace: App.xcworkspace
          scheme: App
          destination: platform=iOS Simulator,name=iPhone 16
        mode: required
```

如果项目使用 Fastlane，改为写普通命令：

```yaml
      test:
        command: bundle exec fastlane test
        mode: required
```

- 把 scheme 作为 shared scheme 提交。
- 没有 `project`/`workspace` 二选一加 `scheme` 和 `destination`，或 Fastlane 命令时，`.agents/gates.yaml` 保留 `command: null` 和 `needs` 说明。`dab detect` 报告 `verification.command-needs-config`，runner 报告 `CONFIG`；永不报告假通过。
- DAB 不运行 `xcodebuild -list` 或 `xcrun simctl list`；请自行选择 destination。

## CI

DAB 不生成 CI 文件。手动把同一个 runner 加入 CI provider，保证本地和 CI 行为一致：

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
- run: node scripts/dab-check.mjs --strict
```

GitLab CI 示例：

```yaml
gate:
  script:
    - node scripts/dab-check.mjs --strict
```

`dab detect --strict` 会在没有已识别的 CI 文件时报告非 strict 的 `verification.ci-missing` warning；识别依据是引用 `scripts/dab-check.mjs`。CI 接线与 provider 无关；DAB 不要求 GitHub Actions。

## 相关

- [CLI](cli.zh.md)
- [Claude Code 集成](claude-code.zh.md)
- [架构](../architecture.zh.md)
- [G1 Gate 设计](../superpowers/specs/2026-11-25-g1-gate-design.md)
- [G9 同变更门禁设计](../superpowers/specs/2026-11-27-g9-change-gate-design.md)
