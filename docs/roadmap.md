English | [中文](roadmap.zh.md)

# Roadmap

DAB is the long-term direction. The product route follows DAD first: prove reliable single-task development, then use that evidence to decide whether a DAB goal loop is justified. This page owns the capability route, its evidence gates and the release milestones. The problem statement and conceptual model are in [Why DAB exists](concepts/why-dab.md).

## Capability route

The route has four layers. A layer is not complete because a release shipped; it is complete when its evidence gate passes.

| Layer | Problem | DAB mechanism | Evidence gate | Status |
|---|---|---|---|---|
| L1 Config governance and target isolation | Configuration drifts across targets, generated files are edited by hand, and target-specific semantics leak into shared instructions. | Authored source, per-target projections, ownership records, drift detection, adapter overlays. | `detect --strict` is clean; `normalize` is idempotent; foreign edits are detected without silent overwrite; common fact discovery does not read provider overlays; provider-specific facts declare `providers`; shared instructions are passed through without target-specific injection; the cross-agent contract test passes. | Claude Code implementation released; common fact discovery is provider-independent, provider-specific facts are scoped and released in 0.1.4, and the cross-agent contract test passes. |
| L2 Engineering discipline | Rules live in prompts and conversations and cannot be reproduced. | Explicit rules with enforcement levels; docs, notes and managed skills; project gates where possible. | Every rule has an enforcement level; every gate rule has a check; behavioral rules are labeled; target-specific rules live in adapter overlays. | Practice layer and project gates released; same-change gate released in 0.1.4 and hardened in 0.1.5; enforcement matrix documented in [Engineering discipline](concepts/engineering-discipline.md). |
| L3 Single-task delivery | Agent activity is confused with accepted work; acceptance is not reproducible. | Task evidence, fixed task suite, baseline comparison and stable harness events. | Three existing-repository tasks with deterministic tests and a feature map; evidence artifacts and verification depth; baseline comparison; recorded time, attempts, generation/verification cost split, interventions, scope violations, revert rate and follow-up fixes. | Recorder/eval released in 0.2.0; 0.2.1 real-project hardening released in 0.2.1; L3 evidence gate pending real harness runs. |
| L4 Goal-level delivery | Decomposition, integration, overall acceptance and cross-task learning have no model. | DAB goal loop, only after L3 evidence. | Real DAD use produces recurring goal-level failures; a minimal prototype addresses them. | Research; not scheduled. |

A status is a snapshot, not a gate. The evidence gate decides whether a layer is validated.

## Dependency and order

- L1 and L2 are the foundation for the DAD task loop. They co-evolve: the discipline model defines what the configuration model must carry, and the configuration model determines what can be checked.
- L3 depends on L1 and L2. It measures one development task under governed configuration and explicit discipline.
- L4 is evidence-triggered, not date-triggered. Finishing L1-L3 is necessary but not sufficient; DAB research starts only when real L3 use exposes recurring goal-level failures.
- The route is a capability ladder, not a waterfall. A release can advance more than one layer, and a later discovery can send work back to an earlier layer.

## Evidence gates

- L1: `detect --strict` exits `0` on a clean project; a second `normalize` produces no changes; a hand edit to generated output is detected and not silently overwritten; shared instructions contain no target-specific semantics; the cross-agent contract test passes. The contract test is a configuration-level check, not a full adapter; full Codex and DSH adapters remain v0.4.
- L2: each rule in [Engineering discipline](concepts/engineering-discipline.md) has an enforcement level; each `gate` rule has a failing test or a CLI check; each `behavioral` rule is labeled; provider-specific rules live in `.agents/adapters/<provider>.yaml`.
- L3: three existing-repository feature tasks with deterministic tests and a feature map; evidence artifacts and verification depth; stable harness events for attempts, tool activity, evidence, permissions and budgets; a baseline comparison; recorded time, attempts, generation/verification cost split, interventions, scope violations, revert rate and follow-up fixes.
- L4: real DAD use produces recurring goal-level failures; a minimal goal-loop prototype addresses the observed failures; no task graph, `GoalRun`, `TaskRun` or cross-task learning model is committed before that evidence.

## Release milestones

### v0.1 DAD Config Governance

