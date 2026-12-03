# Agent Note: Adoption source tracking

Status: implemented

English | [中文](2026-12-03-adoption-source-tracking.zh.md)

## Problem

The pilot created DAB authored source that was entirely untracked. `dab detect` reported a healthy configuration, but a clean CI checkout had no `AGENTS.md`, `dab.yaml`, `.agents/` or DAB workflow. The local result could not be reproduced.

## Decision

- Project-scope `dab detect` checks whether DAB authored source is tracked: `AGENTS.md`, `dab.yaml`, `.gitignore`, `docs/AGENTS.md`, `docs/architecture.md`, `.agents/**` and `.github/workflows/` files that reference DAB.
- A missing or gitignored source path reports `adoption.source-untracked` with the path and `untracked`/`ignored` reason. The diagnostic is a warning and fails `--strict`.
- A non-git project reports `adoption.git-unavailable` info; DAB does not invent a tracked state.
- Generated `.claude/**` and `.dab/**` are not inspected.
- DAB never commits, stages or removes source.

## Alternatives considered

**Let the project remember to commit DAB files.** Rejected: the pilot demonstrated the exact failure mode; CI evidence must be reproducible from the repository.

**Treat non-git projects as untracked.** Rejected: that would be a false claim; the project may intentionally run local-only.

**Automatically commit or stage source.** Rejected: DAB does not own the project git state.

## Consequences

- New initialized projects are not clean under `--strict` until their DAB source is committed.
- CI source gates fail when a local-only file would be absent from a clean checkout.
- Generated paths remain outside the check, so `.claude/` and `.dab/` do not create noise.
- The warning is actionable and includes the exact path and reason.

## Verification

- Unit tests cover non-git info, tracked source, untracked source, ignored source, DAB workflows and generated paths.
- `dab detect` wires the check for project scope only.
- `pnpm test`, `pnpm typecheck`, `pnpm doc-sync` and `node scripts/dab-check.mjs --strict` pass.

## Related

- [0.2.1 real-project hardening spec](../../../../docs/superpowers/specs/2026-12-03-real-project-hardening-design.md)
- [0.2.1 real-project hardening plan](../../../../docs/superpowers/plans/2026-12-03-real-project-hardening.md)
- [Governance ignore diagnostic](2026-12-03-governance-ignore-diagnostic.md)
- [Project gates](../../../../docs/user/gates.md)
