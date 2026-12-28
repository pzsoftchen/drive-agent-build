English | [中文](architecture.zh.md)

# Architecture

DAB is conceptually a driving system for Builder-directed agent work. This repository implements its control plane: it compiles authored source facts into harness configuration and keeps the two sides comparable. Claude Code is the only implemented target in this phase.

## Current implementation boundary

- The current `main` branch implements the DAD configuration-governance foundation.
- v0.2 targets evidence for one development task at a time.
- A DAB goal loop, task graph, `GoalRun`, `TaskRun` and cross-task learning model are not part of the current architecture.

## Source of truth

| Fact | Authored home | Projection |
|---|---|---|
| Project instructions | `AGENTS.md` | `.claude/CLAUDE.md` symlink or generated shim |
| Roles | `.agents/agents/` | `.claude/agents/` symlinks |
| Skills | `.agents/skills/` | `.claude/skills/` symlinks |
| Authoring skill templates | `skills/` in the DAB package | Copies under `.agents/skills/dab-*` |
| Rules | `.agents/rules/` | `.claude/rules/` symlinks |
| Shared safety policy | `.agents/policies/project.yaml` | `.claude/settings.json` |
| Claude Code policy | `.agents/adapters/claude-code.yaml` | `.claude/settings.json` |
| Hooks (optional, advanced) | `.agents/hooks/` | `.claude/settings.json` |
| Shared memory (optional, advanced) | `.agents/memory/` | Read on demand |
| Personal memory | Claude Code auto memory | Machine-local |
| Decisions | `.agents/notes/` | Read on demand |
| Project gates | `.agents/gates.yaml` | `scripts/dab-gates.json` snapshot read by `scripts/dab-check.mjs` |
| Metadata | `dab.yaml` | Per-target generated records |

The same shape applies at global scope with `~/.agents/` as the authored home and `$HOME` as the target root. Project and global scopes are independent: DAB never merges them and offers no `dab global` command.

## Scopes and roots

| Scope | Source root | Manifest | Target roots |
|---|---|---|---|
| Project | `<repo>/.agents/` and `<repo>/AGENTS.md` | `<repo>/dab.yaml` | under `<repo>` |
| Global | `~/.agents/` and `~/.agents/AGENTS.md` | `~/.agents/dab.yaml` | under `$HOME` |

- Location determines scope. The manifest's `scope` field validates the resolved scope and never overrides it.
- `dab init [path]` treats `path`, or the current directory, as the exact source root and creates it when missing. `dab init ~/.agents` bootstraps the global scope.
- Other commands walk upward from the current directory to the nearest directory containing `dab.yaml` or `.agents/`. Inside `$HOME/.agents`, they use global scope instead.
- A `scope: global` manifest must resolve to `$HOME/.agents`; a `scope: project` manifest must not.
- `dab init` refuses to create a source root inside an existing one, so a nested `.agents` tree is an error.
- Project commands write only under the repository root; global commands write only under `$HOME`. A target path outside the scope root is an error.

## Adoption phases

`dab detect` and `dab normalize` resolve a phase before a manifest is required:

| Phase | Markers |
|---|---|
| `initialized` | `dab.yaml` parses and `.agents/` exists. |
| `partial` | Only one marker exists, or `dab.yaml` exists but cannot be parsed. |
| `uninitialized` | Neither marker exists. |

- A project root is the nearest ancestor with `dab.yaml` or `.agents/`; an uninitialized project uses the nearest `.git` ancestor, falling back to the current directory.
- Global scope is selected only when the current directory is inside `~/.agents`. The root is `$HOME` and the source root is `~/.agents`; a completely missing `~/.agents` needs `dab init ~/.agents` first.
- An invalid authored `dab.yaml` is reported as `[ERROR]` and is never overwritten. `normalize` stops with a configuration error (`config.yaml` for YAML syntax errors, `config.invalid` for schema or version errors) and zero writes.
- Adoption writes only missing minimal source files; existing authored files are never replaced.
- `dab detect` is read-only in every phase. Uninitialized and partial scopes exit `2` with a checklist; initialized scopes keep the normal `0`/`3`/`4` exit codes and `--strict` semantics.

