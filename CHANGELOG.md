English | [中文](CHANGELOG.zh.md)

# Changelog

## 0.2.4 — 2026-12-16

- Add DAB version checks and update guidance to `dab-self-governance`: update DAB when the available version is behind the project's `dab.yaml.generated.dabVersion` or the pinned skill version, and normalize when generated artifacts are behind.
- Align self-governance guidance with Agent Notes lifecycle, frozen archive, supersession validation and `dab-archive-agent-notes`, and document optional superpowers workflow coexistence.
- Fix change-gate classification precedence so `.agents/notes/README.md`, `.agents/notes/AGENTS.md` and lifecycle guides classify as notes instead of generic docs globs, and regenerate the runner.

## 0.2.3 — 2026-12-16

- Add the full project Agent Note lifecycle: `proposed`, `implemented`, `rejected` and frozen `archived/{class}` paths, with English/Chinese section aliases and reciprocal `Supersedes`/`Superseded by` metadata validation.
- Add shared Agent Note and archive validators used by DAB `doc-sync`, project `dab detect` and `dab notes`; active note links and archived manifest integrity are checked by default.
- Add `dab notes verify` and `dab notes archive <path>` with `Archived: YYYY-MM-DD`, companion file moves, inbound link repair/refusal, append-only SHA-256 archive manifest and rollback.
- Add lifecycle/supersession/archive guide files, managed guide markers, `.gitkeep` class seeds and exact 0.2.2 guide template migration; preserve modified guides with `practice.notes-guide-stale`.
- Add the managed `dab-archive-agent-notes` skill and update `dab-decision-notes`.
- Fix change gate path matching so `.gitkeep` and nested dotfiles are classified by `.agents/**` / `.agents/notes/**` instead of unclassified.

## 0.2.2 — 2026-12-16

- Added a project Agent Notes practice pack. `dab init` and `dab normalize` now create `.agents/notes/README.md`, `AGENTS.md`, `implemented/AGENTS.md`, `archived/AGENTS.md` and the initial `implemented/{architecture,bug-fix,process}` directories; generated guides follow the project docs language.
- Added `.gitkeep` markers for any DAB-planned directory that would otherwise be empty, so adoption and class directories survive a clean checkout.
- Extended `dab detect` to validate project Agent Notes. Notes must live at `{lifecycle}/{class}/YYYY-MM-DD-topic.md` with a matching `Status:` and required sections (English or Chinese headings); flat or malformed notes are errors, missing guides report `practice.notes-missing` and `dab normalize` repairs them.
- Updated the managed `dab-decision-notes` skill and generated documentation templates with lifecycle/class guidance and the frozen archive location.

## 0.2.1 — 2026-12-04

