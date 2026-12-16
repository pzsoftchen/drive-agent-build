---
name: dab-self-governance
description: Use when installing DAB or when a project uses dab.yaml and .agents; runs detect, normalize, drift repair and gates while preserving authored source and human approval boundaries.
---
<!-- dab-skill: dab-self-governance@0.2.4 sha256=88c3b54f3593643d84f59375b956c39297d413389032c017ae1660b70582d000 -->
# DAB self-governance

## When to use

Use this skill when a project uses DAB, when asked to install or repair DAB governance, or before finishing work in a DAB-managed repository.

DAB keeps authored configuration in `AGENTS.md` and `.agents/`, projects it into `.claude/`, and provides deterministic checks for drift and project gates. This skill defines the Agent workflow around those commands. It does not replace project-specific rules.

## Inputs

- The root `AGENTS.md` and project rules under `.agents/`.
- When `docs/AGENTS.md` exists, it is the documentation authority; read it before editing documentation.
- The project manifest `dab.yaml` and the authored source under `.agents/`.
- Project commands from root `AGENTS.md`, `docs/AGENTS.md` or `package.json`.
- The Agent Notes guide `.agents/notes/README.md` and archive manifest `.agents/notes/archived/manifest.json` when the project uses Agent Notes.
- The current `dab detect` output, including `agentActions`, its diagnostics and the relevant source files.

## Core rules

- Edit `AGENTS.md` and `.agents/`; never hand-edit generated `.claude/`.
- Check the DAB version before running the workflow. Compare the available DAB version with `dab.yaml.generated.dabVersion` (when present) and the pinned version in this skill. If the available DAB is older than either, update DAB first with the package manager that owns the installation (or use the pinned `npx --yes @saydone/dab@0.2.4 ...` when DAB is not installed), then recheck; never continue with an older binary. If the available DAB is newer than `dab.yaml.generated.dabVersion`, run `dab normalize` to upgrade the project's generated artifacts under the approval rules before relying on `detect --strict`.
- Run `dab detect` before mutating anything. It is the read-only source of truth for the current phase and next actions.
- Use `dab normalize` to project authored source and repair managed files. Do not imitate its output by editing generated files.
- Maintain durable decisions under `.agents/notes/{lifecycle}/{class}/` with `.agents/notes/README.md` and `dab-decision-notes`. Treat `archived/` and `archived/manifest.json` as frozen: use `dab-archive-agent-notes` and `dab notes archive` for archival, never edit, move or delete archived files, and run `dab notes verify` after Agent Note changes. `dab normalize` refreshes unmodified managed notes guides but never archives or edits archived notes.
- Do not weaken or bypass a check to make the project look healthy. Fix the authored source or report the block.
- Do not silently widen permissions, delete unmanaged files, overwrite conflicts or change policy.
- Never update `evals/baselines/`, accept task evidence, publish, tag, push or merge without explicit developer approval.
- Report commands, exit codes, diagnostics and remaining warnings. A passing command is evidence; a summary is not.
- When the `superpowers` plugin is installed and enabled, use its workflow for non-trivial work: `superpowers:brainstorming` before creative work, `superpowers:writing-plans` / `superpowers:executing-plans` for multi-step tasks, `superpowers:test-driven-development` for implementation, and `superpowers:requesting-code-review` / `superpowers:verification-before-completion` before handoff. DAB remains the source of truth for authored configuration, gates, Agent Notes and archive; keep specs/plans under `docs/superpowers/` and durable decisions in `.agents/notes/` without duplicating them.

## Bootstrap

Use this flow when DAB is not initialized or the project is only partially adopted.

1. Work from the repository root. Check the DAB version with `dab --version` (or the pinned `npx --yes @saydone/dab@0.2.4 --version`); prefer the project `DAB_BIN` or toolchain binary when available and never use an unpinned `npx @saydone/dab`. If the available DAB is older than `dab.yaml.generated.dabVersion` or the pinned version, update DAB first and recheck; if `dab.yaml.generated.dabVersion` is older than the available DAB, run `dab normalize` to upgrade generated artifacts. When DAB is not installed, use the pinned `npx --yes @saydone/dab@0.2.4 ...`.
2. Run:

   ```bash
   npx --yes @saydone/dab@0.2.4 detect --json
   ```

3. Read `phase`, `checklist`, `nextActions`, `agentActions` and diagnostics. Do not assume `normalize` is safe just because it is idempotent.
4. For an existing project with `phase` `uninitialized` or `partial`, preview adoption:

   ```bash
   npx --yes @saydone/dab@0.2.4 normalize --dry-run --json
   ```

   Summarize created, imported, updated, skipped and backed-up paths plus every conflict. Ask the developer to approve the first mutating adoption.
