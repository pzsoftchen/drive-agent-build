# Agent Note: Gate command and result model

Status: implemented

English | [中文](2026-12-03-gate-command-model.zh.md)

## Problem

A mobile project needs iOS and Android commands in the same gate dimension, but the gate schema accepted one command per dimension. The runner also collapsed check/advisory warnings into a final `PASS`, hiding the difference between a clean gate and a gate with non-enforced failures.

## Decision

- `code.commands.<dimension>.command` accepts a string, a non-empty string array, or `null`. Single-command and `xcodebuild` entries remain compatible.
- Arrays run in order and are never short-circuited by a failure. Each command keeps a stable name such as `test[0]`.
- `timeoutMs` is a total dimension budget. An exhausted budget reports `TIMEOUT` for the active command and `SKIP` with `timeout budget exhausted` for the rest.
- The runner exposes `PASS`, `WARN`, `FAIL`, `TIMEOUT`, `SKIP`, `CONFIG` and `ERROR`. `TIMEOUT` fails like `FAIL`; `CONFIG`/`ERROR` keep exit `2`.
- Human top-level results distinguish `PASS`, `PASS (warnings)`, `FAIL` and `SKIP`. JSON adds `status`, per-gate `mode`, `enforced` and `warnings`; `enforced` follows required-or-strict.
- A single command remains one result. An array produces one result per command; the top-level status aggregates them.

## Alternatives considered

**Keep one command and a project wrapper script.** Rejected: it hides which platform failed and forces every project to write an aggregator.

**Fail fast after the first array failure.** Rejected: seeing every platform's result is the reason to support arrays.

**Treat warnings as PASS.** Rejected: it makes a non-enforced failure look like a clean gate.

**Add a new gate command name per platform.** Rejected: command names are a closed dimension set; platform selection belongs to the project's commands.

## Consequences

- Multi-platform projects can configure both platforms in one dimension.
- Long arrays need a project-owned budget; `timeoutMs` is total, not per command.
- Existing single-command JSON gains additive fields; old fields remain.
- A check/advisory warning now produces `PASS (warnings)` and still exits `0` unless `--strict`.
- `CONFIG` and `ERROR` are never downgraded by mode.

## Verification

- Model tests cover arrays, empty arrays and non-positive timeouts.
- Runner tests cover all-command execution, stable names, timeout/skip behavior and top-level warning semantics.
- Detect tests report multi-command counts.
- `pnpm test`, `pnpm typecheck`, `pnpm doc-sync` and `node scripts/dab-check.mjs --strict` pass.

## Related

- [0.2.1 real-project hardening spec](../../../../docs/superpowers/specs/2026-12-03-real-project-hardening-design.md)
- [0.2.1 real-project hardening plan](../../../../docs/superpowers/plans/2026-12-03-real-project-hardening.md)
- [Governance ignore diagnostic](2026-12-03-governance-ignore-diagnostic.md)
- [Project gates](../../../../docs/user/gates.md)