- Advances: L1.
- Authored source: `AGENTS.md` and `.agents/`.
- Generated output: `.claude/`.
- Commands: `dab init`, `dab detect`, `dab normalize`, `dab policy explain`.
- Bilingual documentation gates.
- Status: released as `v0.1.5` on 2026-11-30.
- Release: [npm](https://www.npmjs.com/package/@saydone/dab) · [GitHub Release](https://github.com/pzsoftchen/drive-agent-build/releases/tag/v0.1.5)

### v0.1.x DAD Foundation

- Advances: L1.
- Scope roots, v2 manifests, target adapters, ownership and failure semantics are released in `v0.1.1`.
- Symlink-first Claude Code instructions, per-entry projections and project settings are released in `v0.1.1`.
- Project and global scopes remain independent; DAB provides no `dab global` command and never merges scopes.
- Provider-scoped facts are released in `0.1.4`: agents, skills and rules accept optional `providers`, the Claude adapter filters non-applicable facts, and provider-specific frontmatter requires `providers: [claude-code]` under `--strict`.
- Codex and DSH adapters are deferred until the DAD task loop is measured.

### v0.1.x DAD Practice Layer

- Advances: L2.
- `generic` is the default profile; `feature` remains a compatibility alias with the same behavior.
- `init` and `normalize` scaffold single-language `docs/AGENTS.md` and `docs/architecture.md` and the `dab-*` authoring skills from one planner.
- `detect` reports a Documentation group and authoring skill state; `normalize` fills missing practice files while preserving authored docs, modified skills and user-defined skills.
- The `dab-*` authoring skills have canonical templates in `skills/`, a version/hash marker and managed updates: `normalize` updates unmodified older copies, migrates byte-identical legacy markers, and preserves modified, differing legacy, newer and unversioned copies.
- The managed `dab-agents-writing` skill initializes root `AGENTS.md` project facts and real commands; root command TODOs are reported in Instructions and point to that skill. Released in `0.1.4`.
- Projects with `.agents/rules/docs-bilingual.md` keep the rule and are policy-skipped for generated docs.
- The generic profile focuses on configuration drift and the documentation, notes and skills discipline.
- Hooks and shared memory are advanced, opt-in capabilities. `init` and adoption do not scaffold them; existing hooks are validated and compiled where applicable, and existing memory is preserved by `init` and `normalize` and validated by `init` and `detect`.
- Project gates add authored `.agents/gates.yaml`, a stable `scripts/dab-check.mjs`, a generated snapshot, Java/iOS/Android detection and a project-only Verification group in `detect`; they are released in `0.1.3`.
- GitHub Release notes compose the paired English and Chinese changelog sections into one bilingual body; they are released in `0.1.3`.
- The optional same-change gate extends project gates with committed, staged and unstaged path checks; it is released in `0.1.4`.
- Engineering discipline documents the `behavioral` → `check` → `required` promotion path and how recurring review corrections become checks.
- Status: practice layer released in `0.1.2`; project gates and bilingual release notes released in `0.1.3`; same-change gate, root AGENTS authoring and provider-scoped facts released in `0.1.4`; change gate hardened in `0.1.5`.

### v0.1.5 DAD Gate Hardening

- Advances: L2.
- The `change` gate reports unclassified paths instead of silently passing, includes untracked files in local diffs, reads NUL-separated git paths and keeps governance files explicit.
- DAB runs the generated project runner in its own CI with a locally built binary; generated project CI remains outside the product.
- `dab detect` recommends the `superpowers@claude-plugins-official` Claude Code plugin with a non-strict install or enable hint; it never installs plugins.
- Status: released as `v0.1.5` on 2026-11-30.

### v0.2 DAD Task Evidence

- Advances: L3.
- This is the next milestone. It validates one development task at a time and does not prove DAB.
- Add `dab run --record` for a single development task.
- Add `dab eval --suite <id> --compare baseline`.
- Use three existing-repository feature tasks with deterministic tests and a feature map.
- Record evidence artifacts and verification depth for each task.
- Record time, attempts, generation/verification cost split, interventions, scope violations, revert rate and follow-up fixes.
- Require stable harness events for attempts, tool activity, evidence, permissions and budgets before implementing this phase.
- Status: recorder, evaluator and reference suite released in `v0.2.0` on 2026-12-01; L3 evidence gate pending real harness runs and human review.

### v0.2.1 DAD Governance and Real-project Hardening

- Advances: L1/L2 support; no new agent runtime or task-evidence capability.
- Protect `main` with a required pull request and the `verify` check; disable force pushes and deletions.
- Add the DAB version contract: record `generated.dabVersion`, validate `DAB_BIN`/local/pinned npx, and refresh stale generated artifacts through `dab normalize`.
- Resolve the change base from existing git refs and disable the change gate explicitly when no base exists.
- Diagnose governance paths hidden by `change.ignore`, untracked DAB source and non-strict gate warnings without treating them as clean.
- Support multi-command gate entries with a total timeout budget.
- Run the local adoption matrix in baseline and post-hardening modes; the pilot is one fixture, not L3 evidence.
- Fold four pilot feedback reports into G1–G4: governance classification integrity, CI evidence (missing/manual-only), actionable adoption diagnostics, and first-run dry-run/minimal-template correctness. These are required before the 0.2.1 tag.
- Defer nested iOS/Android stack detection (G5) to 0.3; projects explicitly configure gate commands until then.
- Keep the L3 evidence gate pending real harness runs and human review.
- Status: released as `v0.2.1` on 2026-12-04.
- Release: [npm](https://www.npmjs.com/package/@saydone/dab) · [GitHub Release](https://github.com/pzsoftchen/drive-agent-build/releases/tag/v0.2.1)

### v0.2.2 Project Agent Notes

- Advances: L2 support; no new agent runtime or task-evidence capability.
- Add a project Agent Notes practice pack, lifecycle/class guide files and `.gitkeep` markers for DAB-planned empty directories.
- Validate project Agent Notes in `dab detect`; flat or malformed notes are errors and missing guides are repaired by `dab normalize`.
- Update the managed `dab-decision-notes` skill and generated documentation templates.
- Status: released as `v0.2.2` on 2026-12-16.
- Release: [npm](https://www.npmjs.com/package/@saydone/dab) · [GitHub Release](https://github.com/pzsoftchen/drive-agent-build/releases/tag/v0.2.2)

### v0.2.3 Agent Notes Lifecycle and Frozen Archive

- Advances: L2 support; no new agent runtime or task-evidence capability.
- Add the complete Agent Note lifecycle (`proposed`, `implemented`, `rejected`, `archived`), link/supersession validation and shared active/archive verifiers.
- Add frozen archive manifests, `dab notes verify` and `dab notes archive`, lifecycle guides and guide migration.
- Classify nested `.gitkeep`/dotfile paths correctly in the change gate.
- Status: released as `v0.2.3` on 2026-12-16.
- Release: [npm](https://www.npmjs.com/package/@saydone/dab) · [GitHub Release](https://github.com/pzsoftchen/drive-agent-build/releases/tag/v0.2.3)

### v0.2.4 Self-governance and Change-gate Fixes

- Advances: L2 support; no new agent runtime or task-evidence capability.
- Add DAB version checks and update guidance to self-governance, and align it with Agent Notes lifecycle/archive workflows.
- Fix change-gate notes-versus-docs precedence for Agent Notes guides and generated runner output.
- Status: released as `v0.2.4` on 2026-12-16.
- Release: [npm](https://www.npmjs.com/package/@saydone/dab) · [GitHub Release](https://github.com/pzsoftchen/drive-agent-build/releases/tag/v0.2.4)

### v0.3 DAD Hardening and Memory

- Advances: L2 and L3 support.
- Add `dab memory promote`.
- Review shared-memory expiry and supersession.
- Harden the failure modes observed during v0.2: hooks, policy explanation, recovery and handoff.
- Status: planned.

### v0.4 DAD Cross-harness Adapters

- Advances: L1 cross-agent coverage.
- Add the Codex adapter after the DAD task evidence contract is stable.
- Add the DSH adapter after Codex validates the common capabilities.
- Add explicit global-settings adoption and merge with backups.
- Keep `$HOME/.gitignore` read-only.
- Status: planned after v0.2 evidence.

## DAB Research Gate

DAB is not a scheduled implementation phase. Research starts only when DAD practice shows recurring failures at the goal level.

- Run DAD on enough real projects and tasks to establish its failure profile.
- Identify failures caused by multi-task decomposition, integration or overall acceptance rather than a single task loop.
- Treat verification cost and trust scaling as part of the research question: more tasks or agents multiply repair cost when the inner loop is not constrained.
- Prototype only the smallest goal-level loop needed to address observed failures.
- Do not commit to a task graph, `GoalRun`, `TaskRun` or cross-task learning model before that evidence exists.
- Status: unscheduled research.

## Non-goals

- A DAB implementation before the research gate.
- GUI, independent agent runtime, plugin marketplace or team permissions.
- Automatic DAD migration or Windows junction support.
- Cross-scope inheritance or merge.
