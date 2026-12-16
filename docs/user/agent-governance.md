English | [中文](agent-governance.zh.md)

# Agent self-governance

DAB ships a managed `dab-self-governance` skill so a coding agent can install, repair and check DAB without the developer remembering command details. The skill is guidance; project rules, gates, CI and human approval remain the enforcement layer.

## Bootstrap

For an existing project, give the agent one instruction:

> Use `npx @saydone/dab@0.2.4 detect --json` and follow the `dab-self-governance` skill for this repository. First check the DAB version: if the available DAB is older than `dab.yaml.generated.dabVersion` or `0.2.4`, update DAB first; if the project's generated version is older than the available DAB, update the project first with `dab normalize`. Preview the first adoption with `normalize --dry-run --json` and stop for approval before any policy, baseline, destructive or publish/merge change.

The agent then follows this flow:

1. Check the DAB version against `dab.yaml.generated.dabVersion` and the pinned `0.2.4`; update DAB first if it is behind, or update the project with `dab normalize` under the approval rules if the generated version is behind.
2. Run `npx @saydone/dab@0.2.4 detect --json` and read `phase`, `checklist`, `nextActions` and `agentActions`.
3. When the phase is `uninitialized` or `partial`, preview adoption with `npx @saydone/dab@0.2.4 normalize --dry-run --json`.
4. Summarize created, imported, updated, skipped and backed-up paths and every conflict.
5. Ask the developer to approve the first mutating adoption.
6. Apply it with `npx @saydone/dab@0.2.4 normalize --json` and verify with `npx @saydone/dab@0.2.4 detect --strict`.

After the first approved adoption, routine normalize that only refreshes managed skills or documentation can run without a new approval. Other managed artifacts, policy or gate changes still require approval. Stop when normalize would touch unmanaged or conflicting paths.

For a new empty project, the developer chooses whether to use the full `dab init` profile. The agent does not guess between `init` and `normalize`.

After adoption, DAB installs and projects the `dab-self-governance` skill, so later sessions can discover it without another bootstrap prompt.

## Agent workflow

- Check the DAB version before `detect`: if the available DAB is older than `dab.yaml.generated.dabVersion` or the pinned `0.2.4`, update DAB first; if the project's generated version is older, update it with `dab normalize` under the approval rules.
- Run `dab detect --json` before mutating anything; it is read-only and reports the current phase, `nextActions` and structured `agentActions` with `command`, `mutating`, `requiresApproval` and optional `blocked` metadata.
- Edit `AGENTS.md` and `.agents/`; never hand-edit generated `.claude/`.
- Repair drift by changing authored source and running `dab normalize`, never by patching generated output.
- Maintain durable decisions under `.agents/notes/{lifecycle}/{class}/` with the notes guide and `dab-decision-notes`; never edit `archived/` or `archived/manifest.json`. Use `dab-archive-agent-notes` and `dab notes archive` for archival, and run `dab notes verify` after note changes.
- When the `superpowers` plugin is installed and enabled, use its brainstorming, plan-writing, execution, TDD and review workflow for non-trivial work; DAB remains the source of truth for authored configuration, gates, Agent Notes and archive.
- Run the project tests, configured gates and `dab detect --strict` before handoff.
- Report commands, exit codes, diagnostics and remaining warnings. A passing command is evidence; a summary is not.
- Stop and report a diagnostic that cannot be traced to authored source. Do not suppress it or make a speculative policy change.

## Human approval boundaries

The developer still owns policy, acceptance and external effects. The agent stops for approval before:

- the first adoption or import, or a `normalize` that would overwrite unmanaged or conflicting paths or change policy;
- changing profile, gates, protected paths, allowlists, documentation language or CI policy;
- deleting or overwriting unmanaged files, conflicts or `.dab/backups/`;
- writing or updating `evals/baselines/`, accepting a task result or claiming an evidence gate passed;
- running a project harness through `dab run` or performing an expensive or network-dependent task;
- publishing, tagging, pushing, merging a pull request, changing credentials or handling secrets.

## Boundary with task evidence

`dab run` and `dab eval` are separate from routine configuration governance. The agent may run read-only checks, but it does not write baselines or declare a task accepted. Baseline changes and acceptance evidence require developer review.

The skill is not an enforcement mechanism by itself. Projects still enforce governance through CI, branch protection, hooks, code review and the configured gates.

## Related

- [CLI](cli.md)
- [Project gates](gates.md)
- [Task evidence](task-evidence.md)
- [Claude Code integration](claude-code.md)
