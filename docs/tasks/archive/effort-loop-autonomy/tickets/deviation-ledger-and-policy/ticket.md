---
type: ticket
subtype: feature
title: Deviation ledger, feasibility policy, and record-and-continue
status: deprecated
workflow_state: done
blocked_by:
- recovery-and-verifier-feedback
size: l
---

## What to build

Record architecture, specification, scope, and product deviations in a structured ledger and replace the hard scope stop with a feasibility-based record-and-continue policy.

Add the deviation journal row kind and its reader, writer, brief, and summary renderer, excluded from spend totals and resume selection. Extend the deviation and verifier judgments with structured spirit divergence, feasible fix, feasibility reason, and send-back guidance, and add the specification-deviation heading to the deviation report vocabulary and shared procedure. Run the deviation step for bug tickets as well as feature tickets. Remove the hard scope stop: a spirit contradiction alone is not an escalation; a clear contradiction with a certain in-scope fix is recorded and sent back to the implementation worker with guidance through the shared recovery allowance; bounded reworks without behaviour change such as adding exported API methods are feasible; heavy rework beyond architecture intent, near-complete rework of an out-of-scope module, or a missing feasible-fix justification records the deviation and climbs the ladder with the justification as failure evidence. Update the tests and documentation that pinned the scope stop.

## Acceptance criteria

- [ ] Deviation journal rows are written, read, briefed, and summarized; spend totals and resume selectors ignore them.
- [ ] The deviation reporter returns the structured feasibility judgment and the verifier can return the same optional judgment fields.
- [ ] The deviation report carries a specification-deviation section and the deviation step runs for both ticket subtypes.
- [ ] Record-and-continue replaces the hard scope stop, including feasible send-back through the shared recovery allowance and infeasible or unjustified climb with deviation evidence.
- [ ] The old scope-stop outcome, report text, and tests are removed or rewritten.
- [ ] Tests cover every policy branch, ledger exclusion, bug-ticket deviation, and the removed scope stop; docs and both typechecks pass.

## Blocked by

- `recovery-and-verifier-feedback`

## Implementation notes

Deviation ledger, feasibility policy, and record-and-continue landed: `src/loop/deviations.ts` owns the `deviation` journal row writer, reader, brief, summary renderer, and `deviationAction`, and `runAttempt` now runs the deviation step for both ticket subtypes and writes one `recorded`, `sent-back`, or `escalated` row before acting, replacing the hard scope stop and the `scope-stop` chain outcome (the coherence refactorer's own scope-stop verdict is untouched). The decision that mattered: `DEVIATION_CATEGORIES` is the single category vocabulary the `DEVIATION_FIELDS_SCHEMA` enum and `DeviationRow.categories` both use, with the journal importing the type type-only to keep the runtime import chain cycle-free, and absent verifier feasibility fields mean no spirit divergence. Consequences later tickets should know: a verifier-originated row records `categories: ["spec"]` and can name a report path the deviation step has not written, a send-back consumes the rung's shared `RecoveryAllowance` (`deviation-send-back`) and its guidance persists into later attempts, and a report heading is added once via `DEVIATION_SECTIONS` plus a `DEVIATION_PROCEDURE_TOKENS` entry and `npm run agents:sync`. docs/testing.md records the ledger and heading conventions.
