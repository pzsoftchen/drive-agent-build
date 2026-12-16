---
name: dab-decision-notes
description: Use when recording a durable project decision, its alternatives, consequences, verification or supersession.
---
<!-- dab-skill: dab-decision-notes@0.2.3 sha256=9fef554af93a263d569bd546ea191cfc6deb79ae79dd682a939051c5b3cb7e1a -->
# Decision notes

## When to use

Use this skill to write or maintain an Agent Note for a durable, non-obvious decision.

When to write: the choice affects future code, architecture, process, tooling or a bug fix's compatibility decision, and the reasoning will not be obvious from the result. Do not write a note for routine mechanical edits, reversible local choices or facts that already have an owner document.

## Workflow

1. Read `.agents/notes/README.md` when the project has one; follow it before this skill. Place every new note at `.agents/notes/{lifecycle}/{class}/YYYY-MM-DD-topic.md`.
2. Choose the lifecycle: `proposed` for a proposal under review, `implemented` for a decision already shipped, `rejected` for an option that was considered and not adopted.
3. Choose one class from the repository's closed set: `feature`, `bug-fix`, `simplification`, `architecture`, `process` or `testing`.
4. Start with `# Agent Note: <title>`, a blank line and `Status: <lifecycle>`. Implemented notes require Problem, Decision, Alternatives considered and Consequences; Proposed notes require Problem, Proposal, Alternatives considered, Acceptance criteria and Risks; Rejected notes require Problem, Proposal, Alternatives considered and a reason on the status line. Use the headings shown in the project's notes README; English and Chinese headings are accepted.
5. Record concrete alternatives and why each lost. Consequences and Verification must be concrete; Verification names the tests, commands or manual checks that confirm the decision still holds.
6. Update the existing note when it already owns the decision instead of creating a duplicate. Keep `implemented/` notes current with shipped facts in the same change.
7. Supersession: when a new note replaces an older one, link the new note to the old and mark the old note as superseded by the new one. Do not rewrite the older decision's history.
8. Never edit, move or delete notes under `archived/`; they are frozen historical snapshots. Use `dab notes archive` through `dab-archive-agent-notes` and keep supersession links reciprocal before archiving.
9. Verify the note against the code and the project commands below before handing it to review.

## Inputs

- When `docs/AGENTS.md` exists, it is the documentation authority; follow its placement, writing and verification rules before this skill.
- When `docs/AGENTS.md` does not exist, read the root `AGENTS.md` and the project rules under `.agents/rules/`. Project rules always win over this skill.
- The code, tests, configuration and executed commands that can evidence each claim.
- The owner documents and the links that the change touches.
- The project documentation language. Write in that one language; create translations or pairing records only when project rules require them.

## Evidence and fact-check

- Every command, behavior, default, path or flow claim needs evidence: a source file, a test, a configuration value or an executed command.
- Read the evidence before writing the claim. A file name alone is not proof that the described behavior exists.
- This skill does not invent components, flows, boundaries, commands or history; if the repository does not show it, do not write it.
- Unverifiable content stays as `TODO(owner): question`. Never fill a TODO from memory, another project or this skill.

## TODO rules

- Use `TODO(owner): question` only when a project owner decision is genuinely needed and the repository cannot answer it; a missing build, lint or typecheck command is not automatically an owner question, so remove the command line when the repository shows no such command.
- Name the question so the owner can answer it without re-reading this skill.
- Replace a TODO with current-state prose and evidence once the evidence exists.
- Keep each remaining TODO marker at the start of its line so the project checks can find it.
- Do not delete a TODO just to make a check pass; answer it or leave it with the question.

## Project commands

- Read commands from `AGENTS.md`, `docs/AGENTS.md`, or the `scripts` field in `package.json`; use the package manager the repository already uses.
- Do not hardcode a package manager, test runner or build system.
- Run only commands that exist. If a command is missing and the project does not expect it, remove its line from the command list; do not invent it.

## Verification

- Run the project commands discovered above, including `dab detect` when the project defines it.
- Confirm that every changed claim has evidence and that remaining TODOs are owner questions rather than missing guesses.
- Confirm that links point to files that exist and that headings, lists, tables and fenced code stay structurally stable.
- Semantic correctness still needs a review by a person or a review pass; this skill cannot prove meaning.
