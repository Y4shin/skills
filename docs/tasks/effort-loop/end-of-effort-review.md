---
type: review
title: Review of effort-loop
pass: end-of-effort
---

Fixed point: `main` (`228461273f841a84cafa2e3640b44bb175f259e7`), three-dot diff
`git diff main...HEAD`: 81 files, +18491/-48.

Spec source: `docs/tasks/effort-loop/architecture.md`, `docs/tasks/effort-loop/spec.md`,
`docs/tasks/effort-loop/map.md`, and the nine ticket docs under
`docs/tasks/effort-loop/tickets/*/ticket.md`.

Standards sources: `AGENTS.md`, `CONTEXT.md`, `docs/testing.md`, plus the smell
baseline in `skills/engineering/code-review/smells.md`.

## Standards

- [hard violation] `CONTEXT.md:3-6` vs the loop docs and agents: the file
  declares itself "the ubiquitous language of the task-workflow package: the
  terms the skills, the shipped documentation, and the `tw_*` tools use", yet
  none of the loop's terms ("effort loop", "loop state", "ticket budget",
  "hand-back", "accepted for archival") were added, while `README.md:247`,
  `skills/engineering/README.md`, `docs/engineering/*`, and `agents/loop-*.md`
  now use them.
- [hard violation] `skills/engineering/implement-ticket/SKILL.md:3`,
  `skills/engineering/finalize-effort/SKILL.md:3`: both are labelled
  "**Deprecated.**" while staying in the promoted `engineering/` bucket and in
  `package.json`'s `pi.skills`, but `AGENTS.md:7` defines `deprecated/` as "no
  longer used" and `CONTEXT.md:182-184` says "A retired skill lives in
  deprecated." The repo now carries two meanings for its own bucket term.
- [judgement call] Duplicated Code: the node-id / `delegate` / `checkEnvelope`
  dispatch wrapper is copied four times (`src/loop/chain.ts:382`,
  `src/loop/closeout.ts:393`, `src/loop/effort-pass.ts:305`,
  `src/loop/review-loop.ts:417`) and inlined a fifth time at
  `src/loop/closeout.ts:678`.
- [judgement call] Duplicated Code: `messageOf` is byte-identical in
  `src/loop/chain.ts:191`, `src/loop/closeout.ts:302`,
  `src/loop/effort-pass.ts:170`, `src/loop/review-loop.ts:413`.
- [judgement call] Duplicated Code: each `agents/loop-*.md:7` inlines an
  `outputSchema` JSON literal that reproduces the generated `envelopeSchema()`
  (`src/loop/delegation.ts:596`), and six loop agents (`loop-tdd-worker` vs
  `tdd-worker`, `loop-slice-verifier` vs `slice-verifier`,
  `loop-deviation-reporter` vs `deviation-reporter`, `loop-land-worker` vs
  `land-worker`, `loop-coherence-refactorer` vs `coherence-refactorer`,
  `loop-test-runner` vs `test-runner`) shadow existing agent roles with
  near-identical prose.
- [judgement call] Primitive Obsession / repeated literals: the severity enum
  `"major" | "minor" | "nitpick"` is re-declared at `src/tools/effort.ts:153`,
  `src/loop/review-loop.ts:67`, `src/loop/steps.ts:30`, and again as
  `Type.Union` literals at `src/tools/effort.ts:666`.
- [judgement call] Divergent Change: `src/loop/command.ts` (959 lines) owns
  report derivation, five renderers, the command handler, ticket driving,
  closeout and review driving, tool activation, and the hand-back;
  `src/loop/closeout.ts` mixes CI-command detection, close-out, and level
  reconcile. Any loop behaviour change edits `command.ts`.
- [judgement call] Duplicated Code: `runLoopCommand` builds the same
  sixteen-field `LoopReport` literal three times on the refusal path
  (`src/loop/command.ts:231-247` inline for `describe`, `248-265` for the
  return, and the same shape again at `285-303`).

Standards worst issue: the loop ships a new vocabulary (`CONTEXT.md` was never extended) and reuses "deprecated" against its documented bucket meaning, so the repo's own standards files now contradict the shipped docs.

## Spec

- [missing] `spec.md:48-49` "The loop stops and hands the effort back to the
  operator at eight places: a ready human-owned ticket, planning work
  discovered mid-implementation, ..." and story 14 (`spec.md:93-95`): "stop
  when implementation discovers planning work, and to point me at Wayfinder".
  Nothing in `src/loop/chain.ts`, `src/loop/command.ts`, or `agents/loop-*.md`
  detects planning work or names Wayfinder; `ChainResult.outcome`
  (`chain.ts:85-100`) has no such stop. `README.md` still claims it.
- [missing] `spec.md:95-99` (story 15): "ask me with the uncertainty file's
  contents, record my resolution through `tw_resolve_uncertainty`, and resume
  with the resolution as context"; writer boundary `spec.md:277-280` lists
  `tw_resolve_uncertainty` among the code-called writers. `chain.ts:309-312`
  and `507-523` only return `stop("uncertainty")` naming the file: no ask, no
  `tw_resolve_uncertainty` call (it exists only in `src/tools/tickets.ts` and
  `src/disclosure.ts`), no resume.
- [missing] `spec.md:103-105` (story 17): "stop and ask when a TDD worker
  changed code or an API surface outside the architecture". `chain.ts:568-596`
  reads `out_of_scope` / `api_surface_changed` into `ChainResult`, then goes
  straight to the land step (`chain.ts:598-621`); the flags are never acted on.
- [wrong] `spec.md:210-213` "counting tickets created after the first review".
  `ticketsCreatedAfterFirstReview` (`src/core/loop-state.ts:359-368`) counts
  every ticket whose slug is absent from the first review's disposition
  targets. Before any review exists it returns 0, so the first review's created
  tickets never count (`review-loop.ts:730-734`), and later rounds count the
  effort's original pre-review tickets instead.
- [partial] `spec.md:333-336` "Two classes are informational by construction: a
  fix under `docs/tasks/` ... and a documentary finding whose subject is already
  true in code and tests." `mapTriage` (`src/loop/review-loop.ts:265-306`)
  enforces only the `docs/tasks/` regex and the nitpick rule; the documentary
  class is agent judgment.
- [partial] `spec.md:249-251` gate refusal "re-resolve and rebuild the request
  once, then hand a second refusal to the operator". `chain.ts:356-367` re-runs
  the identical `preflightAt` twice with no re-resolution and no rebuild.
- [scope creep] `tests/release-script.test.ts` carries an unrelated portability
  fix (`fileURLToPath`, pinned git identity) that no spec or ticket asks for.

Spec worst issue: three of the spec's explicit operator stops are absent (planning-work/Wayfinder, `tw_resolve_uncertainty` ask-resume, out-of-scope or API-surface change), the ticket budget counts the wrong set of tickets, and the README documents stops the code does not implement.
