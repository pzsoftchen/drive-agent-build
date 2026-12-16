# Agent Note: Same-change gate

Status: implemented

English | [中文](2026-11-28-g9-change-gate.zh.md)

## Problem

G1 gave a project a stable gate runner, but the runner could not see what a change touched. An agent could change source code without adding a test, documentation or a decision note and every gate still passed. The missing capability was observability, not code correctness: G9 had to make "this code change came with the matching tests and docs" visible, configurable and portable.

## Decision

- G9 extends G1 instead of replacing it: the same authored `.agents/gates.yaml`, stable `scripts/dab-check.mjs`, generated snapshot, detect `Verification` group and managed update rules. It adds no `dab` command and no generated CI file.
- `change` is an optional fourth gate dimension. Absent `change` means off. When the section is present, `mode` is required, `checks` defaults to `[tests, docs]`, `base` defaults to `origin/main`, and `notes` is opt-in. The generated starter writes an advisory section, but normalize never rewrites an existing config.
- Path groups default to static conservative globs: `code` covers `src/**`, `app/**`, `lib/**`, `packages/**`, `cmd/**` and `server/**`; `tests` uses any-depth `**/test/**`, `**/tests/**`, `**/__tests__/**` and `**/androidTest/**` plus `**/*.test.*` and `**/*.spec.*`; `docs` uses `**/docs/**`, `**/README*`, `**/CHANGELOG*`, `**/AGENTS.md` and `**/CONTRIBUTING*`; `notes` covers `.agents/notes/**`; and the default ignore covers `**/dist/**`, `**/build/**` and `**/node_modules/**` at any depth while keeping `.claude/**`, generated gate files, managed skills and lockfiles root-anchored. Nested monorepo, Android `androidTest` and `src/docs` paths are therefore not misclassified as code. Explicit groups override field by field, and an explicit `ignore` replaces the default ignore list; the replacement must be non-empty, so `ignore: []` is rejected. The implementation does not use scanner source directories, so an unusual layout must configure `paths.code`.
- Classification applies ignore, then tests, notes, docs, code and other. Tests win over notes, docs and code, so `src/foo.test.ts` is a test. Notes win over generic docs globs and a broad code glob, so `.agents/notes/README.md`, `.agents/notes/AGENTS.md` and `.agents/notes/**` remain notes and are not source.
- The runner collects committed paths from `git diff --name-only --diff-filter=ACMR --relative <merge-base>...HEAD`, staged paths and unstaged paths, then deduplicates and sorts. Deletions are excluded and renames use the new path. Git is read-only: no fetch, no network and no worktree writes.
- Untracked files are excluded. An added file must be staged or committed before the gate can classify it; this is a deliberate limit of the three read-only diffs and is documented in the user guide.
- No code change produces one aggregated `PASS` with `no code changes; change checks skipped`; it does not produce a SKIP row per check. With code changes, one row passes when every configured check has a matching path; otherwise it emits one `WARN`, or `FAIL` under required, listing the missing groups.
- Exit behavior follows G1: advisory and check warnings exit `0` without `--strict` and `1` with it; required failures exit `1`; an unresolvable base, invalid snapshot or git error is `CONFIG` and exits `2` regardless of mode. `mode: off` is the only waiver and does not run git.
- `DAB_CHANGE_BASE` overrides `base` for local and CI use. `dab detect` reports only the resolved mode, checks and base and never runs `git diff`; the runner is the only place the diff executes.
- Old configs and snapshots without `change` remain valid and report `SKIP`. Normalize compiles `change` into the snapshot only when authored, and the snapshot hash covers the resolved section.
- CI users must provide history: GitHub Actions needs `fetch-depth: 0`, and other providers set `DAB_CHANGE_BASE` or `change.base`. A missing base is never a silent pass.

## Alternatives considered

**Hard-require tests and docs for every code change.** Rejected: path rules prove only that a file did not change, not that it should have. Config, generators, refactors and experiments would produce false blocks. Advisory first keeps the signal credible, and `required` is an explicit project choice.

