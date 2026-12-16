# Agent Note: Agent self-governance guidance

Status: implemented

English | [中文](2026-12-01-agent-self-governance.zh.md)

## Problem

DAB required the developer to remember command details for detect, normalize and gate checks. Coding agents could edit generated files or bypass policy because no installed, versioned guide told them which commands to run and when to ask for approval.

## Decision

- Ship a managed `dab-self-governance` skill from `skills/dab-self-governance/SKILL.md`; install and project it through the existing managed-skill path.
- Keep the bootstrap outside DAB: the developer gives the agent one instruction to run `npx @saydone/dab detect --json` and follow the skill.
- Define the routine workflow as detect, preview normalize, request approval for first adoption, apply normalize, then run project tests and `detect --strict`.
- State the authored/generated boundary: edit `AGENTS.md` and `.agents/`, never generated `.claude/`.
- Keep Agent Notes inside the governance workflow: use `dab-decision-notes` for active notes, `dab-archive-agent-notes` and `dab notes archive` for frozen archives, and `dab notes verify` for validation.
- Keep human approval boundaries for first adoption, policy changes, destructive operations, baselines, task acceptance, publishing, merging and secrets.
- Add structured `agentActions` to `dab detect --json` with `command`, `skill`/`edit`/`manual` kinds, `mutating`, `requiresApproval` and optional `blocked`; keep human `nextActions` unchanged.
- Do not add a new CLI command.

## Alternatives considered

**Put the guide only in README.** Rejected: agents do not discover the README after installation, and the guide would drift from the installed DAB version.

**Add a `dab agent` command.** Rejected: it adds command surface without adding behavior; existing `detect` and `normalize` already expose the needed actions.

**Let the agent apply the first adoption automatically.** Rejected: adoption creates and imports files and changes policy-adjacent state; a human must approve the first mutation.

**Treat the skill as enforcement.** Rejected: a skill is guidance. CI, hooks, gates, branch protection and review remain the enforcement layer.

## Consequences

- Every initialized DAB project receives one additional managed skill; existing managed-skill counts and projections grow by one.
- Developers can bootstrap an agent with one instruction while retaining policy and acceptance authority.
- The DAB repository dogfoods the skill through its own managed-skill installation.
- `dab detect --json` exposes a machine-readable action plan while preserving the human `nextActions` contract.

## Verification

- `pnpm test`: includes the canonical template, managed-skill planning, normalize adoption/convergence, detect `agentActions` and documentation tests.
- `pnpm typecheck`, `pnpm doc-sync` and `node scripts/dab-check.mjs --strict` pass after `node dist/cli.js normalize` installs the skill.
- DAB's own `.agents/skills/dab-self-governance/SKILL.md` and `.claude/skills/dab-self-governance` are generated, not hand-written.

## Related

- [Agent self-governance documentation](../../../../docs/user/agent-governance.md)
- [Managed skills note](2026-11-24-managed-skills.md)
- [Task evidence note](2026-12-01-task-evidence.md)
