# Agent Note: Project Agent Notes pack

Status: implemented

English | [中文](2026-12-16-agent-notes-pack.zh.md)

## Problem

DAB's own repository keeps a lifecycle/class Agent Note tree and validates it in `pnpm doc-sync`, but the project-facing scaffold only created an empty `.agents/notes/` directory. The installed `dab-decision-notes` skill had no class taxonomy or archive location, and `dab detect` treated any `.agents/notes/` directory as `[OK]`. A real project could therefore keep flat notes such as `.agents/notes/2026-12-16-panel-anchor.md` without any warning even though DAB's own documents say durable decisions are recorded and checked.

Empty directories also cannot be committed to Git. Adoption created `.agents/agents`, `.agents/rules` and `.agents/notes` directories, but without files those directories disappeared from commits and did not survive a clean checkout.

## Decision

- Add a project-scope `notes` practice pack. It scaffolds `.agents/notes/README.md`, `.agents/notes/AGENTS.md`, `.agents/notes/implemented/AGENTS.md` and `.agents/notes/archived/AGENTS.md`, and creates the initial empty class directories `.agents/notes/implemented/architecture`, `.agents/notes/implemented/bug-fix` and `.agents/notes/implemented/process`. Other classes from the closed set are created when first used.
- Notes use `{lifecycle}/{class}/YYYY-MM-DD-topic.md`, `# Agent Note: <title>`, a `Status:` line and lifecycle-specific sections. The generated guides follow the project's docs language; the validator accepts both English and Chinese section headings.
- Any DAB-planned directory that would remain empty gets a `.gitkeep` marker. The marker is added only when the directory has no planned file or child directory; existing files and authored guides are never overwritten.
- `dab detect` validates project Agent Notes through `verifyProjectNotes`. It reports path/class, filename, header, status and missing-section errors under the Notes group, while missing notes guides are `practice.notes-missing` warnings that `dab normalize` repairs. `archived/` notes remain frozen and are skipped.
- Update the managed `dab-decision-notes` skill to describe lifecycle/class paths, required sections, supersession and frozen archives. The generated docs and root `AGENTS.md` templates link the notes guide.
- Archive workflow automation is deferred. `archived/` is scaffolded as a frozen directory with instructions; moving notes there remains a reviewed explicit change.

## Alternatives considered

**Leave note layout project-owned.** Rejected: the x-style-translator pilot kept a flat, custom-format note and `dab detect` still reported 20/20 because only directory existence was checked.

**Validate notes only in DAB's own docs gate.** Rejected: `verifyAgentNotes` is wired to DAB's `doc-sync`, not to project gates; projects without a separate docs command would never receive format feedback.

**Scaffold all lifecycle/class directories up front.** Rejected: proposed, rejected and rarely used classes would add empty tree noise; the README defines the closed set and the initial implemented classes cover the common decision classes.

**Always write `.gitkeep` for every directory.** Rejected: that adds noise once real files exist; markers are planned only for directories that would otherwise be empty.

**Automate archiving in this change.** Rejected: archive integrity needs a dedicated manifest and workflow, which remains a separate milestone.

## Consequences

- New projects and adopted projects receive a reviewable Agent Note structure with committed `.gitkeep` markers for initial empty class directories.
- Existing projects with flat notes fail `dab detect` until the note is moved to a lifecycle/class folder and its format is corrected; `dab normalize` creates the missing guides and directories but never moves authored notes.
- `dab detect --strict` fails on invalid project notes and missing notes guides, so the generated project source gate enforces the convention.
- The project notes guide is localized while DAB's own bilingual notes keep their English headings; both heading sets are accepted by the project validator.
- Archive behavior is explicit and frozen; a later archive workflow can build on the reserved directory.

## Verification

- `test/init/practice-notes.test.ts` covers guide rendering, language selection, directory/.gitkeep planning and preservation of existing notes.
- `test/detect/notes.test.ts` covers English and Chinese notes, flat-note errors, missing guides and normalize integration.
- `pnpm test`, `pnpm typecheck`, `pnpm doc-sync` and `node scripts/dab-check.mjs --strict` pass.

## Related

- [Architecture](../../../../docs/architecture.md)
- [CLI](../../../../docs/user/cli.md)
- [Decision notes skill](../../../skills/dab-decision-notes/SKILL.md)