## Detect checklist

- `dab detect` groups entries as Instructions, Documentation, Agents, Skills, Verification, Rules, Policy, Hooks, Memory, Notes, Generated target and Safety.
- The Hooks and Memory groups never report a missing optional file; a project that never opted in is not reported as missing.
- Statuses are `[OK]`, `[MISSING]`, `[WARN]`, `[ERROR]` and `[IMPORTABLE]`. `[IMPORTABLE]` means a physical `.claude/agents` or `.claude/skills` entry can be imported into `.agents`.
- Detect runs the read-only import plan in every phase, including `initialized`; an importable entry is not also reported as unmanaged or physical-copy projection drift.
- `score` counts `[OK]` entries over all entries. It is informational and never decides the exit code.
- `nextActions` are the distinct `next` hints of non-OK entries; a blocked preflight, such as an invalid manifest or a `$HOME` collision, does not suggest `dab normalize`.
- The JSON payload adds `scope`, `root`, `phase`, `profile`, `checklist`, `score` and `nextActions` while retaining `targets`, `diagnostics` and `summary`; `schemaVersion` stays `1`.
- Uninitialized and partial scopes return this full result object with `ok: false` and `exitCode: 2` instead of the `{ ok: false, error }` envelope used for usage, validation and backend errors.

## Practice layer

