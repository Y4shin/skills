---
type: deviation report
title: Deviation report for extract-phase-state
status: stable
---

## Deviation report: extract-phase-state

### API surface changes

- **Planned:** the architecture document's per-ticket contract names two exports:
  `phaseState(readable effort)` and `phaseThrough(effort, phase)`. The opener is
  expected to ask `phaseThrough` and nothing else, and `phaseState` is expected
  to carry per-phase position and the per-artifact rows **for the current phase**.
- **Actual:** the module exports more than the contract, and the two named
  functions take a facts object rather than an abstract "readable effort":
  `PHASES`, `phaseState(facts)`, `phaseThrough(facts, phase)`,
  `phaseHolds(facts, phase)` (the same answer as reason codes), and
  `undispositionedReviews(facts)`. `effortFacts(index, dir, archived?)` is the
  required constructor: callers pass a scan index and an effort directory, and
  the module builds the graph, architecture document and review list itself.
  `phaseHolds` exists because the opener must keep its refusal wording, and
  three of its refusals distinguish sub-states of one phase (no map vs flag
  unset; missing vs unstable architecture); `phaseThrough` is
  `phaseHolds(...).length === 0`. `phaseState` populates `done`/`total`,
  `inFlight` and `artifacts` for **every** phase, not only the current one.
- **Impact:** tickets 2, 3 and 4 must call `effortFacts(scanIndex, effortDir)`
  before either question, so the module's input is a scan index, not a path. That
  is compatible with the architecture's "read the artifact tree through the scan
  seam", but it is a wider surface than the contract states and a dependent ticket
  written literally against `phaseState(effort)` will not compile. Ticket 2's
  renderer may draw rows for a non-current phase (a superset the contract does not
  forbid); if it should draw only the current phase's rows, it must filter on
  `status === "current"` itself. `phaseHolds` is now part of the public surface and
  later tickets can rely on it, but nothing in the architecture document records it
  as such.

### Abstraction usage

- Used/was specified: mostly yes. The module reuses `effortGraphs` and
  `itemFinalizable` from `graph.ts`, the scan through the caller's `scanMemo`, and
  the done-ness rule already in the workflow. It deleted the gate file's private
  `graphForEffortDir`, `architectureDocIn` and `isBugOnly` and re-expressed them in
  the module, so no second phase rule exists. It does **not** use
  `directoryLeaf` or `parseArtifactFile`, which the architecture list of
  reusable artifact accessors names: it reads `graph.spec`/`graph.map` from the
  scan instead. That choice is what produces the wording deviation below.

### Out-of-scope changes

- `src/tools/effort.ts` is modified: `tw_archive_effort`'s undispositioned-findings
  check now calls `undispositionedReviews(effortFacts(...))` instead of filtering
  scan hits itself. The architecture document's "Modified" list names only the gate
  family, the extension entry and the disclosure registry, so this file is outside
  the planned edit set. The change is defensible: finalize-effort is a phase, and
  leaving the archive tool with its own copy would be the "second phase-completion
  rule" the architecture forbids. Refusal text and behaviour are unchanged; the
  message now maps `Artifact.path` instead of scan-hit paths.
- Deletions in `src/tools/gates.ts` beyond the moved checks: `directoryLeaf` and
  `ScanIndexLike` imports dropped, `requireTicketTarget` and `readyTicketsOrRetry`
  take a non-null `EffortGraph` (the caller now always has one from
  `effortFacts`), and the old `graph === null` fallbacks are gone.
- `docs/tasks/state.yaml` task pointer changed to `extract-phase-state`, which is
  workflow bookkeeping, not product code.

### Behaviour (wording) deviations inside the "move, not edit" boundary

- A `map.md` or `spec.md` that exists but does not parse as a readable artifact now
  produces the `no-map` / `no-spec` sentence ("the Wayfinder reconcile has not run"
  / "to-tickets consumes the settled specification") instead of the old "is not a
  readable artifact" sentence. The decision (refuse) and the legal-next hints are
  identical; the user-visible sentence differs and no test covered that branch.
- An effort directory containing no readable artifact at all now refuses
  `implement-ticket` with "no architecture document" rather than falling through to
  the target checks. Both refuse, but the sentence differs. No tool produces that
  tree: reaching implementation requires passing tickets-ready, which requires a
  spec.

### Ticket doc update needed?

yes: the ticket doc has no `## Implementation notes` section. Append one recording
(a) the module's actual export surface: `effortFacts`, `PHASES`, `phaseState`,
`phaseThrough`, `phaseHolds`, `undispositionedReviews`; (b) that `tw_archive_effort`
now reads the finalize-effort predicate from the module; (c) the two wording
branches above; (d) that a bare effort directory (no map) is the one state where the
module's intake answer and the opener's effort-gate answer part, because the effort
gate is the resolver and no tool creates that state; (e) that `phaseState` carries
rows and counts for every phase, a superset of the contract.

### User attention needed?

yes:
- The refusal wording changed for an unreadable `map.md`/`spec.md`, which is outside
  the "the same messages stay where they are" promise in the architecture's Risks
  section, even though the decision is unchanged.
- `src/tools/effort.ts` (the archive tool) was modified although the architecture's
  "Modified" list does not name it.
- The parity test cannot prove intake agreement for a bare directory, because the
  opener's `effort` gate is the resolver; that state is asserted explicitly rather
  than covered by agreement.
- Each `spec-ready` / `tickets-ready` open now runs a full artifact scan instead of a
  single-file read. The full suite is unchanged at 2.9s; a very large tree pays a
  scan per open.

### Verification run

- `npx vitest run tests/phase-state.test.ts tests/opener-gate.test.ts`: 90 passed.
- `npx vitest run`: 30 files, 1644 tests passed.
- `npx tsc --noEmit`: clean.
