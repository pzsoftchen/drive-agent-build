# Agent Note: CI evidence triggers and next actions

Status: implemented

English | [中文](2026-12-04-ci-evidence.zh.md)

## Problem

The `geoclar-java` and `geoclar-portal` pilots had CI workflows that referenced DAB, but some were only `workflow_dispatch` or omitted DAB entirely. `dab detect` treated a text reference as sufficient, so a project could report 33/33 while PR/push never ran the gate. Missing CI also had no next action in the checklist.

## Decision

- Parse GitHub workflow YAML and identify jobs/steps that reference `dab-check`, `@saydone/dab` or `dab detect`.
- A DAB workflow with only `workflow_dispatch`, `workflow_call`, `schedule`, `workflow_run` or another non-push/PR trigger reports `verification.ci-manual-only`; it is a warning and `--strict` fails.
- A DAB workflow whose YAML cannot be parsed reports `verification.ci-unparseable`; it is a warning and `--strict` fails.
- A missing DAB reference continues to report `verification.ci-missing`.
- These diagnostics provide the same next action: add `node scripts/dab-check.mjs --strict` to CI.
- `push`, `pull_request` and `merge_group` triggers pass.
- Non-GitHub CI providers remain provider-neutral and are accepted by reference; DAB does not generate CI files.

## Alternatives considered

**Treat any DAB text reference as wired.** Rejected: manual-only and missing-gate workflows produce false green evidence.

**Only warn and never fail strict.** Rejected: the gate exists to detect unreproducible CI evidence; a manual-only workflow is not automatic evidence.

**Generate a GitHub workflow.** Rejected: CI ownership remains with the project.

## Consequences

- Projects with manual-only CI get a visible warning and strict failure until they add an automatic trigger.
- Projects without DAB wiring get an actionable next action instead of an unexplained warning.
- Other CI providers keep the existing provider-neutral behavior.
- YAML parse failures are reported as `verification.ci-unparseable`, never silently accepted as automated.

## Verification

- Detect tests cover manual-only, schedule-only, unparseable, push, pull_request, merge_group, `.yaml` and missing CI.
- `nextActions` includes the CI repair action and checklist rows carry a next action.
- `pnpm test`, `pnpm typecheck`, `pnpm doc-sync`, `pnpm build` and `node scripts/dab-check.mjs --strict` pass.

## Related

- [0.2.1 real-project hardening spec](../../../../docs/superpowers/specs/2026-12-03-real-project-hardening-design.md)
- [0.2.1 real-project hardening plan](../../../../docs/superpowers/plans/2026-12-03-real-project-hardening.md)
- [Governance change integrity](2026-12-04-governance-integrity.md)
- [Project gates](../../../../docs/user/gates.md)
