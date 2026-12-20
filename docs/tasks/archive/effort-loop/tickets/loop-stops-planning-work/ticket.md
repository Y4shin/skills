---
type: ticket
subtype: feature
title: Stop and point at Wayfinder when implementation discovers planning work
status: deprecated
workflow_state: done
blocked_by: []
size: s
---

## What to build

The loop stops and hands the effort back when a chain step reports planning work, naming Wayfinder as the place to settle it, instead of carrying on.

- The step that discovers planning work has a way to say so in its structured result (the tdd worker and the deviation reporter are the candidates; the architecture names which step carries it).
- The chain returns a named outcome for it, distinct from the uncertainty stop, and the command reports the stop with the Wayfinder pointer so the operator knows to open the planning phase.
- Nothing is improvised inside the implementation run: no ticket is created, no plan is written.
- `README.md`'s claim about this stop matches the code once it exists.

## Evidence

Finding 1 of `docs/tasks/effort-loop/review.md`: the spec stop list (`spec.md:48-49`) and story 14 (`spec.md:93-95`) require the stop; nothing in `src/loop` detects planning work or names Wayfinder.

## Implementation notes

The carrier is the TDD worker and the signal is a required `planning_work: string` on `TDD_FIELDS_SCHEMA` (`src/loop/steps.ts`), empty when the ticket needs none. `agents/loop-tdd-worker.md` was re-synced through `npm run agents:sync` and its prose tells the worker to report the planning work there and stop.
`ChainStepName` and `ChainOutcomeKind` gain `planning-work`; `runTicketChain` checks the field on the first TDD answer and after a recovered one, before the uncertainty check, and stops at `tdd` with `ticket <slug> needs planning work: <detail>; open the planning phase with /skill:wayfinder`. `report.ts` renders `chain: planning work <ticket> (<step>): <reason>` and the drive's non-ok chain path puts the reason in `report.refusal`.
The stop returns before verification, deviation, landing, and the failure toolbelt; the ticket tree stays untouched and the ticket stays ready. `README.md`'s stop list names the stop and the Wayfinder pointer.
Still stale in the architecture: ticket 3's fields contract omits `planning_work` and the "steps.ts was not edited after ticket 3" note, and ticket 4's outcome union predates both `scope-stop` and `planning-work`. Deferred to the end-of-effort reconcile.