- Completed the DAB repository governance wrap-up: `main` requires a pull request and the `verify` check, force pushes and deletions are disabled, and branch protection is documented as hosted configuration rather than generated output.
- Added command-level coverage for `agentActions` approval on initialized gate-config normalization; the unit suite covers global, importable, initialization, `--fix` and dry-run boundaries.
- Documented the `run.json` format v2 migration rule: old records fail with `eval.run-version-unsupported` and must be re-recorded, not edited.
- Fixed generated gate starters to resolve an existing `change` base (`origin/main`, `origin/master`, `origin/HEAD`, local `main`/`master`, or `HEAD`). Local git repositories without a remote now use a real local base; non-git or empty repositories write `change.mode: off` instead of a base that fails with `CONFIG`. Existing authored gate configs are never rewritten.
- Added the DAB version contract. `dab init` and `dab normalize` record `dab.yaml.generated.dabVersion`; `dab detect` reports missing/older/newer versions and fails `--strict`; `dab normalize` refuses to downgrade generated artifacts. The generated gate runner uses `DAB_BIN`, project-local `node_modules/.bin/dab`, or a version-pinned `npx --no-install @saydone/dab@<generated.dabVersion>` and reports a missing or mismatched version as `CONFIG`.
- Added `change.governance-ignored`: governance paths hidden by `change.ignore` produce an error under `required` and a warning under `check`/`advisory`; `--strict` fails. The self-governance skill tells agents to classify governance paths in `change.paths` instead of ignoring them.
- Added G1 governance integrity: the generated starter classifies governance paths in `change.paths.code`; governance config classified only in `change.paths.notes` reports `change.governance-unchecked`; default ignore no longer hides `dab.yaml`, gate scripts or managed gate skills.
- Added G2 CI evidence: GitHub workflows are parsed for DAB steps and triggers. Missing DAB wiring reports `verification.ci-missing` with a next action; manual-only workflows report strict-fatal `verification.ci-manual-only`; malformed DAB workflow YAML reports `verification.ci-unparseable`; push/pull_request/merge_group workflows pass.
- Added G3 adoption actionability: `adoption.source-untracked` is aggregated per source root with structured paths and a review/commit next action; `--strict` remains failing. Unreadable source and git errors are separate diagnostics; tracked means committed `HEAD`, not staged-only.
- Added G4 first-adoption correctness: uninitialized/partial `dab normalize --dry-run` preflights unmanaged `.claude/settings.json` consistently with apply; minimal adoption uses an AGENTS template without full-profile rules/skills; AGENTS links to generated `.claude/` paths report `instructions.generated-reference` non-strict.
- Added multi-command gate entries. `code.commands.<dimension>.command` accepts a non-empty string array; the runner executes every command with stable names such as `test[0]`, and optional `timeoutMs` is a total dimension budget with `TIMEOUT`/`SKIP` results. Single-command, `null` and `xcodebuild` configs remain compatible.
- Added project-scope `adoption.source-untracked`: authored DAB source that is untracked or gitignored is reported by `detect` and fails `--strict`, because a clean CI checkout would not see it. Non-git projects report `adoption.git-unavailable` info.
- Added gate result semantics: `GATE RESULT PASS (warnings)` when non-strict check/advisory warnings exist, a top-level JSON `status` (`pass`, `pass-with-warnings`, `fail`, `skip`), per-gate `mode`, `enforced` and `warnings`, and `TIMEOUT` for budget-exhausted commands. Exit codes remain `0`/`1`/`2`.
- Fixed `dab normalize --dry-run` to report a planned `.gitignore` managed-block change through `gitignore.changed` instead of always returning `false`; the apply path already updated the file.
- Updated release/roadmap status for v0.2.0 and clarified that the L3 evidence gate remains pending real harness runs and human review.
- No new CLI command, schema or runtime capability.

## 0.2.0 — 2026-12-01

- Added `dab run --record` for one project task. It runs a project-provided harness in a detached task worktree and a clean verification worktree, validates JSONL harness events, and records attempts, tools, permissions, budgets, interventions, diff, scope, protected changes, setup and evidence.
- Added `dab eval --suite <id> --compare baseline` and `--write-baseline`. It selects the latest run per task without fallback, requires complete verification/scope/feature coverage for `complete`, and derives the canonical `EvidenceReport`.
- Hardened task evidence: harness evidence must be self-reported, DAB verification evidence is independent, setup checkpoints compare working tree and index, harness-reported scope violations are surfaced, and `run.json` uses format version 2. Older run records must be re-recorded.
- Added the managed `dab-self-governance` skill, agent bootstrap guide and structured `agentActions` in `dab detect --json`. An agent can run the detect, normalize and gate loop while the developer retains policy, baseline acceptance and external actions.
- Added authored `evals/suites/` task suites with feature maps, setup, allowed/protected scope, automated verification and reference tasks. Verification uses base-safe tests/helpers/fixtures and marks protected changes `untrusted`.
- DAB remains a control plane: it does not run a model, agent loop, goal loop or PR integration. Reference tasks validate the recorder/eval contract; the L3 evidence gate remains pending real harness runs and human review.

## 0.1.5 — 2026-11-30

