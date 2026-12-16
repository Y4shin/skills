---
type: deviation report
title: Deviation report for shared-status-helpers
status: stable
---

## Deviation report: shared-status-helpers

Diff reviewed: `git diff effort/workflow-visibility...HEAD` (3 commits, 10 files,
+117/-63).

### API surface changes

- **Planned:** one named `ArtifactRef { slug: string; type: string }` declared
  once, with `LiveLineArtifact` (`src/core/status-line.ts`), the inline shape in
  `src/live-line.ts` and the identity fields of `ArtifactRow`
  (`src/core/phase-state.ts`) referring to it. One `oneLine(text: unknown): string`
  helper placed where the existing pure text helpers live, called from five
  whitespace-collapse sites.
- **Actual:** `ArtifactRef` is declared once in `src/core/phase-state.ts`;
  `ArtifactRow extends ArtifactRef` with `path`, `done` and `workflowState` left
  in place; `LiveState.position.inFlight` in `src/live-line.ts` is typed
  `ArtifactRef | null`; `src/core/status-line.ts` keeps its public name as
  `export type LiveLineArtifact = ArtifactRef` rather than a second declaration.
  `oneLine(value: unknown): string` (parameter named `value`, not `text`, to match
  `shape.ts`'s existing `text(value)`) lives in `src/core/shape.ts` beside `text()`
  and has five call sites: `src/status-note.ts:33`, `src/subagent-client.ts:78`,
  `src/core/changesets.ts:261` and `:709`, `src/tools/effort.ts:162`. Two private
  helpers were deleted in favour of it (`changesets.ts`'s `oneLine(error)` and
  `subagent-client.ts`'s `oneLine(value)`), and `normalizeStatusNote` lost its
  `typeof` guard because the shared helper screens non-strings to `""` itself.
- **Impact:** additive and structural only, so no consumer breaks. Anything that
  needs the in-flight shape should now import `ArtifactRef` from the pure
  `src/core/phase-state.ts`, not re-export it from the composition module; a type
  alias (`LiveLineArtifact`) is still usable in `extends` and assignments, but it
  can no longer be declaration-merged. `ArtifactRef` is a new export of
  `phase-state.ts`. No dependent tickets remain in this effort; the contract that
  outlives it is "no fourth declaration of a slug-and-type pair".

Two remainders the contract did not require and did not get:

- `src/live-line.ts:85` still projects the row explicitly,
  `{ slug: row.inFlight.slug, type: row.inFlight.type }`, instead of passing
  `row.inFlight` (which now satisfies `ArtifactRef` structurally). No second
  declaration, but one hand-written projection survives.
- `src/core/changesets.ts` still spells the error-message extraction twice
  (`(e as Error).message` at `readPending`, `(e as Error)?.message ?? String(e)`
  at the plan-failed refusal) with `oneLine` applied to each result, because the
  shared helper takes a value, not an error.

### Abstraction usage

- Used/was specified: yes. Both extractions stand on existing abstractions and
  invent nothing new: `oneLine` sits in the module that already owns `text()`
  instead of a new module for one function (the ticket's explicit preference), and
  `ArtifactRef` is a shape widening in the pure core module every phase question
  already reads from. `ArtifactRow` extends rather than restates.

### Out-of-scope changes

- `tests/skills.test.ts`'s `shape-docstring-truth` suite was rewritten: the
  importer list now pins the six importers exactly (`toEqual`, still exact, not
  relaxed), the separate "no tool family imports the guards" emptiness assertion
  and the "docstring does not claim families read through this module" negative
  assertion were removed, and the docstring is now required to name `oneLine`,
  `single-line`, `hand-rolled` and `whitespace collapse`. `src/core/shape.ts`'s
  module docstring was rewritten accordingly: the module's charter widened from
  "the two shape guards" to guards plus one behaviour helper. This is in scope for
  the ticket's outcome but outside its stated acceptance criterion, which asked
  for the suite to pass **unchanged**; the assertions moved with the documented
  structure instead of being loosened.
- Benign behaviour widening in one unreachable-in-practice branch: at
  `changesets.ts:261` a thrown non-`Error` value (or one without a `message`)
  now yields `""` where the old `(e as Error).message.replace(...)` would have
  thrown from inside the `catch`. No test covers it and no rendered refusal can
  differ for a real changesets error.
- Deliberately left alone, and recorded by the implementer:
  `src/core/status-line.ts:69` still carries a non-trimming
  `.replace(/\s+/g, " ")`. It lacks `.trim()`, so it is not one of the five
  collapse sites the ticket names, and it is the composition's own segment
  cleanup rather than duplicated logic.

### Ticket doc update needed?

Yes. Append to `## Implementation notes`:

- `ArtifactRef` landed in `src/core/phase-state.ts`; `LiveLineArtifact` survives
  as `type LiveLineArtifact = ArtifactRef` in `src/core/status-line.ts` so no
  public name is lost.
- `oneLine(value: unknown)` landed in `src/core/shape.ts` beside `text()`;
  parameter named `value`, non-strings read as `""`. Five call sites, two private
  helpers deleted.
- `tests/skills.test.ts`'s `shape-docstring-truth` pins and the `shape.ts`
  docstring were rewritten to the new structure (no assertion loosened; the
  importer list is still `toEqual`). `tests/shape.test.ts` is new (5 tests).
- `src/live-line.ts:85` keeps an explicit slug/type projection; `status-line.ts:69`'s
  non-trimming collapse was deliberately left out of the five.

### User attention needed?

Yes, low severity. Nothing user-visible changed: the rendered line, the block,
and every refusal read the same, and the whole suite is green (36 files, 1750
tests, verified on this checkout). The thing to know is that the ticket's "suite
passes unchanged" wording was not literally satisfiable: the spec put `oneLine`
in `shape.ts`, whose structural tests pinned the exact absence of such consumers,
so a structural test docstring and pins had to move with it. If the shape module's
new charter ("guards and the one-line helper") is not what you want that module to
become, that is a decision worth making now rather than at the next consumer.
