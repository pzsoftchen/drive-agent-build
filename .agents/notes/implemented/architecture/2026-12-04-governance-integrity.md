# Agent Note: Governance change integrity

Status: implemented

English | [中文](2026-12-04-governance-integrity.zh.md)

## Problem

Pilot projects could move governance files such as `.agents/gates.yaml`, `.github/**` and `.gitignore` into `change.paths.notes`. The change gate then passed, but those changes were not checked against tests or docs. The default ignore list also hid `dab.yaml` and gate scripts, so some governance changes disappeared entirely.

## Decision

- The generated gate starter puts governance configuration paths in `change.paths.code`: `.agents/**`, `.github/**`, `.gitignore`, `dab.yaml`, `scripts/dab-check.mjs` and `scripts/dab-gates.json`. Since [starter change paths and runner Node preflight](../bug-fix/2026-12-28-starter-paths-and-runner-preflight.md), the starter list also includes the default code globs and `**/package.json` / `**/manifest.json`.
- `.agents/notes/**` remains decision content and stays in `notes`.
- Governance configuration that matches only `change.paths.notes` reports `change.governance-unchecked`. `required` is an error; `check`/`advisory` is a warning; `--strict` fails.
- `DEFAULT_CHANGE_IGNORE` no longer hides `dab.yaml`, gate scripts or managed authoring-skill gate paths. Generated `.claude/**`, build outputs, dependencies and lockfiles remain ignored.
- `change.ignore` still takes precedence; a project can explicitly ignore governance files, but `change.governance-ignored` remains visible.

## Alternatives considered

**Leave classification entirely to projects.** Rejected: every new project starts with unclassified governance changes and is encouraged to silence them with notes.

**Treat notes as checked by tests/docs.** Rejected: decision notes and governance configuration have different review semantics; notes are intentionally not code.

**Keep default-ignoring DAB configuration.** Rejected: governance changes would be invisible to the change gate.

## Consequences

- New projects classify DAB governance paths in `code` by default.
- Governance notes remain lightweight while governance configuration requires tests/docs.
- Projects that intentionally use notes-only governance see a diagnostic instead of a silent pass.
- Existing authored configs are not rewritten; projects must move their own paths.

## Verification

- Core tests cover governance ignore/unchecked path matching and default ignore behavior.
- Starter tests assert governance paths in `change.paths.code`.
- Detect tests cover notes-only warning/error and strict failure.
- `pnpm test`, `pnpm typecheck`, `pnpm doc-sync`, `pnpm build` and `node scripts/dab-check.mjs --strict` pass.

## Related

- [0.2.1 real-project hardening spec](../../../../docs/superpowers/specs/2026-12-03-real-project-hardening-design.md)
- [0.2.1 real-project hardening plan](../../../../docs/superpowers/plans/2026-12-03-real-project-hardening.md)
- [Governance ignore diagnostic](2026-12-03-governance-ignore-diagnostic.md)
- [Gate command model](2026-12-03-gate-command-model.md)