- `profile` selects the practices that `init` and `normalize` scaffold. `generic` is the default; `feature` is a compatibility alias with the same behavior, and an authored manifest wins over the CLI flag.
- A practice pack declares candidate paths in `targets()`, rendered content in `files()` and, when needed, owned directories or `skipChildrenWhenExists`. The production registry composes `core`, `documentation`, `notes`, `authoring` and `verification`; the documentation, notes and authoring packs run in project scope only.
- `planAuthoredScaffold` is the single authored-file planner behind `init` and `normalize`. `init` uses `full`, `normalize` uses `adoption` for uninitialized or partial scopes and `converge` for initialized scopes. It stats candidates, builds anchors from existing plus planned paths and renders only missing files, so the planner never overwrites an existing authored file. An existing root `AGENTS.md` (or global `.agents/AGENTS.md`) is an anchor without being planned or written, so converge links it from generated docs only when present. Existing targets are validated before they are preserved: a documentation file must be a regular readable file or an in-root symlink to one, and a skill directory must be a real directory or an in-root symlink to a directory with read and search permission. Escaping links, special files and unreadable files or directories are governed errors before any write.
- The documentation pack owns `docs/AGENTS.md` and `docs/architecture.md`. It writes one language and never creates `.zh.md` or `.i18n.yaml` pairs; `docs/AGENTS.md` is an AGENTS file and stays pairing-exempt.
- The notes pack owns the lifecycle guides (`README.md`, `AGENTS.md`, `proposed/AGENTS.md`, `implemented/AGENTS.md`, `rejected/AGENTS.md`, `archived/AGENTS.md`), the initial implemented class `.gitkeep` seeds and the empty `archived/manifest.json`. Generated guides follow the project docs language and carry a managed `dab-note-guide` marker; 0.2.2 legacy guides upgrade only by exact template match, while modified guides preserve with `practice.notes-guide-stale`. Project notes use `{lifecycle}/{class}/YYYY-MM-DD-topic.md`; archived notes use frozen `archived/{class}` paths and a SHA-256 manifest. Archive paths and manifest entries must be regular files inside the repository; path conflicts fail loud with `note.archive-path`.
- `docs.language` is `auto`, `en` or `zh`. `auto` samples existing `docs/AGENTS.md`, `docs/architecture.md`, root `AGENTS.md`, `README.md`, the `package.json` description and the locale, then defaults to `en`. The resolution carries `{ value, source }` and is reported by `init`, `normalize` and `detect`.
- `.agents/rules/docs-bilingual.md` is a project policy signal, not an error: missing documentation targets are policy-skipped and the rule is preserved. Existing docs are preserved as skipped, so a dangling docs path cannot block skills or target writes.
- Hooks and shared memory are advanced, opt-in capabilities. `init` and normalize adoption do not create `.agents/hooks/` or `.agents/memory/`; existing hooks are validated by `init`, `normalize` and `detect` and compiled where applicable, while existing memory files are preserved by `init` and `normalize` and validated by `init` and `detect`.
- The authoring pack owns `.agents/skills/dab-doc-writing`, `.agents/skills/dab-architecture-writing`, `.agents/skills/dab-decision-notes`, `.agents/skills/dab-agents-writing`, `.agents/skills/dab-self-governance` and `.agents/skills/dab-archive-agent-notes`. Existing skill directories are preserved by scaffolding. When only an importable physical `.claude/skills/dab-*` directory exists, `init` drops its template and reports the import pending, which `normalize` performs. A non-directory entry is reported as a warning pending with `practice.skill-import-conflict` and no import hint. Canonical template bodies live in `skills/<name>/SKILL.md` in the installed package; the marker and managed update flow are described under Managed authoring skills.
- A regular file at `.agents/rules` or `.agents/skills` is a governed path error: `normalize` and `detect` report `practice.docs-path` or `practice.skill-path`, `init` reports `path.conflict`, and no practice write runs. Only the exact practice parent may collapse its fact set to empty; a nested unreadable skill directory is reported per skill as `skill.unreadable` while sibling skills stay discoverable and projectable. A regular file, dangling link, denied access or symlink loop at `.agents/agents`, `.agents/hooks`, `.agents/memory`, `.agents/notes`, `.agents/policies` or `.agents/adapters` is a governed `path.conflict` in `init`, `normalize` and `detect`; project and global runs block before writes or discovery. A source parent without read and search permission is the same governed conflict; the best-effort secret scan may skip an unreadable subtree, so the parent probe, not the scan, owns access errors.
- `normalize` plans practice writes before target planning so new files are projected in the same run. A practice error blocks every write, including `.claude`; a policy skip does not. Any planned directory that would remain empty receives a `.gitkeep` marker; directories with planned files or child directories do not.
- Root `AGENTS.md` TODO markers are reported in the Instructions group with next `use dab-agents-writing`; they remain non-strict because missing project commands are project state, not broken wiring.
- `detect` runs the same packs read-only. It adds `Documentation`, `Notes` and authoring `Skills` entries. Preflight (uninitialized and partial scopes) reports presence, policy skips, language and path state only; on initialized scopes, content checks cover links in the two documentation files, line-start `TODO:` or `TODO(owner):` markers, empty architecture sections, project Agent Note lifecycle/class paths, sections, links, reciprocal supersession metadata, archived manifest hashes and managed skill states. Flat or malformed notes and archive tampering are errors; missing guides are `practice.notes-missing` warnings repaired by `normalize`. `dab notes verify` and `dab notes archive` use the same shared active/archive verifier.
- `normalize --json` adds project-scope `practices` with `profile`, `mode`, `language`, `created`, `skipped`, `policySkipped`, `directories`, `skills` and `diagnostics`; `policySkipped` lists only missing docs skipped by the bilingual rule, while existing docs are reported as `skipped`; global scope omits it. `detect --json` carries the new entries in `checklist` under the existing `schemaVersion: 1`.

## Managed authoring skills

