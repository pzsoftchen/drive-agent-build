# Agent Note: Agent Notes guides win over generic docs globs

Status: implemented

English | [中文](2026-12-16-note-guides-change-gate-precedence.zh.md)

## Problem

The 0.2.3 dot-aware glob matcher lets generic docs patterns such as `**/README*` and `**/AGENTS.md` match hidden path segments. Because classification checked docs before notes, `.agents/notes/README.md`, `.agents/notes/AGENTS.md` and lifecycle guides were classified as docs instead of notes, producing wrong change-gate groups and check results.

## Decision

- Classify paths in order `ignore → tests → notes → docs → code → other`: tests win over all non-ignored groups, and notes win over generic docs globs.
- Apply the same order in `src/core/change-gate.ts` and the generated runner template in `src/init/gate-runner-template.ts`; regenerate `scripts/dab-check.mjs` through `dab normalize`.
- Extend the shared change-gate fixture with Agent Notes guide paths so core and generated-runner behavior are checked together.

## Alternatives considered

**Narrow the default docs globs.** Rejected: custom notes patterns and other docs/notes overlaps would still hit the precedence bug, while any-depth README and AGENTS globs are intended for normal documentation.

**Patch only the generated runner.** Rejected: core and generated runners would disagree, and the shared fixture would not be able to enforce one behavior.

## Consequences

- `.agents/notes/README.md`, `.agents/notes/AGENTS.md` and lifecycle guides classify as notes; ordinary README and AGENTS files remain docs.
- Projects with unmodified 0.2.3 generated runners receive the corrected runner through `dab normalize`; modified, unversioned or newer runners remain preserved with warnings.

## Verification

- Shared change-gate fixtures cover Agent Notes guides against generic docs globs and run against both core classification and generated runners.
- `pnpm test`, `pnpm typecheck`, `pnpm doc-sync` and `node scripts/dab-check.mjs --strict` pass.

## Related

- [Project gates](../../../../docs/user/gates.md)
- [G9 change gate](../architecture/2026-11-28-g9-change-gate.md)
- [Agent Notes lifecycle](../architecture/2026-12-16-agent-notes-lifecycle.md)