- Hardened the optional `change` gate. Unclassified paths now fail `required` and warn under `check`/`advisory`; local diffs include untracked files; git paths use NUL separators; governance files are not default-ignored. Run `dab normalize` to update an unmodified older runner; modified, newer and unversioned runners keep their old behavior.
- DAB's own CI now runs `node scripts/dab-check.mjs --strict` with a locally built binary. Projects still own their CI wiring; DAB does not generate CI files.
- `dab detect` recommends the `superpowers@claude-plugins-official` plugin. Installed and enabled reports OK; missing or disabled reports a non-strict warning with an install or enable command. DAB never installs plugins or stores plugin state.
- Changing `change.mode` to `off` or removing the CI runner remains possible; `paths.code` is not branch protection or an external audit boundary.
- No schema change and no new `dab` command.

## 0.1.4 — 2026-11-30

- Added provider-scoped facts. Agents, skills and rules accept an optional `providers` list; a fact without it is common, and a fact with it applies only to the listed targets. The Claude adapter now projects only applicable facts and reports excluded ones as `not-applicable`.
- Provider-specific frontmatter without `providers: [claude-code]` is reported by `dab detect` and fails `--strict`. `dab policy explain` and adoption also respect provider scope; the reviewer agent declares `providers: [claude-code]` because it uses `permissionMode: plan`.
- Added the managed `dab-agents-writing` authoring skill for root `AGENTS.md` project facts and real commands. Root command TODOs are now visible in the Instructions group with next `use dab-agents-writing`, and the skill removes commands the repository cannot prove instead of inventing them.
- Added an optional `change` gate to project gates. It compares committed, staged and unstaged paths with a base ref, classifies `code`/`tests`/`docs`/`notes` paths, and reports when code changes lack configured tests or docs. A config without `change` is off; the generated starter is advisory; `required` is opt-in. Untracked files are excluded, and `DAB_CHANGE_BASE` overrides the base.
- `dab detect` reports the resolved `change` mode, checks and base without running `git diff`; old configs and snapshots without `change` remain valid.
- DAB now dogfoods an advisory `change` gate with tests and docs checks.
- Documented the gate promotion path from `behavioral` to `check` and `required`, added guidance for turning recurring review corrections into checks, and expanded the v0.2 L3 evidence requirements with feature maps, evidence artifacts, verification depth, generation/verification cost split, revert rate and follow-up fixes.

## 0.1.3 — 2026-11-27

- Added project gates: authored `.agents/gates.yaml`, generated `scripts/dab-check.mjs` and `scripts/dab-gates.json`, and a runner that executes the fixed `dab detect --strict` source gate plus configured code and docs commands. Gate modes are `required`, `check`, `advisory` and `off`; runner exit codes are `0`, `1` and `2`.
- `dab init` and `dab normalize` create missing gate artifacts, update an unmodified older runner and stale snapshot, and preserve modified, unversioned and newer generated files with warnings. Invalid gate config blocks every write.
- Added Java Maven, Java Gradle, Android, iOS SwiftPM and iOS Xcode stack detection with wrapper preference, Android-over-Gradle precedence and SwiftPM-over-Xcode precedence. Xcode resolves only from an explicit shared scheme and destination or a Fastlane command; it never guesses and reports `CONFIG` until configured.
- `dab detect` adds a project-only `Verification` group with strict mapping for config, runner, snapshot and command wiring; missing or stale artifacts fail `--strict`, while modified, unversioned and newer artifacts, empty command sets and missing CI wiring stay non-strict.
- DAB does not generate CI files or add a `dab` gate command. Projects call `node scripts/dab-check.mjs --strict` from their CI provider; DAB dogfoods the same runner.
- GitHub Release bodies are now bilingual: the release workflow composes the matching English `CHANGELOG.md` and Chinese `CHANGELOG.zh.md` sections with `node dist/release/cli.js`, writes them with `--notes-file`, and refreshes an existing release on rerun.

## 0.1.2 — 2026-11-24

