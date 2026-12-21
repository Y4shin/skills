---
type: deviation report
title: Deviation report for journal-driven-resume
status: stable
---

## Deviation report: journal-driven-resume

Reviewed at `ticket/journal-driven-resume` against
`effort/effort-loop-followup` (3 commits, 4 files, +414 / -3; 2 source files,
+42 / -2) against the architecture document's per-ticket contract 10
("Journal-driven resume"), the "Run journal and resume" section of the inlined
specification, the "Journal seam" entry of "Seams and their contracts", the
module layout's `src/loop/drive.ts` and `src/loop/report.ts` entries, and the
ticket's five acceptance criteria. `npx vitest run` is 2473 tests passing
across 68 files (7 of them new in `tests/loop-drive.test.ts`, 1 in
`tests/loop-report.test.ts`), `npx tsc --noEmit` and
`npx tsc -p tsconfig.test.json` are both clean.

The branch changes exactly what contract 10 says was left: the drive reads the
journal before the tree's selection and hands the starting rung to the chain.
The two halves (`unfinishedTicket`, `startingRung`) were consumed as shipped by
ticket 7; `TicketChainInput.rung` was consumed as shipped by ticket 9; neither
was reimplemented, and no new seam was invented.

### API surface changes

- **Planned (contract 10):** "Exports the resume decision (unfinished ticket,
  starting rung) used by the drive loop before its tree selection. The two
  halves already exist as `unfinishedTicket(effort, root?)` and
  `startingRung(effort, ticket, root?)` in `src/loop/journal.ts`; the drive
  wiring is what remains."
  - **Actual:** nothing new is exported. `src/loop/drive.ts` gains a private
    `journalResumeFor(root, effort, facts)` returning
    `{ ticket: Artifact; rung: number } | null`. It asks `unfinishedTicket`
    for the journal's unfinished ticket, looks it up over `allTickets(facts)`,
    and answers `null` when the tree no longer holds the ticket or
    `itemDone(ticket)` is true, then asks `startingRung` for the rung. The
    two halves stay the only exports, from `src/loop/journal.ts`, as contract 7
    defined them.
  - **Impact:** none on dependent tickets. The contract's own second sentence
    puts the resume decision in the journal module, and no later ticket names a
    drive-side export (ticket 16's documentation sync describes the behaviour,
    not a function). A future ticket that wanted to assert the decision in
    isolation would have to go through `driveEffort`, as the new tests do.

- **Planned (specification: "The report names the ticket and rung it resumed
  from"):** the report text names the resume. No field name, type or wording is
  specified anywhere in the architecture.
  - **Actual:** `src/loop/report.ts` exports a new `ResumeRecord`
    (`{ ticket: string; rung: number }`) and `LoopReport` gains
    `resume: ResumeRecord | null`, defaulted to `null` by `emptyReport`.
    `renderReport` pushes one line, `  resume: <ticket> at rung <rung>`, after
    the `next:` line and before the `preflight:` line, and only when `resume`
    is non-null, so a fresh selection renders the report byte for byte as
    before.
  - **Impact:** additive, and confined to the loop's own report type, which no
    pending ticket consumes. `emptyReport` keeps the field optional in
    practice by defaulting it, so the one hand-built `LoopReport` literal in
    `tests/loop-report.test.ts` was the only caller that needed the new field.
    A caller that wants to read the decision programmatically reads
    `report.resume`; the text shape (`resume: <slug> at rung <n>`) is not pinned
    by the architecture and would need pinning before anything parses it.

- **Planned (module layout, `src/loop/drive.ts`):** "Resume reads the journal
  before the tree's selection", and the chain's `TicketChainInput.rung` is the
  starting rung (contract 9, already shipped).
  - **Actual:** `workTickets` computes
    `const resumed = journalResumeFor(root, effort, facts)` and then
    `const ticket = resumed?.ticket ?? nextTicket(facts)`, so the journal wins
    over the tree's selection and the tree's selection still runs as the
    fallback. The rung is `resumed?.rung ?? startingRung(effort, ticket.slug,
    root)`, threaded through `runChainForTicket`'s new trailing `rung: number`
    parameter into `TicketChainInput.rung`. `DriveDeps`, `runChainForTicket`'s
    other arguments and `chainBriefFor` are untouched.
  - **Impact:** none. The chain's own rung handling (rung 1 to 2 budgets, the
    diagnostic rung, the redeploy rung, the rung start and end rows) is the
    escalation ladder's and needed no change.