- Canonical templates live at `skills/<name>/SKILL.md` in the DAB repository and installed package; `package.json` publishes `skills`. `init` and `normalize` load them from the package root, so no network, `npx skills` or external installer participates.
- An installed copy at `.agents/skills/<name>/SKILL.md` carries `<!-- dab-skill: <name>@<version> sha256=<hex> -->` after its frontmatter. `version` is the DAB package version that rendered the copy, and `sha256` is the hash of the UTF-8 body after the marker line is removed.
- `normalize` plans every `dab-*` skill before target planning. A missing file is created; a matching hash with an equal version is skipped; a matching hash with a strictly older version is rewritten atomically with the current template and marker; a legacy marker without a hash is migrated when the marker-stripped body is byte-identical to the current template. A modified body, a newer or unparseable version, a differing legacy body, a missing marker and a marker naming another skill are preserved with diagnostics. A path that is not a regular file, escapes the root or cannot be read is a blocking `practice.skill-path` error. A symlink at the skill file itself is such an error even when it resolves inside the root; the containing skill directory may be an in-root symlink.
- Before each managed write, `normalize` re-reads the target and verifies the planned marker, version and body hash. A target that changed, disappeared or appeared after planning is preserved with a `practice.skill-concurrent-change` warning instead of being written; a missing skill uses an exclusive create, so a concurrently created file is never replaced.
- Managed updates require stable numeric versions. A prerelease DAB version such as `0.1.3-beta.1` cannot be compared, so installed skills are preserved and are not updated automatically; a skill created by a prerelease carries a marker that later stable releases also preserve.
- Updates are only for `dab-*` skills. User-defined skills are never touched. Managed updates create no `.dab/backups/` entry, and a modified file is never overwritten or backed up; the installed package and git history are the record. `init` installs missing skills only.
- CRLF matters: legacy migration and modified detection compare bytes, so a body that differs only by CRLF line endings is preserved.
- `detect` maps managed state to the Skills group:

| State | Diagnostic | `--strict` |
|---|---|---|
| current | none | passes |
| stale | `practice.skill-stale` | fails |
| newer or uncomparable | `practice.skill-newer` | passes |
| modified | `practice.skill-modified` | passes |
| legacy, migratable | `practice.skill-legacy` info | passes |
| legacy, differing body | `practice.skill-legacy` warning | passes |
| unversioned or marker mismatch | `practice.skill-unversioned` or `practice.skill-marker-mismatch` | passes |
| path or read error | `practice.skill-path` | fails |

- `normalize --json` adds `practices.skills.updated`, `migrated`, `modified`, `newer`, `legacy`, `unversioned`, `markerMismatch` and `concurrent` as additive fields under `schemaVersion: 1`; human output uses `update skill`, `migrate skill` and `skip skill ... (...)` actions.

## Project gates

- `.agents/gates.yaml` is the authored, project-only gate definition. `source` is always `required`; `code` accepts `test`, `typecheck`, `lint` and `build`; `docs` requires a `mode`, and only `docs.command` is optional. Modes are `required`, `check`, `advisory` and `off`.
- Normalize compiles the authored config into `scripts/dab-gates.json`; the hash covers the canonical `gates` object. Scanner output only seeds a missing starter and never backfills an existing config. `scripts/dab-check.mjs` is a stable runner generated with a `dab-gate-runner` marker. The runner reads only the snapshot and embeds no project commands.
- The runner first checks that Node.js provides `path.matchesGlob` (Node.js `>= 20.17` or `>= 22.5`); an unsupported runtime reports `config.node CONFIG` and exits `2` before any gate runs. Otherwise it executes the fixed `source` gate first (`dab detect --strict`), then every configured code and docs command without short-circuiting. A missing DAB binary is `ERROR`; an unresolved command, invalid snapshot or missing snapshot is `CONFIG`; both exit `2`. Required failures exit `1`; `--strict` also promotes check and advisory warnings.
- Init and normalize create missing config, runner and snapshot. Normalize updates an unmodified older runner and a stale snapshot; modified, unversioned and newer generated files are preserved with warnings. An invalid authored config blocks every write.
- The scanner detects Node, Python, Go, Rust, Java Maven, Java Gradle, Android, iOS SwiftPM and iOS Xcode without running build tools. Wrappers are preferred, Android suppresses duplicate Java Gradle commands, SwiftPM wins over Xcode evidence, and Xcode-only projects stay `needs-config` until an explicit `project` or `workspace`, a shared `scheme` and `destination`, or a Fastlane command is configured.
- The optional `change` dimension compares committed, staged, unstaged and untracked paths against a base ref. It applies ignore rules first, then classifies paths as tests, notes, docs or code, and reports one aggregated result. Change path matching treats nested dotfiles such as `.gitkeep` as ordinary path segments, so `.agents/**` and `.agents/notes/**` classify DAB markers instead of reporting them unclassified. A config without `change` is off; the generated starter is advisory when the repository has a resolvable base and off when it does not, and `required` is an explicit opt-in. Git paths are read with NUL separators; unclassified paths fail `required` and warn under `check`/`advisory`. Governance files are not default-ignored; projects classify them with `paths` or `ignore`.
- `dab detect` inspects the same files in a project-only `Verification` group. Missing or stale artifacts fail `--strict`; malformed config, path conflicts and dropped scanner-required `test`/`typecheck` commands are errors; modified, unversioned and newer artifacts, `commands-empty` and `ci-missing` stay non-strict. The `change` row reports only the resolved configuration; detect never runs `git diff`.
- CI is not generated. Projects call `node scripts/dab-check.mjs --strict` from their own provider; missing CI wiring is a non-strict detect warning. DAB's own CI runs the generated runner with its locally built binary; that is dogfood, not a generated project CI file.