- `dab init` now writes `profile: generic` and `docs.language: auto` by default. `--profile generic|feature` selects the manifest profile; `feature` is a compatibility alias with the same practice behavior. `docs.language` accepts `auto`, `en` or `zh`, is resolved from project content and locale when `auto`, and reports `{ value, source }` in human output and JSON.
- `dab init` and `dab normalize` adoption no longer scaffold advanced `.agents/hooks/` or `.agents/memory/` files; the generic profile focuses on drift detection/repair and the documentation, notes and skills discipline. Existing authored hooks and shared memory are untouched: hooks are still validated and compiled where applicable, memory is still preserved and validated, and `dab detect` omits their checklist groups when absent.
- `dab init` and `dab normalize` scaffold single-language `docs/AGENTS.md` and `docs/architecture.md` without `.zh.md` or `.i18n.yaml` pairs, plus the `dab-doc-writing`, `dab-architecture-writing` and `dab-decision-notes` authoring skills. Existing docs and skill directories are never overwritten; managed `dab-*` skills are updated only when their marker hash proves they are unmodified.
- Authoring skills now come from canonical `skills/<name>/SKILL.md` templates shipped in the npm package. Installed `.agents/skills/dab-*` copies carry a `<!-- dab-skill: <name>@<version> sha256=<hash> -->` marker whose hash covers the marker-stripped body; DAB reads the package templates directly and never calls `npx skills` or a network installer.
- `dab normalize` now manages installed `dab-*` skills before target planning: it creates missing skills, updates an unmodified copy whose marker version is older, and migrates a legacy marker without a hash when the body matches the current template. It preserves and warns about modified bodies, newer or uncomparable versions, differing legacy bodies, missing markers and markers naming another skill, and managed updates create no backups. `dab detect` reports the corresponding states: `practice.skill-stale` remains strict, while the preserved states do not fail `--strict`. `normalize --json` adds `practices.skills.updated`, `migrated`, `modified`, `newer`, `legacy`, `unversioned`, `markerMismatch` and `concurrent`.
- Managed skill writes re-read the target immediately before writing and verify the planned marker, version and body hash. A file changed, removed or created after planning is preserved with a `practice.skill-concurrent-change` warning, and a missing skill uses an exclusive create so a concurrent file is never replaced.
- An in-root symlink at `.agents/skills/dab-*/SKILL.md` is now a governed `practice.skill-path` error; only the containing skill directory may be an in-root symlink. Managed updates require stable numeric DAB versions, so a prerelease DAB version preserves installed skills instead of updating them.
- `dab init` now leaves an importable physical `.claude/skills/dab-*` directory pending, skips that authoring template and leaves the import to `dab normalize`; a non-directory entry is reported as a warning pending with `practice.skill-import-conflict` and no import hint. It never writes or replaces the physical entry.
- The generic skeleton no longer generates `.agents/rules/docs-bilingual.md`; an existing authored rule is preserved and policy-skips missing single-language docs with `practice.docs-bilingual-policy`. Existing docs are preserved as skipped and never blocked by a dangling docs path. Authoring skills and target writes continue.
- `dab normalize` fills missing practice files in uninitialized, partial and initialized project scopes before target planning. `--json` adds project-scope `practices` with `profile`, `mode`, `language`, `created`, `skipped`, `policySkipped`, `directories`, `skills` and `diagnostics`; a dry run and a run blocked before practice writes keep planned entries, a run blocked by a later target failure reports the files it wrote, and global scope omits the object.
- Practice path validation rejects escaping symlinks, special files and unreadable targets. Existing docs must be regular readable files or in-root symlinks to one; skill directories must be real directories or in-root symlinks to a directory with read and search permission. A regular file at `.agents/rules` or `.agents/skills` is a governed diagnostic in `init`, `normalize` and `detect` instead of an internal error. A regular file, dangling link, denied access or symlink loop at `.agents/agents`, `.agents/hooks`, `.agents/memory`, `.agents/notes`, `.agents/policies` or `.agents/adapters` is a governed `path.conflict`, and project and global runs block before writes or discovery. A source parent without read and search permission is governed the same way; the best-effort secret scan may skip unreadable subtrees, but access errors come from the parent probe.
- An unreadable nested skill directory is reported as `skill.unreadable` instead of silently emptying every skill fact. Sibling skills still validate and project, and `init`, `normalize` and `detect` never report the project healthy; `normalize` writes no Claude target output in that run.
- `dab normalize` converge links an existing root `AGENTS.md` from generated `docs/AGENTS.md` and omits the link when `AGENTS.md` is absent.
- `dab detect` adds a `Documentation` group and authoring skill entries in `Skills`, checking links, line-start TODO markers, empty architecture sections and skill version markers. Missing practice files, TODOs, empty sections and stale skills fail `--strict`; bilingual policy skips and preserved skill states stay informational.
- DAB now dogfoods the practice layer: its own `docs/AGENTS.md` guide and `dab-*` authoring skills live in the authored source tree and are checked by `dab detect`.
- `dab detect` prints a read-only checklist for uninitialized, partial and initialized project and global scopes, with `[OK]`, `[MISSING]`, `[WARN]`, `[ERROR]` and `[IMPORTABLE]` states, a score and next actions; JSON adds `scope`, `root`, `phase`, `profile`, `checklist`, `score` and `nextActions`. Initialized scopes also report importable physical entries instead of unmanaged or physical-copy drift.
- Uninitialized and partial `dab detect --json` results are now the full checklist object with `ok: false` and `exitCode: 2` instead of the error envelope; `schemaVersion` stays `1`.
- `dab normalize` adopts missing minimal source and imports physical `.claude/agents` and `.claude/skills` entries into `.agents`, backing up originals under `.dab/backups/` and replacing them with per-entry symlinks. Invalid imports block every write, and `--fix` still covers non-import conflicts only.
- `dab normalize --dry-run` lists import, backup and symlink actions and planned backup paths; human output also shows adoption source actions, import actions and backups on real runs.
- Managed projection symlink drift is repaired without `--fix`; an unmanaged entry symlink with an authored source is repaired by `--fix`, while a link with no authored source needs manual removal. `dab init` never imports existing `.claude` entries.
- Global scope gets the same checklist and adoption/import behavior; `~/.claude/settings.json` and `$HOME/.gitignore` remain read-only and `dab init ~/.agents` is still the explicit entry point for a missing global source.
- `dab init` remains the one-time full-profile initializer; existing projects use `dab detect` and `dab normalize`.

