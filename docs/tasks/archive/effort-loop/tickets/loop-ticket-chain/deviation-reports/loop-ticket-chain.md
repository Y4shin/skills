---
type: deviation report
title: Deviation report for loop-ticket-chain
status: stable
---

## Deviation report: loop-ticket-chain

### API surface changes

- **Planned:** `src/loop/git.ts` exports `tagName("started" | "complete", slug)`,
  `LOOP_TAG_PREFIX = "loop/ticket-"`, and a `LoopGit` built over the injected
  runner with `createBranch`, `checkout`, `merge`, `deleteBranch`, `push`,
  `createTag` (always `--no-sign`), `listTags`, and `deleteTags`; "it never runs
  `git tag` without `--no-sign`".
  - **Actual:** the eight methods as specified, built by
    `createLoopGit(run: GitRun): LoopGit` over the `LoopGit` interface, plus
    `LoopTagKind`, `MergeOptions`, and one method beyond the list: `diff()`
    (`git diff --stat`, read by the toolbelt's diagnosis). Argument shapes are
    fixed: `git branch <branch> <base>` (create without switching),
    `git checkout <branch>`, `git merge [flag] <branch> [-m msg]` (into the
    checked-out branch), `git branch -d <branch>`, `git push origin <branch>`,
    `git tag --no-sign <name>`, `git tag --no-sign --list <prefix>*`, and
    `git tag --no-sign -d <names...>` (a no-op for an empty list). `--no-sign`
    is passed on list and delete as well as create, so the invariant holds
    literally.
  - **Impact:** `merge` and `deleteBranch` are exported and unit-tested but
    never called by the chain (see the land step below); ticket 5's push step
    and completion tag go through `push` and `createTag`. `createBranch` and
    `createTag` are not idempotent: `git branch <name> <base>` and
    `git tag --no-sign <name>` both exit 128 when the ref already exists
    (verified against git 2.55 in a scratch repository), which matters on
    resume.

- **Planned:** `runTicketChain(deps, input)` where input carries "the effort,
  the ticket, the resolved brief (ticket branch, effort branch, merge flag,
  push policy), the size-derived budget, and optional extra context pointers",
  returning a status envelope; the module exports that function.
  - **Actual:** `runTicketChain(deps: TicketChainDeps, input: TicketChainInput)`
    with `TicketChainInput = { effort, ticket, subtype: "feature" | "bug", size,
    brief: ChainBrief, budgetMs, extraContext? }` and
    `ChainBrief = { ticketBranch, effortBranch, mergeFlag, pushPolicy }`, all
    `string | null`. Deps are `{ cwd, events, git, ownerRunId?, onPosition? }`.
    `ChainResult` is one flat object (`ok`, `outcome`, `ticket`, `step`, `refs`,
    `reason`) with optional outcome fields (`uncertainty_path`, `holds`,
    `attempts`, `findings`, `created`, `question`, `diagnosis`, `merged`,
    `branch_deleted`, `deviation`); `outcome` is `landed | uncertainty |
    gate-refusal | refused | split | escalated | failed`. Also exported:
    `ticketBudgetMs`, `TICKET_BUDGET_MINUTES` (s 15, m 30, l 45, xl 60 minutes;
    absent or unknown is m; the table the deprecated implement-ticket skill and
    the rule inventory already carry), `RETRY_TIMEOUT_FACTOR` (1.5),
    `escalationQuestion`, `acceptanceCriteriaOf`, `splitSeedsFor`, and the
    types. `runTicketChain` never throws: a git failure, a writer refusal, a
    malformed step, and every stop resolve to a `ChainResult`.
  - **Impact:** tickets 5 and 7 build a `ChainBrief` to call the chain.
    `pushPolicy` is carried through `ChainBrief` but the chain never reads it:
    the push belongs to the close-out, so ticket 5 must resolve the push policy
    again (and still never push tags).

- **Planned:** `src/loop/command.ts` runs the eligible ticket's chain in the
  handler, folds the outcome into the report, and keeps the in-memory chain
  position `{ run, ticket, step, refs }` in a module-level object never written
  to the tree.
  - **Actual:** as specified, behind two conditions: the chain runs only when
    `report.ok && report.state === "open-tickets" && report.eligible !== null`
    and both `deps.events` and `deps.git` are injected. `LoopCommandDeps` gains
    optional `events: DelegationEventBus` and `git: GitRun`; `LoopReport` gains
    `chain: ChainResult | null`, and a chain that does not land sets
    `report.ok = false` with `refusal` carrying the chain's reason and `text`
    re-rendered with a per-outcome chain line. `currentChainPosition()` returns
    a defensive copy; `chainRunCount` increments per handler run.
    `registerLoopCommand` takes
    `Pick<ExtensionAPI, "registerCommand"> & Partial<Pick<ExtensionAPI, "events" | "exec">>`
    and builds the git runner from `pi.exec("git", ...)`, throwing on a
    non-zero code. The handler calls `resetDelegationNodeIds()` at the top, per
    ticket 3's note.
  - **Impact:** ticket 8 extends this handler with the hand-back. Because of
    the seam-presence condition, a caller that injects only some seams gets a
    silent report-only run rather than a refusal to dispatch; production always
    supplies both (`pi.events` and `pi.exec` exist on the extension API). The
    position stays at `step: "start"` when the branch step fails, because
    `onPosition` fires only on success paths.

- **Planned (branch step, ticket doc criterion 3):** "the loop creates and
  checks out the ticket branch off the effort branch before the first child (or
  dispatches directly when the profile requires no branch)".
  - **Actual:** as specified for the fresh case, resolved from the profile alone
    through `ticketBrief` and `phaseBrief("implement-ticket")`; the flat
    profile's null branch dispatches directly and runs no `git` command at all.
    Two details. The effort branch comes from
    `phaseBrief("implement-ticket").branch`, falling back to `ticketBrief.base`
    compared against the literal sentinel string `"the effort branch"` from
    `src/core/git-profile.ts:343`; that comparison couples the loop to another
    module's private wording, and if the wording changes a sentinel would be
    handed to git as a branch name. And the branch step runs before the code
    gate, matching the contract's numbered order, so a gate refusal leaves the
    created branch and start tag behind.
  - **Impact:** tickets 5 and 7 must expect the checkout on the effort branch
    after a land, and a leftover ticket branch plus start tag after a gate
    refusal or any later stop. `chainBriefFor` is module-private in
    `command.ts`; ticket 5 needs the same brief (for the push and the completion
    tag) and must either export it or repeat the resolution.

- **Planned (land step):** "dispatches `loop-land-worker` to merge the ticket
  branch into the effort branch and delete it", with `merge` and `deleteBranch`
  in `src/loop/git.ts`.
  - **Actual:** the merge and the deletion are performed by the
    `loop-land-worker` child through bash (`git checkout <effort>`,
    `git merge <flag> <ticket> -m ...`, `git branch -d <ticket>`), as the
    contract's dispatch line says. The chain only validates the returned
    `merged`/`branch_deleted` booleans, fail-closed when the profile names a
    branch and accepting the report as-is when it names none.
    `LoopGit.merge` and `LoopGit.deleteBranch` are never called by `chain.ts`.
  - **Impact:** nothing in the loop's own code proves the merge happened: a
    child that reports `merged: true` without running the merge passes the
    gate. Ticket 5's completion tag and ticket 7's tag deletion read the
    repository, not the child's claim.

- **Planned (non-atomic split):** "split a non-atomic ticket through the ticket
  splitter" and "retry once with the timeout raised by 50 percent ... then
  escalate"; the architecture defines neither atomicity nor a diagnose agent
  for this ticket's agent list.
  - **Actual:** the code defines non-atomic mechanically: a ticket whose
    `## Acceptance criteria` section lists two or more items is non-atomic and
    splits on the first failure, with no retry; zero or one item is atomic and
    takes the retry path. `splitSeedsFor` creates one sub-ticket per criterion,
    slug `<ticket>-<n>`, title from the criterion text, size one step smaller
    (`xl` to `l` to `m` to `s`), `blocked_by` chained to the previous part, and
    body only `## What to build\n\n<criterion>`. The diagnosis is code:
    `step <nodeId> failed (<reason>): <detail>` plus `git diff --stat`.
  - **Impact:** for a ticket with two or more acceptance criteria (this ticket
    itself has eight) the retry path with the larger timeout is unreachable: the
    first failure splits instead. The split also fires for a `deviation` or
    `land` failure, so a ticket already implemented and verified can be
    deprecated and replaced by fresh sub-tickets when its merge fails. The
    sub-tickets drop the original's `## What to build` prose and
    `## Implementation notes`. The `splitSeedsFor` seam is where a later ticket
    would swap in a richer split plan.

- **Planned (verdict gate against the toolbelt):** "verification: a verdict
  marker (pass or refuse) plus findings; fail-closed on a missing marker with
  one retry, and a stated refusal is never retried automatically"; "A worker
  failure retries once with the larger timeout".
  - **Actual:** the verify step is entirely on the verdict gate. A `refuse`
    verdict, or a `blocked`/`cancelled` envelope, stops at once as `refused`. A
    missing or malformed marker, and a `timeout` or `error` transport failure,
    count as a missing marker: one re-dispatch at the same timeout (not 1.5x),
    then a second failure stops as `failed` with no toolbelt retry and no
    escalation question. The toolbelt covers `tdd`, `deviation`, and `land`.
  - **Impact:** a verification timeout never gets the larger timeout and never
    reaches the fixed escalation question; the command reports `failed` at step
    `verify`, which ticket 7 and 8's report path surfaces.

- **Planned (gate refusal):** "a refusal re-resolves the ticket and rebuilds the
  request once, and a second refusal goes to the operator".
  - **Actual:** there is no request to rebuild, because the gate is code with no
    child. The chain re-runs `preflightHolds` over a fresh `scanMemo` and fresh
    state read, at most twice, records `attempts` (2 on a persistent refusal),
    and stops as `gate-refusal` with the holds, never entering the toolbelt.
    Because the command's own preflight refuses first, the chain's gate is
    unreachable through `/effort-loop` (pinned by "the command refuses a refused
    ticket before any chain runs"); only a direct `runTicketChain` call
    exercises it.
  - **Impact:** criterion 5 is satisfied at the chain level; on the normal
    command path a refused ticket stops at the report before any branch, tag,
    or child.

- **Planned:** the four chain agent definitions (the ticket doc says "the three
  ticket agents" then lists four).
  - **Actual:** all four exist: `loop-tdd-worker`, `loop-slice-verifier`,
    `loop-deviation-reporter`, `loop-land-worker`. Frontmatter `outputSchema`
    carries `envelopeSchema(<step fields schema>)`, key for key with
    `src/loop/steps.ts`; allowlists hold built-ins only (`read`, `write`, `edit`,
    `bash`; no `tw_*` and no `submit_feedback`); `defaultContext: fresh`,
    `inheritProjectContext: true`, canonical workflow-failure sentence.
    `src/loop/steps.ts` was not touched: the chain composes through the existing
    composers and passes only allowlisted pointer names.
  - **Impact:** ticket 6's agents must match the same schema form. The
    deviation reporter writes
    `docs/tasks/<effort>/tickets/<slug>/deviation-reports/<slug>.md` itself
    through plain `write`, which is the path ticket 6 reads for its
    inconsistency list.

### Abstraction usage

- Used/was specified: yes, with two recorded gaps.
  - Reused: `ticketBrief` and `phaseBrief` for branch names and merge flag (no
    branch name written into the loop); `preflightHolds` and `loopRoot`;
    `findRoot`, `loadState`, `scanMemo`, `liveEffortDir`, `resolveEffort`;
    `delegationNodeId`, `delegate`, `checkEnvelope`; the `steps.ts` composers
    and field schemas; the named writers in process through `ticketTools()`
    (`tw_state_set`, `tw_split_ticket`); `oneLine` through the composers.
  - Not reused: the spawn guard. The architecture says "the spawn guard stays
    the dispatch precondition" and that node ids obey `KEY_SEPARATOR` "so
    `ticketFromKey` reads the ticket slug from the loop's step keys", but
    `spawnVerdict` is called only from `src/pi.ts`'s `tool_call` hook for
    `subagent` and `subagent_launch` tool calls
    (`src/core/spawn-guard.ts:77`). The loop dispatches on the `pi-subagents`
    event bus and makes no such tool call, so the guard never sees a loop step
    key and `ticketFromKey` is never handed one. The chain's branch step is the
    only branch enforcement, and it is fail-closed: a `git branch` or
    `git checkout` failure stops before the first dispatch. The checkout is
    guaranteed; the named guard is bypassed.
  - Duplicated: the uncertainty file path is rebuilt in `chain.ts` from the
    ticket slug (`docs/tasks/<effort>/tickets/<ticket>/.work/uncertainty.md`)
    rather than read through a shared helper; `tw_resolve_uncertainty` in
    `src/tools/tickets.ts:415` is the only other place that builds it.
    `chainBriefFor` calls both `ticketBrief` and `phaseBrief` and remaps them
    into `ChainBrief`. `LoopGit.diff()` is a new stat read, not an existing
    abstraction.
  - `runTicketChain` reads the ticket body through `scanMemo` (no file read) and
    checks the uncertainty file directly with `existsSync`, which is the host
    check the contract asks for.

### Out-of-scope changes

- None committed. The diff from `effort/effort-loop...HEAD` is exactly
  `src/loop/git.ts`, `src/loop/chain.ts`, `src/loop/command.ts`, the four
  `agents/loop-*.md` definitions, and `tests/loop-git.test.ts`,
  `tests/loop-chain.test.ts`, `tests/loop-agents.test.ts` (10 files, 2593
  insertions, 12 deletions).
- `src/pi.ts` was left untouched, which leaves one stale comment behind:
  `src/pi.ts:555-558` still says "The loop command is read-only in this slice
  ... it derives the tree, reports, and writes nothing". That is no longer true
  after this ticket; a one-line comment fix belongs to ticket 8 or 9.
- `src/loop/steps.ts`, the existing writers, the existing `agents/*.md`
  verdict-marker agents, and the deprecated skills are untouched, as required.
- The completion tag and the push step are absent by design: the architecture
  puts both in the close-out (ticket 5), so criterion 7 is met here for the
  start tag and for the tag-free push invariant.
- The working tree still carries the pre-existing unstaged
  `docs/tasks/state.yaml` change and the untracked `prototypes/` directory;
  this report leaves both untouched.

### Ticket doc update needed?

yes: append to `## Implementation notes`:

- `runTicketChain(deps, input)` takes `{ cwd, events, git, ownerRunId?,
  onPosition? }` and `{ effort, ticket, subtype, size, brief: ChainBrief,
  budgetMs, extraContext? }`, where `ChainBrief = { ticketBranch, effortBranch,
  mergeFlag, pushPolicy }` is all profile-sourced. `ChainResult` outcomes:
  `landed | uncertainty | gate-refusal | refused | split | escalated | failed`.
- `ticketBudgetMs`: s 15, m 30, l 45, xl 60 minutes, absent or unknown is m
  (the deprecated skill's table). `RETRY_TIMEOUT_FACTOR` is 1.5.
- Non-atomic is mechanical: two or more `## Acceptance criteria` items split on
  the first failure of the tdd, deviation, or land step; zero or one retries
  once at 1.5x with the failed step's node id and detail appended to `context`,
  then escalates with the fixed question. Split seeds: `<ticket>-<n>`, one size
  smaller, `blocked_by` chained, body only `## What to build`.
- The verify step never uses the toolbelt: a timeout counts as a missing
  marker, retries once at the same timeout, then stops as `failed` at step
  `verify`.
- The land merge and branch deletion are done by the `loop-land-worker` child
  through bash; the chain validates `merged` and `branch_deleted` only when the
  profile names a branch. `LoopGit.merge` and `deleteBranch` are exported and
  unit-tested but unused by the chain.
- The chain runs from the command only when `report.ok`, `state ===
  "open-tickets"`, an eligible ticket exists, and both `events` and `git` are
  injected. `LoopReport.chain` carries the outcome; a non-landed chain sets
  `report.ok = false` and fills `refusal`.
- The chain position is `currentChainPosition(): { run, ticket, step, refs } |
  null` in `src/loop/command.ts`; `run` increments per handler run; `onPosition`
  fires only on success paths, so a branch-step failure leaves `step: "start"`.
- Branch-step creation is not idempotent: `git branch <name> <base>` and
  `git tag --no-sign loop/ticket-started/<slug>` both exit 128 when the ref
  exists, so a resumed in-progress ticket stops as `failed` at step `branch`.
- `LoopGit.diff()` (`git diff --stat`) is part of the module; `push(branch)` is
  `git push origin <branch>`; every `git tag` call carries `--no-sign`,
  including `--list` and `-d`.
- `chainBriefFor` is module-private in `command.ts`; ticket 5 must resolve the
  push policy and effort branch itself or export it.

### User attention needed?

yes: scope is unchanged and all eight acceptance criteria are covered by
passing tests (13 in `tests/loop-git.test.ts`, 15 in `tests/loop-chain.test.ts`,
12 in `tests/loop-agents.test.ts`; those three re-run green at 40/40 during this
report, with `tests/loop-command.test.ts`, `tests/loop-delegation.test.ts`, and
`tests/loop-steps.test.ts` green at 95/95 and `npm run typecheck` clean), but
three points in the shipped chain differ from the written contract in ways that
change behaviour:

1. The non-atomic heuristic (two or more acceptance criteria) removes the retry
   path for ordinary tickets and also fires on a `deviation` or `land` failure,
   deprecating a finished ticket and replacing it with fresh sub-tickets. Worth
   deciding whether atomicity should be a ticket field, or whether the split
   should apply only when the tdd step failed.
2. The spawn guard is not on the loop's dispatch path: the guard rides the
   `tool_call` hook and the loop dispatches on the delegation event bus. The
   chain's branch step is the only branch enforcement, so the architecture's
   "the spawn guard stays the dispatch precondition" does not hold on this
   path.
3. The branch step is not idempotent (a re-created branch or start tag is a hard
   git failure), so a resumed in-progress ticket, which `nextTicket` prefers,
   stops at `branch` rather than continuing.