## Task evidence

- `dab run --record` records one project task in a detached task worktree and a clean verification worktree. It reads project-authored suites from `evals/suites/`, validates harness JSONL events and writes run artifacts under the gitignored `.dab/runs/`.
- Verification runs against base protected tests, helpers, fixtures, snapshots and verification configuration; only allowed non-protected task changes are applied. Protected changes make verification `untrusted` and incomplete.
- `dab eval` selects the latest run per task without fallback, compares committed baselines and derives a canonical `EvidenceReport`. It never executes tasks or modifies baseline files except through `--write-baseline` for complete suites.
- The recorder/eval do not run a model or an agent loop. Reference tasks validate the contract; the L3 evidence gate still requires real harness runs and human review.

## Core loop

1. `dab init` scans a repository and writes the full authored skeleton for one scope.
2. `dab normalize` adopts missing minimal source, imports physical Claude agents and skills, fills missing practice files, manages project gate artifacts and updates unmodified older managed authoring skills, then prechecks every enabled target and writes target output only when all prechecks pass.
3. `dab detect` checks drift, ownership, phase and scope without writing.
4. `dab policy explain --target <provider>` shows the effective result for one target.

## Targets and adapters

A complete v2 project manifest (`dab normalize` writes the `generated` records):

```yaml
version: 2
scope: project
project:
  id: example
  name: Example
profile: generic
docs:
  language: auto
targets:
  - provider: claude-code
    enabled: true
    options:
      minVersion: 2.1.277
      instructions: symlink
paths:
  agents: .agents
  claude: .claude
generated:
  targets:
    - provider: claude-code
      settings:
        path: .claude/settings.json
        sha256: 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
      instructions:
        path: .claude/CLAUDE.md
        mode: symlink
        sha256: 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
      projections: []
```

- A target adapter maps common facts into one harness and parses that target's provider options. Adapters never own agent, skill or rule definitions.
- The current adapter foundation is transitional: shared command code still contains Claude-specific prechecks and path assumptions that future targets must isolate.
- Common facts live in `.agents/`; provider-specific policy lives in `.agents/adapters/<provider>.yaml`; provider options live in the target's `targets` entry.
- Common fact discovery reads only `.agents/` common facts and `.agents/policies/project.yaml`; each adapter loads its own `.agents/adapters/<provider>.yaml`.
- A common fact may declare `providers`; an adapter projects only facts whose `providers` list includes its provider.
- A fact that uses provider-specific frontmatter without declaring `providers: [claude-code]` gets an `agent.provider-field` or `skill.provider-field` warning; `--strict` fails.
- Each target records its own settings, instructions and projections under `generated.targets`, keyed by provider.
- Only `claude-code` has an adapter in this phase. An enabled `codex` or `dsh` target fails with `target.unsupported` instead of being skipped or partially written.
- Codex, DSH and global settings adoption/merge are later plan series, not part of this phase.