## 0.1.1 — 2026-11-23

- Published the CLI as `@saydone/dab` with a GitHub Actions release workflow, npm provenance and a GitHub Release for each tag.
- Added `schemaVersion: 1` to every `--json` result and rejected `--json` with `--help` or `--version`.
- Agent, skill and rule frontmatter now preserves unknown top-level fields and warns with a did-you-mean hint, including transposed letters; DAB-owned YAML remains strict.
- Added `dab detect --strict` to fail CI on project and configuration warnings.
- `dab normalize --json` includes an absolute `root`; `dab init --json` includes `root` and `scopeRoot`, with generated and backup paths relative to them.
- Unified the Windows platform guard across all commands and reduced normalize to one Claude Code version check.
- Made file and diagnostic ordering locale-independent so hashes and JSON stay stable across machines.
- `dab --version` now reads the version from `package.json`.
- Added independent project and global scopes with v2 manifests and per-target generated records.
- Added the target adapter foundation and symlink-first Claude Code instruction artifacts.
- Added the bilingual conceptual model for DAB, DAD and their nested delivery levels.
- Clarified the boundary between implemented governance and planned evidence work.
- Reordered the roadmap around DAD first, with DAB gated on observed goal-level delivery failures.

## 0.1.0 — 2026-11-16

- Initial `dab` CLI with `init`, `detect`, `normalize` and `policy explain`.
- Claude Code-first adapter with deterministic `.claude/settings.json` and per-entry symlinks.
- Generated `.claude/CLAUDE.md` import shim for AGENTS.md compatibility.
- Bilingual documentation gates for pairing, links, wrap, budgets and Agent Notes.
- Shared policy and Claude Code adapter layers with deny-first compilation.
