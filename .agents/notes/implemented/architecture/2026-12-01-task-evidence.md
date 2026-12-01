# Agent Note: Task evidence recorder and eval

Status: implemented

English | [中文](2026-12-01-task-evidence.zh.md)

## Problem

DAB could govern configuration and practice, but a single development task still had no reproducible evidence for what was attempted, how it was verified, how much it cost or whether the result stayed in scope. The L3 evidence gate required a recorder and evaluator before a real task run could be measured.

## Decision

- Keep DAB as a control plane. `dab run --record` starts a project-provided harness; DAB does not run a model or implement an agent loop.
- Define a versioned JSONL harness event contract for attempts, tools, permissions, budgets, interventions, evidence and run-internal revert/follow-up.
- Run each task in a detached `.dab/runs/<run-id>/worktree` and verify in a second clean `verify-worktree` created from the task base. Protected tests, helpers, fixtures, snapshots and verification configuration come from base.
- A task change under `scope.protected` makes verification `untrusted` and the run incomplete, even if a verify command exits zero. Empty protected scope is `unknown`, never `recorded`.
- Apply and stage allowed non-protected task changes before verify setup. Run setup in both worktrees; setup that changes tracked or unignored untracked files makes the run incomplete. Verify setup compares the checkpoint against both working tree and index, and the checkpoint tree hash is stored in the environment fingerprint. DAB never installs dependencies or fetches.
- Harness evidence is always `source: harness`, `trust: self-reported`; other combinations are validation failures. DAB appends independent verification evidence and merges harness-reported scope violations with `source: harness`.
- Record `declaredVerificationDepth` separately from `verificationStatus`; feature coverage uses only DAB-run automated verification, not harness self-report.
- Write `run.json` format version 2; older records fail with `eval.run-version-unsupported` and must be recorded again.
- `dab eval` selects the latest run per task regardless of status, never falls back to an older success, compares committed baselines, and writes baselines only when every task is complete.
- Keep `EvidenceReport` as the single derived source for future PR evidence rendering. DAB does not create or edit PRs.
- Reference tasks validate the contract; the L3 evidence gate remains pending real harness runs on real repository tasks.

## Alternatives considered

**Run the model inside DAB.** Rejected: DAB would become a harness and lose cross-harness neutrality.

**Trust harness stdout and self-reported verification.** Rejected: evidence must be independently checked for diff, verification and scope.

**Verify in the agent worktree.** Rejected: the agent could weaken tests, helpers, fixtures or verification configuration.

**Fall back to the latest successful run when the latest run failed.** Rejected: it would hide regression and current failures.

**Auto-write baselines and PR text.** Rejected: baseline updates need review, and PR integration is provider-specific.

## Consequences

- Projects must provide an event-emitting harness and authored suites; the reference harness is only a contract fixture.
- Missing budgets, revert or follow-up remain `unknown`; post-delivery outcomes are outside v0.2.0.
- Oversized event streams and duplicate baseline tasks are rejected rather than being silently treated as empty or last-wins.
- Protected test changes and setup mutations block `recorded`, which is intentionally strict.
- Real L3 evidence is still pending real task runs and human review.
- PR evidence remains a future renderer over `EvidenceReport`, not a second fact source.

## Verification

- `pnpm test`: includes event, suite, recorder, eval and reference suite tests.
- `pnpm typecheck`, `pnpm doc-sync`, strict Dogfood and `detect --strict` pass.
- The reference suite records three deterministic tasks and produces a complete baseline/eval report.
- The release does not claim the L3 evidence gate.

## Related

- [Task evidence design](../../../../docs/superpowers/specs/2026-11-30-v0.2.0-task-evidence-design.md)
- [Task evidence plan](../../../../docs/superpowers/plans/2026-11-30-v0.2.0-task-evidence.md)
- [Task evidence documentation](../../../../docs/user/task-evidence.md)
- [Roadmap](../../../../docs/roadmap.md)
