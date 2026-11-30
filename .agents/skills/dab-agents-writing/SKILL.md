---
name: dab-agents-writing
description: Use when initializing or reviewing root AGENTS.md project facts, commands and agent working rules.
---
<!-- dab-skill: dab-agents-writing@0.1.5 sha256=de19054655f42cf951cd0962c524f9601521f9ee694e5a838e07ba814e3ee8d8 -->
# AGENTS writing

## When to use

Use this skill to initialize or review the root `AGENTS.md`: project identity, source map, real commands and agent working rules.

Do not use it to fill `docs/architecture.md`, the documentation guide or decision notes; those have their own authoring skills.

## Inputs

- The current root `AGENTS.md` and its remaining TODO markers.
- `package.json`, build files, lockfiles, source directories, tests and configuration that prove the project facts.
- The project's documentation language and existing project rules under `.agents/rules/`.
- When `docs/AGENTS.md` exists, it is the documentation authority; use `dab-doc-writing` for documentation rather than expanding this file.
- The project commands that actually exist in the repository.

## Workflow

1. Read the root `AGENTS.md` and list every TODO marker before editing.
2. Inventory the project name, language, package manager and source directories from repository evidence. Do not infer a language from a file name alone.
3. Fill the Project map with current facts. Keep the authored source and generated Claude paths as written.
4. For each command line, use only a command that exists in the repository. If no command or build file provides evidence, remove that command line instead of inventing one.
5. Preserve the DAB rules and Working agreement unless the repository proves a project-specific rule is needed. Root `AGENTS.md` holds agent rules, not project documentation detail.
6. Use `dab-doc-writing` for docs, `dab-architecture-writing` for architecture and `dab-decision-notes` for durable decisions rather than expanding this file.
7. Replace remaining TODOs with evidence-backed current-state prose. If an owner decision is genuinely unresolved, write `TODO(owner): question` with the exact question.
8. Verify with the project commands below and run `dab detect`.

## Evidence and fact-check

- Every project name, language, package manager, source directory, command or path needs evidence: a manifest, build file, test, configuration or executed command.
- Read the evidence before writing the claim. A directory name alone does not prove ownership or runtime behavior.
- This skill does not invent commands, components or project history; if the repository does not show it, remove the claim or leave an owner question.
- Unverifiable content stays as `TODO(owner): question`. Never fill a TODO from memory, another project or this skill.

## TODO rules

- Use `TODO(owner): question` only when a project owner decision is genuinely needed and the repository cannot answer it.
- A missing build, lint or typecheck command is not automatically an owner question: remove the command line when the repository shows no such command.
- Name the question so the owner can answer it without re-reading this skill.
- Replace a TODO with current-state prose and evidence once the evidence exists.
- Keep each remaining TODO marker at the start of its line so the project checks can find it.
- Do not delete a TODO just to make a check pass; answer it or leave it with the question.

## Project commands

- Read commands from `package.json`, build files, `AGENTS.md` and the project documentation; use the package manager the repository already uses.
- Do not hardcode a package manager, test runner or build system.
- Run only commands that exist. If a command is missing and the project does not expect it, remove its line from the command list; do not invent it.

## Verification

- Run the project commands discovered above, including `dab detect` when the project defines it.
- Confirm that every changed project fact has evidence and that remaining TODOs are owner questions rather than missing guesses.
- Confirm that the root `AGENTS.md` did not absorb documentation details or decision history owned by another document.
- Semantic correctness still needs a review by a person or a review pass; this skill cannot prove meaning.