**Rely on a PR checklist only.** Rejected as the only mechanism: a checklist does not run, cannot fail locally or in CI and leaves no runner evidence. It can complement the gate.

**Add a `dab change` command.** Rejected: G1's contract is one project-local runner and no new command. A separate command would duplicate binary resolution, CI wiring and exit semantics.

**Implement only for GitHub Actions.** Rejected: DAB avoids binding to one CI provider. Read-only git diff plus `DAB_CHANGE_BASE` works on any provider and locally.

**Use AST or semantic analysis to decide whether tests or docs are needed.** Rejected: language-specific, unreliable and outside the path-evidence scope. G9 reports evidence, not intent or code quality.

## Consequences

- Advisory is the starter default because the path model can produce false positives. A project that wants a hard same-change rule opts into `required`.
- A missing or unreadable base is loud `CONFIG` and exit `2`, never a silent pass. CI must fetch enough history or override the base.
- Local runs include staged and unstaged changes, so a dirty working tree can warn before commit. CI sees committed branch changes relative to the base.
- Untracked files are invisible until staged or committed. Users must `git add` a new file before expecting the gate to classify it.
- Default code paths are static rather than scanner-derived. Projects with `backend/`, `apps/` or other layouts extend `paths.code`; otherwise their source changes are classified as `other` and can false-PASS with `no code changes`. Misclassification is not warning-only: an incorrectly matched docs, tests or generated path becomes code and can false-FAIL a `required` gate, while `.agents/notes/**` precedence and `ignore` always win. Default tests, docs and ignore globs are any-depth so nested `packages/foo/docs`, `packages/foo/test`, `packages/foo/dist`, `app/src/androidTest` and `src/docs` stay in their intended groups.
- Globs do not match dotfiles or hidden path segments, and Git can C-style quote exotic file names even with `core.quotePath=false`; both cases fall into `other` unless configured explicitly.
- Old configs and snapshots stay valid, so adoption is add-only. Modified, unversioned and newer generated artifacts remain preserved as before, so a stale runner must be normalized before the change dimension runs.
- DAB dogfoods an advisory change gate with tests and docs checks. The G9 branch passes because Tasks 1-4 added tests and Task 5 adds docs.
- G1 remains the execution foundation: source stays the fixed first gate, and the change dimension is additive. G9 does not change the release version, tag or CI generation.

## Verification

- `pnpm test`: 74 test files, 1072 tests pass, including `test/e2e/change-gate.test.ts`. The change-gate runner and e2e suites declare an explicit 60s timeout because they initialize real git repositories; this keeps them stable on loaded CI hosts without changing the behavior under test.
- `pnpm typecheck`: no errors.
- `pnpm doc-sync`: pairing, links, wrap, budgets and Agent Note checks pass.
- `pnpm build`: TypeScript compiles.
- `node scripts/dab-check.mjs --strict`: exit `0`; source, tests, typecheck and build pass, docs reports `SKIP`, and change reports `PASS` because the branch includes tests and docs.
- `node dist/cli.js detect --strict`: exit `0`; the change row reports `advisory; tests,docs; base origin/main`.
- `node dist/cli.js normalize --dry-run`: no pending writes.
- The e2e test calls the `initializeProject` and `normalizeProject` implementation functions, then runs the generated runner in a real git repository (not the compiled CLI): code-only advisory is `WARN`, code with a test is `PASS`, required without a test is `FAIL` with exit `1`, a missing base is `CONFIG` with exit `2`, and a snapshot without `change` is `SKIP`.
- `git diff --check`: clean.

## Related

- [Architecture](../../../../docs/architecture.md)
- [Project gates](../../../../docs/user/gates.md)
- [CLI](../../../../docs/user/cli.md)
- [G9 Change gate design](../../../../docs/superpowers/specs/2026-11-27-g9-change-gate-design.md)
- [G1 project gates note](2026-11-25-g1-gates.md)
