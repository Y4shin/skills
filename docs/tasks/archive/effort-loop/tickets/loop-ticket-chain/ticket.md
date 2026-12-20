---
type: ticket
subtype: feature
title: The loop works a ticket through its own chain and lands it
status: deprecated
workflow_state: done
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

## Implementation notes

Landed `src/loop/git.ts`, the code-owned chain in `src/loop/chain.ts`, the command wiring and in-memory chain position in `src/loop/command.ts`, and the four loop chain agent definitions (`agents/loop-tdd-worker.md`, `agents/loop-slice-verifier.md`, `agents/loop-deviation-reporter.md`, `agents/loop-land-worker.md`), with 40 tests in `tests/loop-git.test.ts`, `tests/loop-chain.test.ts`, and `tests/loop-agents.test.ts`.

Contracts later tickets must honour:

- `runTicketChain(deps, input)` takes `{ cwd, events, git, ownerRunId?, onPosition? }` and `{ effort, ticket, subtype, size, brief, budgetMs, extraContext? }`, where `brief` carries `{ ticketBranch, effortBranch, mergeFlag, pushPolicy }` from the git profile. `ChainResult.outcome` is `landed | uncertainty | gate-refusal | refused | split | escalated | failed`.
- `ticketBudgetMs` maps s/m/l/xl to 15/30/45/60 minutes (absent or unknown is m); `RETRY_TIMEOUT_FACTOR` is 1.5.
- Non-atomic is mechanical: two or more `## Acceptance criteria` items splits on the first failure of the tdd, deviation, or land step (one sub-ticket per criterion through `tw_split_ticket`, size one step smaller, `blocked_by` chained); zero or one criterion retries once at 1.5x with the failed step's node id and detail in `context`, then escalates with the fixed question. `splitSeedsFor` is the seam to replace for a real split diagnosis.
- The verify step never uses the toolbelt: a timeout counts as a missing marker, retries once at the same timeout, then stops as `failed` at step `verify`.
- Every tag command runs through `LoopGit` with `--no-sign` (create, list, delete); `push(branch)` runs `git push origin <branch>` and never carries tags. `LoopGit.merge` and `deleteBranch` are exported and unit-tested but the chain merges through the `loop-land-worker` child and validates its `merged` and `branch_deleted` booleans when the profile requires a branch.
- `LoopCommandDeps.events` and `LoopCommandDeps.git` are optional; the chain runs only when both are injected, and the report carries `chain`, with `ok = false` and a filled `refusal` when the chain did not land.
- `createLoopCommandHandler` calls `resetDelegationNodeIds()` at the top of each invocation; a direct `runTicketChain` caller must reset them per handler run.
- The chain position is `currentChainPosition(): { run, ticket, step, refs } | null`, a module-level object; `onPosition` fires only on success paths, so a branch-step failure leaves `step: "start"`.
- Loop agent frontmatter `outputSchema` must stay key-for-key equal to `envelopeSchema(<step fields schema>)` from `src/loop/steps.ts` (pinned by `tests/loop-agents.test.ts`); allowlists hold built-in tools only, no `tw_*`, no telemetry.
- Branch creation and the start tag are not idempotent (`git branch` and `git tag` exit 128 when the ref exists), so a resumed in-progress ticket stops at step `branch`.
- `chainBriefFor` is module-private in `command.ts`; ticket 5 must resolve the push policy and effort branch itself or export it.
- The spawn guard rides the `tool_call` hook and does not see the loop's delegation-bus dispatches, so the chain's branch step is the only branch enforcement on that path.
- `src/pi.ts` still carries the comment calling the loop command read-only; it is stale after this ticket.
