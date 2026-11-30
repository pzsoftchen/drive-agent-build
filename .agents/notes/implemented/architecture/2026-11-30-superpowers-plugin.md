# Agent Note: Recommended superpowers plugin detection

Status: implemented

English | [中文](2026-11-30-superpowers-plugin.zh.md)

## Problem

Superpowers is the workflow plugin DAB recommends for planning, TDD, subagent work and review, but DAB had no signal that it was unavailable. Users learned about the plugin only from external documentation, and `dab detect` could not distinguish a recommended environment from a missing project dependency.

## Decision

- Treat superpowers as a recommended Claude Code plugin, not a required project fact.
- Detect it through the public read-only command `claude plugin list --json`, looking for `superpowers@claude-plugins-official`.
- Report an informational `[OK] superpowers` row when it is installed and enabled; include the installed version when available.
- Report a non-strict warning when it is missing or disabled, with a `next` command:
  - `claude plugin install superpowers@claude-plugins-official`
  - `claude plugin enable superpowers@claude-plugins-official`
- Do not treat this warning as a `--strict` failure. A project may use a different workflow, and plugin state is machine-local.
- If Claude Code is missing or incompatible, or `plugin list --json` fails or is unreadable, omit the row instead of claiming the plugin is missing.
- Never install or enable a plugin from `dab`, `normalize` or detect. DAB does not call the network and does not store plugin state in the project; it only reads the command output.

## Alternatives considered

**Scan `~/.claude/plugins` directly.** Rejected: that is an internal cache layout, not a public contract, and it would couple DAB to machine state.

**Make superpowers a strict requirement.** Rejected: DAB must not make a project unhealthy because a developer or CI lacks an optional global plugin.

**Install the plugin from `normalize`.** Rejected: normalize is project-scoped, offline and deterministic; plugin installation is a machine-level side effect.

**Show a warning in every project without checking installation.** Rejected: it would turn a recommendation into permanent noise and would not tell users whether it is already available.

## Consequences

- The row is environment-dependent: a machine with superpowers installed shows OK, while another machine with Claude Code but no plugin shows a warning.
- CI without Claude Code omits the row; CI with Claude Code but without the plugin gets a warning that does not fail `--strict`.
- The install and enable commands must remain owned by one documentation location so they can track marketplace changes.
- No `dab` command, project schema or generated artifact is added.

## Verification

- Unit tests cover installed, missing, disabled, command failure and invalid JSON.
- Detect integration tests cover OK, missing and unreadable plugin list behavior.
- `pnpm test`, `pnpm typecheck` and `pnpm doc-sync` pass.
- Local `dab detect` shows `[OK] superpowers` when the plugin is installed and enabled.

## Related

- [Claude Code integration](../../../../docs/user/claude-code.md)
- [Project gates](../../../../docs/user/gates.md)
- [Roadmap](../../../../docs/roadmap.md)
