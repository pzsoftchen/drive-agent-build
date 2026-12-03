# Agent Note: 0.2.1 governance wrap-up

Status: implemented

English | [中文](2026-12-03-governance-wrapup.zh.md)

## Problem

`v0.2.0` shipped the task evidence recorder and agent self-governance guidance, but the release was not fully closed at the repository boundary:

- `main` had no branch protection, so required checks and pull requests were advisory.
- The roadmap still described v0.2 as implemented/pending instead of recording the published `v0.2.0` and the remaining L3 evidence gate.
- `agentActions` approval had unit coverage but no command-level check for initialized gate-config normalization.
- The run-record format v2 migration rule was easy to miss.

## Decision

- Protect `main` with a pull request and the `verify` check; disable force pushes and deletions. Keep the required approving review count at 0 for the current single-account setup; raise it to 1 when a second reviewer exists. Branch protection is hosted GitHub configuration, not generated DAB output.
- Record `v0.2.0` as released in the roadmap and keep the L3 evidence gate pending. Prepare `v0.2.1` as a governance-only patch with no CLI, schema or runtime capability change.
- Add command-level approval coverage for a missing `.agents/gates.yaml` in an initialized project.
- Document that old `run.json` records fail with `eval.run-version-unsupported`, are not auto-migrated, must be re-recorded, and must not have their version field edited.
- Keep project CI project-owned; projects must require their own `dab-check` runner in their own branch protection.

## Alternatives considered

**Rely on the self-governance skill.** Rejected: guidance is not enforcement. A protected branch and required checks are the execution boundary.

**Leave branch protection as a manual convention.** Rejected: the v0.2.0 release depended on CI evidence that could be bypassed by a direct push.

**Auto-migrate v1 run records.** Rejected: the v2 record contains new feature, diagnostic and evidence fields that cannot be inferred safely; a fresh real run is the evidence.

**Add a new CLI command for governance status.** Rejected: detect already exposes `agentActions`; a new command would add surface without execution behavior.

## Consequences

- Contributors must use a pull request and wait for `verify` before merging to `main`.
- The repository owner cannot use an admin bypass; changing this setting is an explicit repository action, not a DAB file edit.
- The current protection enforces PR plus CI, not independent approval; a two-person repository should set the review count to 1.
- `v0.2.1` is a governance patch; the L3 evidence gate still requires real harness runs and human review.
- Projects still own CI and branch protection; DAB does not generate either.

## Verification

- Branch protection checked with `gh api repos/pzsoftchen/drive-agent-build/branches/main/protection`.
- `pnpm test`: 82 files / 1200 tests passed.
- `pnpm typecheck` passed.
- `pnpm doc-sync` passed.
- `node scripts/dab-check.mjs --strict` passed at 30/30.

## Related

- [Agent self-governance](../architecture/2026-12-01-agent-self-governance.md)
- [Task evidence](../architecture/2026-12-01-task-evidence.md)
- [Release process](../../../../docs/development.md)
- [Roadmap](../../../../docs/roadmap.md)