## Ownership and failure semantics

- The manifest's `generated` record is the ownership authority for a target path.
- A recorded instruction artifact or projection symlink that drifts is repaired in place (`repair`/`repair-link`) without `--fix` or a backup. A recorded settings file that differs from the expected content is backed up and rewritten, even when it is a symlink or directory.
- An unrecorded path that does not already match the expected artifact is unmanaged. `normalize` and `detect` report it, and `normalize` writes nothing without `--fix`.
- A physical `.claude/agents/*.md` file or `.claude/skills/<dir>` directory is an import candidate, not an unmanaged conflict. Other physical projection targets, settings files and unparseable entries remain conflicts; `dab normalize --fix` moves them into a timestamped `.dab/backups/` directory before replacing or removing them.
- An unrecorded entry symlink with an authored `.agents` source is repaired by `--fix`, which backs the link up first. A link with no authored source is a conflict that requires manual removal; DAB never imports or deletes an unmanaged link.
- `normalize` adopts and records an unrecorded symlink that already points at the expected source, or an instruction artifact that already matches the configured mode, without a rewrite.
- A configured target with no safe mapping fails with `target.unsupported`. One failing target blocks writes for every target, and `--dry-run` runs the same precheck and exit codes without writing.
- A root `CLAUDE.md` is user-owned and is always a fatal conflict.

## Normalize adoption and import

- Adoption runs before source-root resolution. An uninitialized or partial scope gets the missing minimal source: `AGENTS.md`, `dab.yaml`, the project policy and the Claude Code policy, plus the project documentation, Agent Notes guides/class directories, authoring skills and `.gitkeep` markers for otherwise empty directories. Hooks and shared memory are not adopted; existing hooks and memory files remain in place and keep their existing validation. Adoption reuses the `init` renderers but creates no profile agents or core skills; the namespaced `dab-*` authoring skills are the exception.
- Import is a controlled migration, not an unmanaged conflict: physical `.claude/agents/*.md` and `.claude/skills/<dir>/SKILL.md` entries are copied into `.agents`, backed up under `.dab/backups/<timestamp>/`, and replaced with per-entry symlinks. `--fix` is not required.
- A physical `.claude/agents` or `.claude/skills` entry is not imported when the authored fact's `providers` excludes `claude-code`; adoption reports `adoption.provider-scoped` and leaves the physical entry for manual removal.
- During import, `.agents` is the source of truth: an existing source file or skill directory is never overwritten; differing `.claude` content produces a warning. A first import copies the whole skill directory, including extra files; when `.agents/skills/<name>` already exists, extra skill files stay in the backup.
- Import preserves the `.claude` basename or directory name. The frontmatter `name` is the fact id; a mismatch warns but does not rename.
- All-or-nothing gating covers adoption and import: any invalid candidate or unsafe path blocks every source and `.claude` write. After a later target preflight failure, `.claude` stays untouched; an idempotent source copy may already exist.
- Imports run for initialized and uninitialized/partial scopes, in project and global scope. In global scope `.claude` entries link into `~/.agents`; `~/.claude/settings.json` and `$HOME/.gitignore` are never read or written.
- `dab init` never imports or backs up existing `.claude` entries; adoption and import remain normalize's job.
- `dab normalize --dry-run` previews source writes, import, backup and symlink actions with planned backup paths; human output lists adoption source actions, import actions and adoption backups on real runs too.
- Only agents and skills are imported in this phase. Rules, settings, hooks and instructions remain unmanaged or conflicting `.claude` content and need separate adoption.
- Imports are idempotent. A run that imports new entries records their projections on the next run; rerunning `dab normalize` makes the generated record and `dab detect` converge.

## Claude Code instructions

