# Agent Note: Governance ignore diagnostic

Status: implemented

English | [中文](2026-12-03-governance-ignore-diagnostic.zh.md)

## Problem

The pilot project added `.agents/gates.yaml`, `.agents/**`, `.github/**`, `dab.yaml` and `.gitignore` to `change.ignore` to remove unclassified warnings. The gate then reported no governance changes because it could no longer see its own configuration, CI and authored rules.

## Decision

- Add `GOVERNANCE_CHANGE_PATHS` and `governanceIgnoredPaths()` in the change gate core.
- `dab detect` reports `change.governance-ignored` when the authored `change.ignore` hides a governance path.
- `required` produces an error; `check` and `advisory` produce a warning; `--strict` fails. The generated source gate uses `detect --strict`, so the overall gate fails even when the change dimension itself is non-strict.
- `change.mode: off` remains an explicit waiver and does not emit the diagnostic.
- The self-governance skill tells agents to classify governance paths in `change.paths`, not to hide them in `change.ignore`.
- Generated build output, `.claude/**`, `node_modules/**` and lockfiles remain valid ignores and are not governance paths.

## Alternatives considered

**Allow free governance ignores.** Rejected: the change gate would be unable to protect its own configuration and CI.

**Automatically remove ignore entries.** Rejected: authored configuration is authoritative; DAB must report, not silently rewrite it.

**Only report a warning under every mode.** Rejected: a gate that cannot see governance changes must fail when it is required.

## Consequences

- Projects that intentionally hide governance paths must remove them or accept an explicit `change.mode: off` waiver.
- `dab detect` and `dab-check` fail loudly instead of reporting a clean governance state.
- The diagnostic considers authored `change.ignore` only; the default ignore list remains a DAB-owned default.
- Projects keep control of `change.paths` and can choose their own classification.

## Verification

- Unit tests cover matching and non-matching governance patterns.
- Detect tests cover required error, advisory warning and strict failure.
- The generated runner is covered indirectly by the source gate, which runs `dab detect --strict`.
- `pnpm test`, `pnpm typecheck`, `pnpm doc-sync` and `node scripts/dab-check.mjs --strict` pass.

## Related

- [0.2.1 real-project hardening spec](../../../../docs/superpowers/specs/2026-12-03-real-project-hardening-design.md)
- [0.2.1 real-project hardening plan](../../../../docs/superpowers/plans/2026-12-03-real-project-hardening.md)
- [DAB version contract](../bug-fix/2026-12-03-dab-version-contract.md)
- [Project gates](../../../../docs/user/gates.md)
