# DAB — Drive Agent as Builder

DAB turns `AGENTS.md` and `.agents/` into governed Claude Code configuration.
`.claude/` is generated; never edit it by hand.

## Project map

- `src/cli.ts`: command dispatch and exit codes.
- `src/commands/`: `init`, `detect`, `normalize`, `policy explain`.
- `src/model/`: authored source schemas and discovery.
- `src/model/scope.ts`: scope and source-root resolution.
- `src/model/facts.ts`: common fact discovery without provider overlays.
- `src/model/policy.ts`: common policy and Claude adapter policy loaders.
- `src/model/providers.ts`: fact applicability by declared providers.
- `src/model/gates.ts`: gate configuration schema, including the optional change gate.
- `src/core/gate-config.ts` and `src/core/gate-artifacts.ts`: gate config loading, snapshot canonicalization and hashing.
- `src/core/change-gate.ts`: change path classification, git diff collection and evaluation.
- `src/init/gate-templates.ts`, `src/init/gate-artifacts.ts` and `src/init/gate-runner-template.ts`: gate starter, generated artifact planning and stable runner with the change gate.
- `src/detect/verification.ts`: gate Verification checks.
- `src/core/skill-marker.ts`: managed skill marker parsing, insertion and body hashing.
- `src/adapter/types.ts`: target adapter contract.
- `src/adapter/claude-code/adapter.ts`: Claude target adapter.
- `src/adapter/claude-code/instructions.ts`: instruction artifact.
- `src/adapter/claude-code/`: policy compilation, projections and settings.
- `src/detect/`: drift checks.
- `src/init/`: repository scan and templates.
- `src/init/practice-notes.ts`: project Agent Notes scaffold, lifecycle guides and empty-directory markers.
- `src/model/agent-notes.ts`: shared Agent Note lifecycle, links and supersession validation.
- `src/model/agent-notes-archive.ts`: archive manifest, hashing and frozen verifier.
- `src/commands/notes.ts`: `dab notes verify` and `dab notes archive`.
- `src/init/skill-templates.ts`: canonical authoring-skill loader and renderer.
- `src/init/managed-skills.ts`: managed authoring-skill planning, update and apply-time revalidation.
- `skills/`: canonical authoring-skill templates published with the package.
- `src/docs/`: bilingual documentation gates.
- `docs/`: architecture, development and user documentation.
- `docs/superpowers/`: Chinese-only specs and plans for the superpowers workflow.
- `.agents/`: agents, skills, rules, policies, hooks and shared memory.

## Commands

- Install: `pnpm install`
- Build: `pnpm build`
- Test: `pnpm test`
- Typecheck: `pnpm typecheck`
- Docs gate: `pnpm doc-sync`
- Normalize generated config: `node dist/cli.js normalize`
- Detect drift: `node dist/cli.js detect`
- Project gates: `node scripts/dab-check.mjs --strict`

## Rules

1. `AGENTS.md` and `.agents/` are the only authored agent configuration. Never edit `.claude/` by hand.
2. Write a failing test before production code. Run the focused test, then the full suite.
3. Keep TypeScript ESM, Node `>=24.9`, and the public `dab` command stable.
4. Fail loud: no silent fallback, no silent permission widening, no deletion of unmanaged files.
5. Update English and Chinese documentation in the same change. The pairing record is part of the change. Chinese-only artifacts under `docs/superpowers/` are exempt unless explicitly requested.
6. Run `pnpm doc-sync` before committing documentation changes.
7. Record important decisions in `.agents/notes/` with alternatives, consequences and verification.
8. Use `feature-delivery` for scoped work and `doc-sync` when changing paired docs.
9. Use `dab-agents-writing` to keep root `AGENTS.md` project facts and commands evidence-backed.
10. When a review correction recurs, add or promote a project gate/check, or change the model so the mistake is hard to express; remove the old example the change replaces. Keep a prose rule only when neither is possible.
11. Use `dab-self-governance` for the detect, normalize and final gate loop.

## Documentation

- [Documentation guide](docs/AGENTS.md)
- [Why DAB exists](docs/concepts/why-dab.md)
- [Engineering discipline](docs/concepts/engineering-discipline.md)
- [Roadmap](docs/roadmap.md)
- [Architecture](docs/architecture.md)
- [Development](docs/development.md)
- [CLI](docs/user/cli.md)
- [Project gates](docs/user/gates.md)
- [Claude Code integration](docs/user/claude-code.md)
- [Agent self-governance](docs/user/agent-governance.md)
- [Superpowers docs](docs/superpowers/README.md)
- [Agent Note 0001](.agents/notes/implemented/architecture/2026-11-16-agents-source-tree.md)
- [Agent Note 0002](.agents/notes/implemented/architecture/2026-11-16-claude-md-compat-shim.md)
- [Agent Note 0003](.agents/notes/implemented/architecture/2026-11-23-practice-layer.md)
- [Agent Note 0004](.agents/notes/implemented/architecture/2026-11-24-managed-skills.md)
- [Agent Note 0005](.agents/notes/implemented/process/2026-11-24-route-and-discipline-docs.md)
- [Agent Note 0006](.agents/notes/implemented/architecture/2026-11-25-cross-agent-contract.md)
- [Agent Note 0007](.agents/notes/implemented/architecture/2026-11-25-g1-gates.md)
- [Agent Note 0008](.agents/notes/implemented/process/2026-11-27-bilingual-release-notes.md)
- [Agent Note 0009](.agents/notes/implemented/architecture/2026-11-28-g9-change-gate.md)
- [Agent Note 0010](.agents/notes/implemented/architecture/2026-11-30-agents-writing-skill.md)
- [Agent Note 0011](.agents/notes/implemented/architecture/2026-11-30-provider-scoped-facts.md)
- [Agent Note 0012](.agents/notes/implemented/architecture/2026-11-30-g9-hardening.md)
- [Agent Note 0013](.agents/notes/implemented/architecture/2026-11-30-superpowers-plugin.md)
- [Agent Note 0014](.agents/notes/implemented/architecture/2026-12-01-task-evidence.md)
- [Agent Note 0015](.agents/notes/implemented/architecture/2026-12-01-agent-self-governance.md)
- [Agent Note 0016](.agents/notes/implemented/process/2026-12-03-governance-wrapup.md)
- [Agent Note 0017](.agents/notes/implemented/bug-fix/2026-12-03-change-base-default.md)
- [Agent Note 0018](.agents/notes/implemented/bug-fix/2026-12-03-dab-version-contract.md)
- [Agent Note 0019](.agents/notes/implemented/architecture/2026-12-03-governance-ignore-diagnostic.md)
- [Agent Note 0020](.agents/notes/implemented/architecture/2026-12-03-adoption-source-tracking.md)
- [Agent Note 0021](.agents/notes/implemented/architecture/2026-12-03-gate-command-model.md)
- [Agent Note 0022](.agents/notes/implemented/architecture/2026-12-04-governance-integrity.md)
- [Agent Note 0023](.agents/notes/implemented/architecture/2026-12-04-ci-evidence.md)
- [Agent Note 0024](.agents/notes/implemented/architecture/2026-12-04-adoption-correctness.md)
- [Agent Note 0025](.agents/notes/implemented/architecture/2026-12-16-agent-notes-pack.md)
- [Agent Note 0026](.agents/notes/implemented/architecture/2026-12-16-agent-notes-lifecycle.md)
- [Agent Note 0027](.agents/notes/implemented/bug-fix/2026-12-16-note-guides-change-gate-precedence.md)
- [Agent Note 0028](.agents/notes/implemented/bug-fix/2026-12-28-starter-paths-and-runner-preflight.md)