- `.claude/CLAUDE.md` is a symlink to the scope's instructions by default: `../AGENTS.md` in project scope and `../.agents/AGENTS.md` in global scope.
- `instructions: generated` writes an import shim instead: `@../AGENTS.md` in project scope and `@../.agents/AGENTS.md` in global scope. Use it when a Claude Code build cannot follow the symlink.
- `instructions: disabled` writes no instruction artifact and removes a managed one.
- A managed artifact is repaired in place. An unmanaged artifact needs `--fix`, which backs it up first.
- Instructions are recorded as `generated` status, never `native`, because DAB materializes the artifact Claude Code reads.

## Global settings

- Global scope may align instructions, agents, skills and rules under `$HOME`.
- `~/.claude/settings.json` is user-owned in this phase: DAB reports a warning and does not read, write or merge it.
- `$HOME/.gitignore` is user-owned and read-only as well.
- Explicit global settings adoption and merge is a later plan.

## Components

- `src/cli.ts` dispatches commands and owns exit codes.
- `src/commands/` implements `init`, `detect`, `normalize` and `policy explain`.
- `src/model/` parses authored files, resolves scopes and discovers agents, skills, rules, hooks and memory.
- `src/adapter/types.ts` defines the target adapter contract.
- `src/adapter/registry.ts` maps provider names to adapters; only `claude-code` is registered.
- `src/adapter/claude-code/` compiles policy, renders settings and manages instruction and projection artifacts.
- `src/adapter/claude-code/adoption.ts` plans and applies agent and skill imports, backups and per-entry symlinks.
- `src/detect/` contains drift and safety checks, checklist rendering, the uninitialized preflight and practice checks.
- `src/init/` scans repositories, renders templates, resolves adoption phases and plans minimal source.
- `src/init/practice.ts` owns the authored scaffold planner and pack registry; `practice-docs.ts` and `practice-authoring.ts` render the documentation and authoring packs, and `docs-language.ts` resolves `docs.language`.
- `src/core/skill-marker.ts` parses, inserts and removes the managed skill marker and hashes the marker-stripped body.
- `src/init/skill-templates.ts` loads canonical templates from the packaged `skills/` directory; `src/init/managed-skills.ts` classifies installed authoring skills and applies managed creates, updates and migrations.
- `src/model/gates.ts` validates the authored gate schema including optional `change`; `src/core/gate-config.ts` loads `.agents/gates.yaml`; `src/core/change-gate.ts` resolves change defaults, classifies paths and collects diffs; `src/core/gate-artifacts.ts` canonicalizes and hashes the snapshot.
- `src/model/providers.ts` decides whether a fact applies to a target from its `providers` list.
- `src/init/gate-templates.ts` renders the scanner starter; `src/init/gate-artifacts.ts` plans and applies generated files; `src/init/gate-runner-template.ts` renders the stable runner; `src/detect/verification.ts` inspects the Verification group.
- `skills/` holds the canonical authoring-skill templates published with the package.
- `src/docs/` runs the bilingual documentation gates.

## Generated outputs

- `.claude/settings.json` is a deterministic project artifact; global settings are read-only in this phase.
- `.claude/CLAUDE.md` is a symlink to the scope's instructions by default, with the generated import shim as an explicit fallback.
- `.claude/agents/`, `.claude/skills/` and `.claude/rules/` contain per-entry symlinks.
- `docs/AGENTS.md` and `docs/architecture.md` are authored project documentation; DAB creates a missing skeleton once and never overwrites it.
- `.agents/skills/dab-*` are managed authoring copies with a version/hash marker, projected as `.claude/skills/` symlinks.
- `scripts/dab-check.mjs` and `scripts/dab-gates.json` are project-scope generated gate artifacts with a runner marker and a canonical snapshot hash; `.agents/gates.yaml` remains authored.
- `dab.yaml` stores `scope`, `targets` and per-target generated records with source hashes, target hashes and projection lists.
- `.dab/backups/` stores originals before `--fix` adopts an unmanaged path and before an import replaces a `.claude` entry.

## Frontmatter compatibility