5. After approval, apply it and verify:

   ```bash
   npx --yes @saydone/dab@0.2.4 normalize --json
   npx --yes @saydone/dab@0.2.4 detect --strict
   ```

6. For a new empty project, ask whether the developer wants the full `dab init` profile. Do not guess between `init` and `normalize`.

After adoption, DAB installs and projects this skill. Future sessions can start from the everyday workflow.

## Workflow

1. Check the DAB version as required by Core rules, updating DAB first when it is behind or running `dab normalize` when the project's generated version is behind, then run `dab detect --json` and note `phase`, errors, warnings, `nextActions` and `agentActions`.
2. When `agentActions` is present, prefer it over prose: execute command actions only when `mutating` is false or `requiresApproval` is false; use skill and edit actions as guidance; stop when `blocked` is set or approval is required.
3. Make changes only in authored source. Read the relevant project rules and authoring skills first. For Agent Notes, follow `.agents/notes/README.md`, `dab-decision-notes` and `dab-archive-agent-notes`; never hand-edit `archived/` or its manifest. Do not add governance paths such as `.agents/gates.yaml`, `.agents/**`, `.github/**`, `dab.yaml`, `.gitignore` or gate scripts to `change.ignore`; classify them in `change.paths` instead.
4. Run the project tests and configured gates, run `dab notes verify` when Agent Notes are present or changed, then run `dab detect --strict`.
5. When DAB reports drift, repair the authored source and run `dab normalize`; never patch `.claude/` directly. After the first approved adoption, routine normalize that only refreshes managed skills or documentation may proceed; stop when it would touch unmanaged or conflicting paths, change policy or gate configuration, or is not a routine skill/docs refresh.
6. If a diagnostic cannot be traced to an authored source, stop and report its code, file and exact message. Do not suppress it or make a speculative policy change.
7. Finish with a short evidence report: commands, exit codes, remaining warnings and any item that still needs a human decision.

## Evidence and fact-check

- Treat command output, exit codes and `dab detect` diagnostics as evidence; do not report a governance state from memory.
- Read the source file or configuration that proves a claim before changing it. A path name alone is not proof.
- DAB does not invent project rules, commands, gates or policy values. If the repository does not show them, stop and ask.
- Do not make a diagnostic disappear by deleting its source, changing policy or suppressing output.

## TODO rules

- Use `TODO(owner): question` when a governance decision cannot be derived from repository evidence.
- Name the decision so the developer can answer it without re-reading this skill.
- Replace the TODO only after the answer and its evidence exist.
- Never delete a TODO just to make a check pass.

## Project commands

- Read commands from root `AGENTS.md`, `docs/AGENTS.md` or the `scripts` field in `package.json`.
- Use the package manager and gate commands the repository already uses. Do not invent project-specific commands.
- Use the pinned `npx --yes @saydone/dab@0.2.4` only when DAB is not installed in the project toolchain; prefer `DAB_BIN` or `dab` when available.
- Run only commands that exist. When a command is missing, report the gap instead of guessing.

## Verification

- Run the project tests and configured gates, run `dab notes verify` when Agent Notes are present or changed, then run `dab detect --strict`.
- Confirm that every diagnostic is either resolved in authored source or reported with its code, file and message. Confirm that `archived/` and `archived/manifest.json` were not hand-edited.
- Confirm that `.claude/` was not hand-edited and that managed changes came from `dab normalize`.
- Semantic correctness still needs a person or a separate review pass; this skill cannot prove meaning.

## Stop and ask the developer

Stop before any of these actions unless the developer has explicitly authorized that exact action:

- first adoption, import, or a `dab normalize` that would overwrite unmanaged or conflicting paths or change policy;
- changing profile, gates, protected paths, allowlists, docs language or CI policy;
- deleting or overwriting unmanaged files, conflicts or `.dab/backups/`;
- writing or updating `evals/baselines/`, accepting a task result or claiming an evidence gate passed;
- running a project harness through `dab run` or performing an expensive or network-dependent task;
- publishing, tagging, pushing, merging a pull request, changing credentials or handling secrets.

## Command reference

```bash
npx --yes @saydone/dab@0.2.4 detect --json
npx --yes @saydone/dab@0.2.4 normalize --dry-run --json
npx --yes @saydone/dab@0.2.4 normalize --json
npx --yes @saydone/dab@0.2.4 detect --strict
npx --yes @saydone/dab@0.2.4 notes verify --json
```

Use `dab` directly when it is installed in the project toolchain. Read commands from `AGENTS.md` and the project manifest; do not invent flags or project-specific gates.
