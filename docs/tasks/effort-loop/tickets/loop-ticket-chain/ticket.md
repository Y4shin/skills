---
type: ticket
subtype: feature
title: The loop works a ticket through its own chain and lands it
status: stable
workflow_state: ready
blocked_by:
- loop-command-and-state
- loop-structured-dispatch
size: l
---

## What to build

The command now works one ready implementation ticket through its own chain,
dispatched step by step by code, and lands it on the effort branch.

- The branch step: the ticket branch, the effort branch, and the merge flag come
  from the git profile brief; the loop creates and checks out the ticket branch
  off the effort branch before the first child (or dispatches directly when the
  profile requires no branch). The spawn guard stays the dispatch precondition.
- The local git operations module: branch create and checkout, merge and
  delete, push, and local tags created with `--no-sign` because the operator's
  configuration signs tags and the signing program hangs. A start tag is made
  when a ticket begins; tags are never pushed.
- The preconditions gate runs in code and keeps its own refusal path: a refusal
  re-resolves the ticket and rebuilds the request once, and a second refusal
  goes to the operator. The failure toolbelt never applies to a gate refusal.
- The state pointer is set to the ticket before the chain runs.
- The tdd step runs under the ticket's size-derived budget and stops on
  uncertainty: the uncertainty stop leaves its file behind, aborts the chain
  before verification, and hands the effort to the operator.
- Verification runs for every ticket; the deviation report runs for feature
  tickets only. A bug ticket runs the lean chain with no deviation report and
  its evidence in the ticket body.
- Verdict-gated steps are fail-closed: a stated refusal is never retried, and a
  missing verdict gets one retry.
- The land step merges the ticket branch into the effort branch and deletes the
  ticket branch. There is no separate landing branch.
- The failure toolbelt: diagnose from the step's output and the partial diff,
  split a non-atomic ticket through the ticket splitter, retry once with the
  timeout raised by 50 percent and extra context pointing at the failed step's
  output, and after two failed retries escalate to the operator. The loop never
  implements and never authors worker prose; child tasks carry identity and
  pointers only.
- The loop's own agent definitions for the chain arrive here, with structured
  outputs and no workflow tool in their allowlists. The existing verdict-marker
  agents that the deprecated skills use are untouched.
- The in-memory chain position lives in a module-level object and is never
  written to the tree.

## Acceptance criteria

- [ ] On a fixture effort with one ready feature ticket, the command runs the chain step by step and lands the ticket on the effort branch, with the ticket branch deleted.
- [ ] A bug ticket runs verification with no deviation report.
- [ ] The branch step creates and checks out the ticket branch from the profile brief, and a no-branch profile dispatches directly.
- [ ] The uncertainty stop aborts before verification and hands the effort back with the uncertainty file named.
- [ ] A gate refusal rebuilds once and then goes to the operator without the failure toolbelt.
- [ ] A worker failure retries once with the larger timeout and the failed output as context, and a second failure escalates; a non-atomic ticket splits through the ticket splitter.
- [ ] Local tags are created with `--no-sign` and never pushed.
- [ ] The chain's position is in memory only; the tree is unchanged by the position.

## Blocked by

- `loop-command-and-state`
- `loop-structured-dispatch`