- Agent, skill and rule files are projected into Claude Code and can gain new top-level fields before DAB knows them.
- DAB validates every field it interprets, keeps unknown top-level fields, and reports them as warnings with the source file.
- A known provider-specific field in a fact that does not declare `providers: [claude-code]` produces a provider-field warning; declare `providers: [claude-code]` or remove the field from the common fact.
- A warning suggests the closest known field when an unknown top-level field looks like a typo. Typos in scope or permission keys can change effective behavior, so treat these warnings as errors in CI.
- `dab detect --strict` turns project and configuration warnings into exit code 3 so CI can enforce this policy; environment warnings such as a missing Claude Code binary are excluded.
- Unknown fields in DAB-owned structures such as hooks, policies, manifests and memory entries remain errors.
- This keeps a Claude Code upgrade from breaking every agent while preserving fail-loud behavior for configuration DAB owns.

## JSON output contract

- Every command that supports `--json` includes `schemaVersion: 1` at the top level.
- The version covers the top-level envelope and any nested provider payloads. Commands use different payload shapes (`targets`, `target`, `normalize`); nested payloads do not carry their own version.
- `detect --json` adds `scope`, `root`, `phase`, `profile`, `checklist`, `score` and `nextActions`; `checklist` includes the `Documentation` group and authoring skill entries. `normalize --json` adds `scope`, `adoption` with source actions, imported entries and backups, and project-scope `practices`.
- `normalize --json` includes an absolute `root`; `init --json` includes `root` (source root) and `scopeRoot` (base for created, skipped and nested normalize paths). All other JSON paths are relative to that base.
- `--json` cannot be combined with `--help` or `--version`.
- Releases may add fields; removing a field or changing its meaning requires a new schema version.
- The CLI JSON is the public contract. Imported TypeScript result types are implementation details.

## Policy compilation

Shared policy is limited to path read and write restrictions, command execution restrictions and a small capability set. Claude Code-specific rules live in the adapter. Deny wins, and an exact allow/deny conflict fails compilation rather than widening access.

```yaml
version: 1
defaultMode: default
write:
  deny:
    - .claude/settings.json
execute:
  ask:
    - git push
```

## Documentation gates

Every published product document uses `foo.md`, `foo.zh.md` and `foo.i18n.yaml`. The gate checks language switches, section structure, fenced code, inline code, link locale and hashes. Instruction files such as `AGENTS.md` stay English-only. Internal working plans under `docs/superpowers/` stay Chinese-only and are checked for links and formatting, not pairing.

## Boundaries

- DAB does not run its own agent loop.
- DAB does not import Claude Code internals.
- DAB never edits `.claude/settings.local.json`.
- Adapters map facts and parse provider options; they never own agent, skill or rule definitions.
- Unsupported provider semantics fail loudly instead of silently widening permissions; one failing target blocks all writes.
- DAB does not merge project and global scopes and does not adopt global settings in this phase.
- DAB imports only `.claude/agents` and `.claude/skills` in this phase; rules, settings, hooks and instructions are not adopted.
- DAB never overwrites authored docs or modified managed skills; `normalize` updates an unmodified older `dab-*` skill, while modified, newer and legacy forks are preserved.
- DAB does not run an agent or LLM to fill documentation content; `normalize` scaffolds skeletons and `detect` checks structure.
- DAB does not generate CI files, does not add a gate command to the `dab` CLI, and never treats an unresolved or missing project command as a pass. Gates are project-only; global scope has no config, runner or snapshot.
- Global imports write under `$HOME` but never manage `~/.claude/settings.json` or `$HOME/.gitignore`.
- Path deny rules are tool-level guardrails, not a sandbox; `Bash`, `Grep`, `Glob`, `NotebookEdit` and wrapper commands can bypass them.
- Hooks are trusted executable code; DAB checks metadata and static safety, not runtime behavior.
- v0.1 has no eval loop; `docs/roadmap.md` carries evidence work.
- v0.1 accepts only the default `.agents` and `.claude` paths.
- All commands reject Windows in v0.1; junction support is deferred.
