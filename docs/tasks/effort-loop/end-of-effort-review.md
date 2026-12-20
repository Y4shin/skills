---
type: review
title: Advisory whole-effort review of effort-loop
pass: end-of-effort
---

Advisory whole-effort review over `git diff main...HEAD` (fixed point `main`, 134 files, +23922/-177), run as two read-only axes in parallel. Spec source: `docs/tasks/effort-loop/architecture.md`, `spec.md`, `map.md`, and the 23 ticket docs.

## Standards

Clean passes: no em dash in any added line; the bucket, manifest, and docs-page rules hold; the four-section docs-page test was tightened rather than relaxed.

1. **Duplicated test fixture.** `tempDir`, `runGit`, `gitRunner`, `makeRepo`, `isolatedSettings` are pasted near-verbatim across five loop test files (`tests/loop-chain.test.ts`, `loop-closeout`, `loop-effort-pass`, `loop-review-loop`, `loop-handback`), and `tempDir` again in three more. `docs/testing.md` sanctions shared helpers under `tests/lib/`.
2. **Hand-rolled truncation.** `src/loop/closeout.ts` (`excerpt`) and `src/loop/chain.ts` (`criterion.slice(0, 117)}...`) cut strings by hand while `src/core/shape.ts` documents `cutTo` and `ELLIPSIS` as the one bounded cut; `closeout.ts` never imports `shape.js`, so the docstring invariant is false.
3. **Deprecated-but-promoted skill state.** `README.md`, both `SKILL.md` descriptions, and `tests/deprecation-docs.test.ts` pin a deprecated skill inside a promoted bucket, but `CONTEXT.md` and `AGENTS.md` only describe the `deprecated` bucket; the rule lives only in the test.
4. **README contradiction.** `README.md` names `implement-ticket` and `finalize-effort` the deprecated fallback while the numbered steps below still read as the canonical route.
5. **Stray prose in an agent definition.** `agents/loop-tdd-worker.md` says "Your divergence output is the envelope's `changed_paths` and `test_files` fields", copy-paste residue from the deviation-reporter pair.
6. **Suite-wide timeout.** `vitest.config.ts` raises `testTimeout` to 30s for the whole suite to serve the loop tests.

## Spec

Missing or partial:

1. **No docs page for `/effort-loop`.** The spec says the command is documented in the README and docs page; only `README.md` and `docs/engineering/task-workflow-overview.md` mention it, and no test pins a page. The effort's earlier review dispositioned this informational.
2. **Local tags are written but never read.** `listTags` has one production call site, deleting the tags at acceptance; resume decides from `workflow_state` alone, so story 23's mechanical read is absent.
3. **The operator stop has no production trigger.** `src/loop/command.ts` wires `stop: ctx.signal`, which is undefined when a slash command runs; cancellation is reachable only through an injected `AbortSignal` in tests.

Implemented differently:

4. **Documentary informational findings block acceptance.** The spec's second by-construction informational class ("already true in code and tests") has no code-recognisable form, so `mapTriage` marks any above-nitpick informational outside `docs/tasks/` as `waived` and `runReviewLoop` stops to the operator. Fail-closed, but that class can never reach acceptance.

Scope creep (no ticket or spec line asks for these): edits to `tests/release-script.test.ts`'s fixture, the new root `vitest.config.ts`, and the `docs/testing.md` Vite-SSR-loader note.

Worst per axis: Standards, the duplicated ~120-line fixture harness across five loop test files; Spec, the operator stop the spec and story 34 promise is inert in a live session.
