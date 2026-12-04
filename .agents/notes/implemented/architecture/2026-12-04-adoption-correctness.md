# Agent Note: Adoption correctness and actionability

Status: implemented

English | [中文](2026-12-04-adoption-correctness.zh.md)

## Problem

Pilot projects showed two first-adoption problems:

- `adoption.source-untracked` produced one warning per file, with no actionable next step; a project could show 12 warnings and an empty `nextActions` list.
- uninitialized `normalize --dry-run` returned success while apply blocked on an unmanaged `.claude/settings.json`; minimal adoption also generated an AGENTS.md that referenced full-profile-only rules and skills.

## Decision

- Aggregate `adoption.source-untracked` per source root. `Diagnostic.details` carries `sourceRoot` and `paths: [{ path, state }]`; the message is a summary.
- The aggregated warning has one next action: review/commit DAB authored source. `--strict` still fails.
- Unreadable `.agents` directories report `adoption.source-unreadable`; git errors/timeouts report `adoption.git-error` instead of being treated as untracked. Tracked means committed `HEAD`, not merely staged.
- Uninitialized/partial `normalize --dry-run` preflights an existing unmanaged `.claude/settings.json` and reports the same `claude-settings.unmanaged` blocking diagnostic as apply.
- Minimal adoption uses a reduced AGENTS template that does not reference `feature-delivery`, full-profile rules or authoring skills it does not create. Full `dab init` keeps the complete template. An existing settings file byte-identical to the planned adoption settings is accepted even when the manifest record is missing.
- AGENTS.md links to `.claude/` authored paths report `instructions.generated-reference` (warning, non-strict) with a hint to reference `.agents/`.

## Alternatives considered

**Keep one warning per file.** Rejected: the flood hides commands/CI issues and makes `nextActions` useless.

**Only fix dry-run apply behavior.** Rejected: a successful preview followed by a blocking apply is a trust failure.

**Create all full-profile files during minimal adoption.** Rejected: minimal adoption deliberately avoids the full skeleton; the template should match what is actually created.

**Block every `.claude/` link.** Rejected: existing symlinks can be valid references; make the generated-path choice visible without breaking projects.

## Consequences

- Adoption reports one source-tracking warning with structured paths and a clear repair action.
- Dry-run and apply agree on existing-settings conflicts.
- Minimal AGENTS no longer contains dead references.
- Generated-path references are visible and non-strict.
- Existing authored AGENTS files are not rewritten automatically.

## Verification

- Adoption source tests cover aggregation, details and no warnings for tracked/non-git cases.
- Normalize tests cover uninitialized dry-run/apply settings parity.
- Minimal source tests assert no full-profile references.
- Detect tests cover generated-path reference warnings.
- `pnpm test`, `pnpm typecheck`, `pnpm doc-sync`, `pnpm build` and `node scripts/dab-check.mjs --strict` pass.

## Related

- [0.2.1 real-project hardening spec](../../../../docs/superpowers/specs/2026-12-03-real-project-hardening-design.md)
- [0.2.1 real-project hardening plan](../../../../docs/superpowers/plans/2026-12-03-real-project-hardening.md)
- [Governance change integrity](2026-12-04-governance-integrity.md)
- [CI evidence](2026-12-04-ci-evidence.md)
