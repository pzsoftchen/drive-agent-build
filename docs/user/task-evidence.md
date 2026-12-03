English | [中文](task-evidence.zh.md)

# Task evidence

DAB v0.2.0 records evidence for one development task at a time. It is a control-plane recorder, not an agent runtime: the project provides a harness command, and DAB validates its events and independently records setup, diff, verification, scope and feature coverage.

## Commands

```bash
dab run --record --suite reference --task add-command
dab eval --suite reference
dab eval --suite reference --compare baseline
dab eval --suite reference --write-baseline
```

Both `dab run` and `dab eval` are project-scope only. A run creates detached task and verification worktrees under `.dab/runs/<run-id>/`, so the current working tree is not modified. The run directory is gitignored and retained for inspection.

`dab eval` reads the latest run for each task. It never falls back from a newer failed/incomplete run to an older successful run. `complete` requires a recorded run, independent verification passed, no scope violations, no protected changes and full feature coverage. `recorded` alone does not mean accepted.

The current `run.json` format version is 2. Older records fail with `eval.run-version-unsupported`; DAB does not auto-migrate them. Re-record the task with the current DAB version and do not hand-edit the version field. Old `.dab/runs` directories are local evidence; remove them only after preserving anything you need.

## Suite

Authored suites live at `evals/suites/<id>.yaml`. A task defines:

- a prompt, base ref and optional setup commands;
- a user-facing feature map with unique feature names, paths, verify references and evidence types;
- allowed and protected scope;
- at least one automated verify command;
- a timeout.

The suite and prompt are read from the task base; a declared harness entrypoint must also exist there. Verify runs in a clean verification worktree built from the base. Allowed, non-protected task changes are applied and staged first, then DAB records a tree checkpoint and stores its hash in the run environment fingerprint. Setup changes to tracked or unignored untracked files, including staged or committed changes, make the run incomplete. Protected tests, helpers, fixtures, snapshots and verification configuration stay at the base. Task changes outside `scope.allowed` or inside `scope.protected` are recorded but cannot produce a trusted `recorded` verification.

## Harness events

The harness writes JSONL to `DAB_EVENTS_FILE`. DAB validates:

- attempt start/end and unique attempt ids;
- tool activity and permission decisions;
- generation/verification budgets;
- interventions, evidence hashes and scope reports;
- run-internal revert/follow-up events.

Missing budget, revert or follow-up data is `unknown`, not zero. Raw prompts, tool inputs/outputs and model text are not stored by default. Captured stdout/stderr logs are bounded and truncation is marked. `events.jsonl` is limited to 1 MiB; oversized or unreadable event streams are validation failures. Evidence paths must stay inside the task worktree or run directory. Harness evidence must use `source: harness` and `trust: self-reported`; DAB appends independent verification evidence as `source: dab` and `trust: independent`. Harness-reported scope violations are merged into the report with `source: harness`; DAB-computed violations keep `source: dab`.

## Baseline and PR evidence

`evals/baselines/<suite>.json` is committed and compared by `--compare baseline`. `--write-baseline` only writes when every task is complete and never commits. `--compare` combined with `--write-baseline` requires an existing baseline.

The canonical derived source for future PR templates is `EvidenceReport`, built from `run.json`, events, evidence, verification logs and baseline data. It preserves the full feature map (`userPath`, expected evidence and per-feature coverage), setup changes and diagnostics, not only aggregate coverage. A future Markdown renderer must use this report rather than recomputing metrics. DAB does not create or edit pull requests.

## Reference suite and L3 status

`evals/suites/reference.yaml` in the DAB test fixture exercises the recorder and evaluator with three deterministic tasks and a reference harness. Those runs validate the contract only. The L3 evidence gate remains pending real harness runs on real repository tasks and human review; v0.2.0 does not claim L3 is passed.

## Related

- [Project gates](gates.md)
- [Claude Code integration](claude-code.md)
- [Architecture](../architecture.md)
- [Roadmap](../roadmap.md)
