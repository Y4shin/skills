---
type: ticket
subtype: feature
title: Main-thread hand-off for every loop stop
status: stable
workflow_state: ready
blocked_by: []
size: m
---

## What to build

The handler sends a message to the main-thread agent only through the accepted
hand-back (`src/loop/handback.ts`), and only when the run reached
`accepted-for-archival` with `report.ok`. Every other ending goes through
`ctx.ui.notify` alone: the operator gets a warning, the model's context stays
empty, and the model cannot start on the failure until the operator pastes the
warning by hand. Compounding it, `chainLines` in `src/loop/report.ts` drops
`chain.findings` for a `refused` outcome, so a verification refusal is reported
as "verification refused" with no reason.

Add a stop hand-off beside the accepted hand-back, over the handler's existing
`sendMessage` and `appendEntry` seams. Whenever the handler ends without the
accepted hand-back in a live session (any refusal, including one derived before
the drive runs such as a preflight hold or an unresolved effort; any chain
failure such as the missing effort branch; a non-accepted end state; an
operator stop), it sends the main-thread agent a message with a triggered turn.
The message carries the rendered report, including the refusal reason and, for
a verification refusal, the verifier's findings, and one instruction: investigate
the cause and propose a fix to the operator, and change nothing (no code, no
branch, no loop rerun) until the operator gives explicit permission. The report
renders `chain.findings` for a verification refusal so the message and the
operator's warning both name why.

The accepted hand-back keeps its current shape and message. Print mode sends no
message: the report text stays the command output, as today. The escalation
ladder's own final hand-back, when it lands, refines the message for an
escalation stop; every other stop keeps this hand-off.

## Acceptance criteria

- [ ] Every ending that is not the accepted hand-back sends the main-thread agent a message with a triggered turn in a live session.
- [ ] The message carries the report text with the refusal reason, and the verifier's findings for a verification refusal.
- [ ] The message instructs the agent to investigate and propose a fix, and to change nothing without the operator's explicit permission.
- [ ] A refusal derived before the drive runs and a chain failure both trigger the stop hand-off.
- [ ] The accepted hand-back is unchanged, and print mode sends no message.
- [ ] The report renders `chain.findings` for a verification refusal.

## Blocked by

- None (can start immediately)