### Abstraction usage

- Used, as specified: `unfinishedTicket` and `startingRung` from
  `src/loop/journal.ts`; `nextTicket` from `src/core/loop-state.ts` as the
  fallback selection; `allTickets` from `src/core/phase-state.ts` and
  `itemDone` from `src/core/graph.ts` for the "done in the tree is never
  resumed" rule; `TicketChainInput.rung` from `src/loop/chain.ts`. No second
  journal reader, no second dispatch identity, no re-derived tree state, and no
  new settings read: `readLoopSettings(...).ladder` and `ticketBudgetMs` in
  `runChainForTicket` are the ladder ticket's and are unchanged.

### Out-of-scope changes

- None on the branch. The commit set touches `src/loop/drive.ts`,
  `src/loop/report.ts`, `tests/loop-drive.test.ts` and
  `tests/loop-report.test.ts` only: no documentation, no agent preset, no skill
  prose, no new module.
- The working tree (not the branch) additionally carries
  `docs/tasks/state.yaml` with the `task:` pointer moved to
  `journal-driven-resume` and an untracked `prototypes/` directory. Both are the
  loop harness's own bookkeeping from the run, and neither is committed to
  `ticket/journal-driven-resume`.
- Documentation of the resume behaviour (the `resume:` report line, the rung
  restart and advance rules as the operator sees them) is left to ticket 16's
  documentation sync, as the architecture's module layout assigns it.

### Ticket doc update needed?

Yes. Append to `## Implementation notes`:

> Resume lands in `src/loop/drive.ts` as the private `journalResumeFor(root,
> effort, facts)`: `unfinishedTicket(effort, root)` names the ticket, the fact
> is looked up over `allTickets(facts)`, and a ticket the tree no longer holds
> or marks done (`itemDone`) drops the resume so `nextTicket` decides. The rung
> is `resumed?.rung ?? startingRung(effort, ticket.slug, root)`, so the
> "unterminated restarts, ended advances, no rows means rung 1" rule also
> applies to a ticket the tree selects, and it reaches the chain through
> `runChainForTicket`'s new trailing `rung` argument into
> `TicketChainInput.rung`. `src/loop/report.ts` adds `ResumeRecord` and
> `LoopReport.resume` (default `null` in `emptyReport`), rendered as
> `  resume: <ticket> at rung <rung>` between the `next:` and `preflight:`
> lines, and set only when the journal drove the selection or the rung exceeds
> 1. Tests: 7 in `tests/loop-drive.test.ts` (journal-first selection over an
> in-progress tree pick, unterminated rung 2 and rung 1 restarts with the full
> size or 1.5x budget asserted on the tdd dispatch timeout, ended rung
> advancing to rung 2, absent journal, the report line, and a done ticket never
> resumed) and 1 in `tests/loop-report.test.ts`.

### User attention needed?

No. The scope is the ticket's, no API surface named by the architecture differs,
and every acceptance criterion is covered by a test. Three forward notes for the
record, none blocking:

- The rung rule is applied to every selection, not only to the journal's
  unfinished ticket: a ticket the tree picks whose journal rows end in an ended
  rung starts at the next rung, and the report shows a `resume:` line whenever
  the rung is above 1. This follows the ticket's own wording ("an ended rung
  advances the next rung", "whatever the tree's selection would pick"), and it
  is what makes an escalated ticket continue its ladder on the next run.
- `src/loop/command.ts` still derives the pre-run report's `eligible` (the
  `next:` line) from `nextTicket(facts)`, so a run that resumes ticket `two`
  while the tree would pick `one` renders `next: one` until `workTickets` sets
  `report.eligible` to the worked ticket, and on a preflight refusal before the
  chain `resume` stays null and only the tree's pick is named.
- `report.resume` is written on the iteration that starts the resumed chain and
  is not overwritten by a later iteration on another ticket, so the final report
  keeps the resume that opened the run.
