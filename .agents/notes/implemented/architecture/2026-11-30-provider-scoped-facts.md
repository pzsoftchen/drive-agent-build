# Agent Note: Provider-scoped facts

Status: implemented

English | [中文](2026-11-30-provider-scoped-facts.zh.md)

## Problem

Common facts could carry Claude-specific frontmatter while being projected to every target. The reviewer agent needs `permissionMode: plan`, but the common model had no way to say that the fact applies only to Claude Code. The neutral view could exclude provider fields, but the projection and status paths had no applicability boundary.

## Decision

- Each agent, skill and rule may declare `providers`, a non-empty subset of target providers. A fact without `providers` is common; a fact with `providers` applies only to those targets.
- The Claude adapter projects only facts whose `providers` includes `claude-code`; excluded facts appear as `not-applicable` in `detect` statuses.
- `dab detect` reports a warning when a fact uses provider-specific frontmatter without declaring `providers: [claude-code]`: `agent.provider-field` for agents and `skill.provider-field` for skills. `--strict` fails on the warning; the fix is to declare `providers: [claude-code]` or remove the field from the common fact.
- DAB's reviewer agent declares `providers: [claude-code]` because it uses `permissionMode: plan`.
- Per-field adapter overlays remain a future refinement; the first boundary is fact-level.

## Alternatives considered

**Per-field adapter overlays now.** Deferred: a provider-specific field on a symlinked common file needs a generated per-fact artifact, which changes the native symlink path. Fact-level `providers` gives an explicit boundary without that change.

**Warning only without projection filtering.** Rejected: a codex-only fact would still be projected to Claude and reported as native.

**Error immediately instead of a warning.** Rejected: existing projects with provider fields need a migration path; the warning plus `--strict` is the first promotion step.

**Keyword lint over prose.** Rejected: frontmatter fields are structured; a schema diagnostic is more precise than a text scan.

## Consequences

- Provider-specific facts are explicit and no longer leak into other targets' projections or neutral views.
- A fact is all-or-nothing per target. A field shared by multiple targets needs a common classification or a future per-field overlay.
- The Claude adapter filters projections and reports `not-applicable` statuses; the common fact discovery still returns all facts.
- Adoption does not import a physical `.claude` entry when the authored fact is scoped away from Claude; it reports `adoption.provider-scoped` and leaves the entry for manual removal.
- The providers field remains in the common file and is projected with it. A target that rejects unknown frontmatter would need a generated artifact, which is part of the future overlay work.
- Full Codex and DSH adapters remain v0.4; `providers` is the declaration they will consume.

## Verification

- `pnpm test`: 74 files, 1085 tests pass.
- `pnpm typecheck`: no errors.
- `pnpm doc-sync`: no issues.
- `node dist/cli.js detect --strict`: `27/28 (96%)`, exit `0`; the remaining warning is the pre-existing non-strict CI gate reference.
- `node dist/cli.js normalize --dry-run`: manifest unchanged.
- `git diff --check`: clean.

## Related

- [Roadmap](../../../../docs/roadmap.md)
- [Architecture](../../../../docs/architecture.md)
- [Engineering discipline](../../../../docs/concepts/engineering-discipline.md)
