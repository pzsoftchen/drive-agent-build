# Agent Note: Change gate base defaults

Status: implemented

English | [中文](2026-12-03-change-base-default.zh.md)

## Problem

`dab init` wrote `base: origin/main` into every generated gate starter. A local repository without an `origin/main` remote-tracking ref, an empty git repository or a non-git directory therefore received a change gate that immediately failed with `GATE change CONFIG` and exit `2`. The 2026-12-03 adoption baseline reproduced this across every local fixture.

## Decision

- Resolve the first starter's change base from actual git refs in this order: `origin/main`, `origin/master`, `origin/HEAD`, local `main`, local `master`, then `HEAD`.
- If the directory is not a git repository, has no commit, or has no resolvable candidate, write `change.mode: off` instead of an unresolvable base.
- Keep the authored `change.base` schema default as `origin/main` for backward compatibility; only the generated starter resolves and writes an explicit value.
- Never rewrite an existing authored `.agents/gates.yaml`; the change applies to first starters only.
- Treat missing git or a failed git probe as “no base”, not as an init failure. DAB must not require git to initialize.
- Add the resolver in `src/init/change-base.ts`; production callers pass its result to `planGateArtifacts` and `renderGateStarter`.

## Alternatives considered

**Keep `origin/main` and require projects to edit it.** Rejected: a fresh local repository gets a failing gate before the developer has any reason to know the base rule.

**Default the schema to `main`.** Rejected: local branch names vary, and `main` may not exist; `origin/main` remains correct for projects that have it.

**Treat an unresolvable default as a runtime SKIP.** Rejected: an explicitly configured missing base must stay `CONFIG`; only the generated default changes.

**Rewrite existing authored gate configs.** Rejected: authored `.agents/gates.yaml` is authoritative and must not be silently changed.

## Consequences

- New local git repositories use a real local base and the change gate can run.
- Non-git and empty repositories get an explicit `change.mode: off`; there is no change diff to evaluate.
- Projects with `origin/main` keep the existing remote base behavior.
- Existing generated or authored configs with a broken base are not migrated; they must be edited or regenerated deliberately.
- `resolveGateChangeBase` runs git in the project root; failures are converted to “no base” rather than thrown.

## Verification

- Focused tests cover local git without a remote, `origin/main`, empty git, non-git, `HEAD` fallback and init integration.
- `pnpm test`, `pnpm typecheck`, `pnpm doc-sync`, `pnpm build` and `node scripts/dab-check.mjs --strict` pass.
- A local smoke test confirms non-git init writes `change.mode: off` and the gate reports SKIP, while a local `main` repository writes `base: main` and the change gate runs instead of CONFIG.
- The 2026-12-03 adoption baseline is the reproduction record.

## Related

- [0.2.1 real-project hardening spec](../../../../docs/superpowers/specs/2026-12-03-real-project-hardening-design.md)
- [0.2.1 real-project hardening plan](../../../../docs/superpowers/plans/2026-12-03-real-project-hardening.md)
- [Adoption baseline](../../../../docs/superpowers/plans/2026-12-03-adoption-baseline.md)
- [Project gates](../../../../docs/user/gates.md)
