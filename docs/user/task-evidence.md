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

`dab run` is project-scope only. It creates detached task and verification worktrees under `.dab/runs/<run-id>/`, so the current working tree is not modified. The run directory is gitignored and retained for inspection.

`dab eval` reads the latest run for each task. It never falls back from a newer failed/incomplete run to an older successful run. `complete` requires a recorded run, independent verification passed, no scope violations, no protected changes and full feature coverage. `recorded` alone does not mean accepted.

## Suite

Authored suites live at `evals/suites/<id>.yaml`. A task defines:

- a prompt, base ref and optional setup commands;
- a user-facing feature map with paths, verify references and evidence types;
- allowed and protected scope;
- at least one automated verify command;
- a timeout.

The suite, prompt and harness entrypoint must exist at the task base. Verify runs in a clean verification worktree built from the base; protected tests, helpers, fixtures, snapshots and verification configuration come from the base. Task changes outside `scope.allowed` or inside `scope.protected` are recorded but cannot produce a trusted `recorded` verification.

## Harness events

The harness writes JSONL to `DAB_EVENTS_FILE`. DAB validates:

- attempt start/end and unique attempt ids;
- tool activity and permission decisions;
- generation/verification budgets;
- interventions, evidence hashes and scope reports;
- run-internal revert/follow-up events.

Missing budget, revert or follow-up data is `unknown`, not zero. Raw prompts, tool inputs/outputs and model text are not stored by default. Evidence paths must stay inside the task worktree or run directory.

## Baseline and PR evidence

`evals/baselines/<suite>.json` is committed and compared by `--compare baseline`. `--write-baseline` only writes when every task is complete and never commits. `--compare` combined with `--write-baseline` requires an existing baseline.

The canonical derived source for future PR templates is `EvidenceReport`, built from `run.json`, events, evidence, verification logs and baseline data. A future Markdown renderer must use this report rather than recomputing metrics. DAB does not create or edit pull requests.

## Reference suite and L3 status

`evals/suites/reference.yaml` in the DAB test fixture exercises the recorder and evaluator with three deterministic tasks and a reference harness. Those runs validate the contract only. The L3 evidence gate remains pending real harness runs on real repository tasks and human review; v0.2.0 does not claim L3 is passed.

## Related

- [Project gates](gates.md)
- [Claude Code integration](claude-code.md)
- [Architecture](../architecture.md)
- [Roadmap](../roadmap.md)
