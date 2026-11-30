# Agent Note: G9 change gate hardening

Status: implemented

English | [中文](2026-11-30-g9-hardening.zh.md)

## Problem

G9 made `change` an optional gate, but 0.1.4 could still silently pass a `required` gate when changed paths did not match `paths.code`. A project using `backend/` or `apps/` therefore received `PASS (no code changes)` instead of evidence that its source change lacked tests or docs. The gate also excluded untracked files, and Git path quoting could hide special filenames in `other`.

DAB's own CI did not run the project runner, so the local and CI gate paths remained different and dogfood stayed at `27/28`.

## Decision

- Treat every unclassified path as a signal. `required` fails; `check` and `advisory` warn; `--strict` promotes a warning to failure. The message lists a bounded sample and points to `change.paths` or `change.ignore`.
- Include local untracked files with `git ls-files --others --exclude-standard -z`; `.gitignore` and `change.ignore` still win.
- Read committed, staged, unstaged and untracked paths with NUL separators. Remove the `core.quotePath=false` workaround.
- Normalize backslashes only on Windows; POSIX filenames keep literal backslashes. Human output escapes newline and control characters.
- Do not infer code roots from the scanner. Scanner source detection covers only a fixed directory set, so inference would still miss custom layouts and introduce snapshot drift.
- Do not default-ignore governance paths. `.github/**`, `**/package.json` and `.agents/gates.yaml` enter `other` unless a project explicitly classifies them. DAB's dogfood classifies them in `change.paths.code`.
- DAB CI runs `node scripts/dab-check.mjs --strict` with `DAB_BIN` pointing at the locally built binary; generated project CI remains outside the product.
- Keep the schema unchanged. The new behavior is in the generated runner and requires `dab normalize`; modified, newer and unversioned runners keep their old behavior.

## Alternatives considered

**Scanner-derived code roots.** Deferred: the scanner only knows fixed top-level names, still misses `backend/` and arbitrary layouts, and makes classification depend on scanner evolution.

**Treat all `other` paths as code.** Rejected: configuration and data changes would require tests/docs and produce noise that encourages disabling the gate.

**Only warn, never fail `required`.** Rejected: the false pass would remain, only with more output.

**Add a glob dependency for dotfile support.** Rejected: explicit paths and the unclassified guard already prevent silent passes; a dependency is not justified for this release.

**Continue excluding untracked files.** Rejected: a new local source file could pass until it was staged, which is the common local/CI divergence this release removes.

**Default-ignore governance files.** Rejected: a gate change, CI removal or test-script change could then be invisible to the gate. Projects should make that classification explicit.

## Consequences

- Existing `required` projects may fail on paths they previously ignored as `other`. The migration is explicit `paths`/`ignore`, not returning to advisory.
- Hidden paths are still not fully matched by dotfile globs; they enter `other` unless explicitly configured, so they cannot silently pass.
- A local run now sees untracked files. Projects must ignore temporary files through `.gitignore` or change `ignore`.
- DAB CI duplicates build/test/typecheck work because the runner is a real dogfood path. That cost is accepted in this release.
- A project can still set `change.mode: off` or remove the CI runner step. Branch protection and external audit are outside DAB.
- No new command, schema version or snapshot field is introduced.

## Verification

- `pnpm test`: 74 files / 1104 tests pass.
- `pnpm typecheck`: no errors.
- `pnpm doc-sync`: no issues.
- `pnpm build`: passes.
- `DAB_BIN="$PWD/dist/cli.js" node scripts/dab-check.mjs --strict`: passes with dogfood at `28/28`.
- `node dist/cli.js detect --strict`: passes.
- `node dist/cli.js normalize --dry-run`: no pending writes.

## Related

- [G9 change gate note](2026-11-28-g9-change-gate.md)
- [G9 hardening design](../../../../docs/superpowers/specs/2026-11-30-0.1.5-gate-hardening-design.md)
- [Project gates](../../../../docs/user/gates.md)
- [Architecture](../../../../docs/architecture.md)
