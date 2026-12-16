---
name: dab-archive-agent-notes
description: Use when checking, archiving or freezing an Agent Note and its supersession links.
---
<!-- dab-skill: dab-archive-agent-notes@0.2.4 sha256=40fc2c7bcf22be2cd445379ee8bc3e930ddf5e713f58e1073a3782f0457a7333 -->
# Archive Agent Notes

## When to use

Use this skill when an implemented Agent Note is superseded or no longer guides future work and should be archived, or when archived note integrity needs review. Do not use it to edit or delete archived notes.

## Workflow

1. Read `.agents/notes/README.md`, the target note, and any notes that link to it.
2. Check supersession: add reciprocal `Supersedes` / `Superseded by` links in both notes before archiving; partial supersession stays active with cross-links.
3. Verify the active note and archive state with `dab notes verify`; fix active-note errors before archiving.
4. Update links outside `.agents/notes` (docs, README, code) before running the command; the command refuses known inbound links outside notes.
5. Preview with `dab notes archive <path> --dry-run`; apply with `dab notes archive <path> --date YYYY-MM-DD` and let DAB move companion files and update `archived/manifest.json`.
6. Never edit, move, delete or recreate files under `archived/` by hand; use `dab notes verify` and project gates to confirm frozen hashes.
7. If a note is only a mechanical local change, delete it through normal review instead of archiving; keep rejected notes only while their rationale prevents a mistake.
8. Run the project commands and `dab detect --strict` after the archive change.

## Inputs

- When `docs/AGENTS.md` exists, it is the documentation authority; follow its rules before this skill. Read the root `AGENTS.md` and `package.json` commands when present.
- The active note, its companion files, `.agents/notes/README.md`, and `archived/manifest.json`.
- The code, tests and documentation that evidence the decision and its current links.

## Evidence and fact-check

- Every claim about the archived decision must be present in the note or linked evidence; this skill does not invent history.
- Read the manifest and verify command output rather than assuming an archive is frozen.

## TODO rules

- Use `TODO(owner): question` only when a project owner decision is genuinely needed and the repository cannot answer it.
- Remove a TODO when evidence replaces it; never delete a TODO just to make a check pass.

## Project commands

- Read commands from `AGENTS.md` or `docs/AGENTS.md`; use the project's package manager and gate commands.
- Run only commands that exist in the repository.

## Verification

- Confirm `dab notes verify` reports no errors and `dab detect --strict` passes.
- Confirm `archived/manifest.json` lists the moved note, its companions and hashes; never hand-edit archived content.
- Semantic correctness still needs human review; this skill checks structure and freeze, not meaning.
