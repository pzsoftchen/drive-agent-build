# Agent Note: DAB version contract

Status: implemented

English | [中文](2026-12-03-dab-version-contract.zh.md)

## Problem

A real-project pilot generated DAB artifacts with a locally linked 0.2.1 binary while the published package was still 0.2.0. Local `detect` reported 22/22, the published binary reported 15/22 with only non-strict warnings, and the project CI installed an unreleased 0.2.1 package. The project could pass locally while its clean checkout could not reproduce the result.

## Decision

- `dab init` and `dab normalize` record the running DAB version in `dab.yaml.generated.dabVersion`.
- `dab detect` reports a missing version, an older running DAB, or a newer running DAB. These are warnings in normal mode and failures under `--strict`.
- `dab normalize` refuses to downgrade when the running DAB is older than the recorded version; a newer DAB is allowed to upgrade generated artifacts, and a stale gate snapshot is refreshed rather than treated as a separate conflict.
- Generated `scripts/dab-check.mjs` resolves `DAB_BIN`, then project-local `node_modules/.bin/dab`, then a version-pinned `npx --no-install @saydone/dab@<generated.dabVersion>`. It never uses a bare `dab` from `PATH`, never installs from the network, and reports a missing or mismatched binary version as `CONFIG`.
- The self-governance skill and user documentation use a fixed DAB version or `DAB_BIN`; the instruction checks the available DAB version first and updates DAB when it is behind `dab.yaml.generated.dabVersion` or the pinned version. Unpinned `npx` is not a supported CI or skill instruction.
- The gate snapshot's `generated.dabVersion` remains a generated artifact version. The manifest version is authoritative; a stale snapshot is normalized, not rejected.

## Alternatives considered

**Documentation-only version pinning.** Rejected: the pilot showed that an agent can silently use a linked binary and a different published version.

**Make the gate snapshot and manifest a hard conflict.** Rejected: a stale snapshot is an expected upgrade input; blocking it would make `dab normalize` unable to repair the project.

**Allow a bare `dab` from `PATH`.** Rejected: a global npm link is exactly the pilot's contamination path.

**Use `npx @saydone/dab@latest`.** Rejected: it is not reproducible and can move to an unreleased or incompatible version.

## Consequences

- Existing projects report `config.dab-version-missing` until `dab normalize` adds `generated.dabVersion`.
- A project running a newer DAB must normalize before `detect --strict` passes.
- A project running an older DAB fails before generated artifacts can be downgraded.
- The generated runner is deterministic about which DAB it validates; `DAB_BIN` remains the explicit override for local tarballs and pre-release builds.
- `dab-check` can report CONFIG when the pinned package is unavailable, rather than silently invoking a different binary.

## Verification

- Unit tests cover missing, older, newer and invalid versions, and manifest/snapshot stale behavior.
- Runner tests cover `DAB_BIN`, project-local precedence, no `PATH` fallback, version mismatch, unreadable version and unavailable pinned npx.
- Normalize tests cover missing-version migration, dry-run `manifestUpdated`, and refusal to downgrade.
- `pnpm test`, `pnpm typecheck`, `pnpm doc-sync` and `node scripts/dab-check.mjs --strict` pass.

## Related

- [0.2.1 real-project hardening spec](../../../../docs/superpowers/specs/2026-12-03-real-project-hardening-design.md)
- [0.2.1 real-project hardening plan](../../../../docs/superpowers/plans/2026-12-03-real-project-hardening.md)
- [Change base defaults](2026-12-03-change-base-default.md)
- [Project gates](../../../../docs/user/gates.md)
