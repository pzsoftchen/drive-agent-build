# Agent Note: Agent Notes lifecycle and frozen archive

Status: implemented

English | [中文](2026-12-16-agent-notes-lifecycle.zh.md)

## Problem

0.2.2 added project notes scaffolding, `.gitkeep` markers and format validation, but the lifecycle was incomplete: only three `implemented` class directories were seeded, `archived/` had no manifest or frozen verifier, DAB and projects maintained separate note validators, and note links and supersession links were not checked. Migrating `x-style-translator` also exposed that `posix.matchesGlob` lets `.agents/**` and `.agents/notes/**` miss nested dotfiles such as `.gitkeep`, producing false unclassified changes.

## Decision

- Introduce a shared `src/model/agent-notes.ts` model for lifecycles (`proposed`, `implemented`, `rejected`), six closed classes, English/Chinese heading aliases, exact header/metadata grammar, active-note validation, link validation and reciprocal `Supersedes`/`Superseded by` validation. DAB `doc-sync` and project `dab detect` delegate to it.
- Add `src/model/agent-notes-archive.ts` with `archived/manifest.json` version 1, SHA-256 hashes for every archived artifact, `Archived: YYYY-MM-DD`, archived note format checks and `verifyArchivedNotes`. Archived files are verified rather than skipped.
- Add `dab notes verify` and `dab notes archive <path>` in `src/commands/notes.ts`; archive moves the note and companions, inserts the archive line, repairs active note links, refuses external/unrepairable inbound links, updates the append-only manifest and rolls back on write failure.
- Expand the notes pack to lifecycle guides, managed note-guide markers, six implemented class seed directories, `archived/manifest.json`, and exact 0.2.2 guide-template migration while preserving modified guides with `practice.notes-guide-stale`.
- Add managed `dab-archive-agent-notes`, update `dab-decision-notes`, and fix change-gate matching with a dot-aware helper in core and the generated runner.

## Alternatives considered

**Keep archive validation skipped.** Rejected: then `archived/` is only a naming convention and tampering is invisible.

**Let `dab normalize` archive or move notes automatically.** Rejected: archival is a content decision and must be explicit; normalize remains an idempotent configuration convergence command.

**Keep separate DAB and project validators.** Rejected: lifecycle, heading aliases, links and archive rules would diverge and DAB dogfood would not prove project behavior.

**Only add dotfile patterns to new starters.** Rejected as the sole fix: existing projects and custom `change.paths` would still misclassify `.gitkeep`; the matcher itself now handles hidden segments.

## Consequences

- Project notes have an enforced lifecycle, link/supersession integrity and a frozen archive manifest.
- `dab notes archive` is the controlled archive entry point; `dab normalize` never edits archived notes or archives active notes.
- Existing 0.2.2 notes and guides remain compatible; modified guides and flat notes are preserved/reported rather than silently rewritten.
- `dab detect --strict` and DAB `doc-sync` share one implementation, reducing divergence.

## Verification

- `test/model/agent-notes.test.ts`, `test/model/agent-notes-archive.test.ts`, `test/commands/notes.test.ts`, `test/detect/notes.test.ts` and `test/init/practice-notes.test.ts` cover lifecycle, links, supersession, archive freeze, migration and CLI flows.
- Change-gate fixture and runner tests cover `.gitkeep` classification.
- `pnpm test`, `pnpm typecheck`, `pnpm doc-sync`, `pnpm build` and `DAB_BIN="$PWD/dist/cli.js" node scripts/dab-check.mjs --strict` pass.

## Related

- [0.2.3 Agent Notes lifecycle spec](../../../../docs/superpowers/specs/2026-12-16-agent-notes-lifecycle-design.md)
- [0.2.2 notes pack](2026-12-16-agent-notes-pack.md)
- [Architecture](../../../../docs/architecture.md)
- [CLI](../../../../docs/user/cli.md)
