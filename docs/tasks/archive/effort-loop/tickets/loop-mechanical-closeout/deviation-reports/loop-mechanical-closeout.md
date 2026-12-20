---
type: deviation report
title: Deviation report for loop-mechanical-closeout
status: stable
---

## Deviation report: loop-mechanical-closeout

### API surface changes

- **Planned:** `src/loop/closeout.ts` exports `closeOutTicket(deps, input)` and `reconcileLevel(deps, input)`. `src/loop/git.ts` stays branch/merge/push/tags only. `src/loop/command.ts` carries the ticket loop over the two seams already injected (the delegation bus and the git runner). The three close-out agents land with structured outputs and no `tw_*` tools.
- **Actual:** both exports exist and run in the planned order (CI gate, harvest plus its docs commit, changelog, done, finalizable, cleared pointer plus note in one commit, push, completion tag; reconcile with sections or whole body and one retry). Beyond that:
  - a third injected seam, `LoopCommandDeps.run?: CommandRun` (`(command, cwd) => { code, stdout, stderr }`), threaded into `CloseoutDeps.run`. `registerLoopCommand` always injects `run: shellRunner(pi.exec)` (`sh -lc` / `cmd /c`). Without `run` the handler works one chain and stops, so the ticket loop and the close-out run only with all three seams.
  - `LoopGit` gains `add(paths)` (`git add -- <paths>`, skipped on an empty list) and `commit(message): Promise<boolean>` (false on "nothing to commit", so a step the child already committed is not a failure).
  - `src/core/loop-state.ts` gains `ticketLevels(facts)` and `closedLevelOf(facts, ticket)`; `nextTicket` now shares `ticketLevels` (one traversal, no second BFS).
  - `LoopReport` gains `worked`, `closeouts`, `reconciles`; `chainBriefFor` is now exported from `command.ts`; `closeout.ts` also exports `detectCiCommand`, `CiDetection`, `CiSource`, `anomaliesOf`, `changelogBody`, `CLOSEOUT_STEP_TIMEOUT_MS` (15 min), and the result types `CloseoutResult`, `CloseoutOutcome`, `CloseoutStepName`, `LevelReconcileResult`, `LevelReconcileOutcome`, `CommandRun`, `CommandOutcome`.
- **Impact:** tickets 6 and 7 reuse `reconcileLevel`, so they must build `LevelReconcileInput = { effort, level, tickets: Array<{ slug, subtype }>, brief: { effortBranch } }` (`subtype` is how a level with no feature tickets is skipped) and read `LevelReconcileResult` (`ok`, `outcome`, `sections`, `wholeBody`, `attempts`, `nodeIds`, `commits`). `CloseoutInput` requires `{ effort, ticket, title, brief: Pick<ChainBrief, "effortBranch" | "pushPolicy"> }`. Any new caller of `createLoopCommandHandler` must pass `run` or the close-out silently does not run; `tests/loop-chain.test.ts` injects only `events` and `git` and keeps its chain-only behaviour.

### Abstraction usage

- Used/was specified: mostly yes. The scan (`scanMemo`), `loopFacts`, `preflightHolds`, `nextTicket`, `ticketTools()` / `artifactTools()` / `effortTools()` in process, the git profile brief (`chainBriefFor`), `delegationNodeId` (effort-level ids `reconcile` / `reconcile-2`, ticket-level ids `harvest.<slug>`, `ci-fix.<slug>`), `delegate` plus `checkEnvelope` with the step schemas already in `src/loop/steps.ts`, and `LoopGit` for every git command.
- Three departures:
  - `deviationReportsOf` in `closeout.ts` discovers the level's deviation reports with direct `readdirSync`/`statSync` on `docs/tasks/<effort>/tickets/<slug>/deviation-reports`, not from the scan index or an existing projector. The architecture's reuse rule says every loop question about the tree is answered from `scanMemo` and the facts, never by reading files directly. It works and is read-only, but it is a second path to artifact knowledge.
  - `detectCiCommand` reads `package.json`, `Makefile`, `.github/workflows/*.yaml`, and `docs/testing.md` directly with `fs`. That is repo tooling rather than the artifact tree, so the reuse rule arguably does not reach it, but it is the only other direct reader in the loop's code.
  - The loop's ticket loop re-reads the tree with a fresh `scanMemo(root)()` at each decision point as specified, but `workTickets` has no iteration cap: progress rests on the close-out actually marking the ticket done.

### Out-of-scope changes

- `src/loop/git.ts` extended with `add` and `commit`, which the module layout did not list (`git.ts` was described as branch/merge/push/tags only).
- `src/core/loop-state.ts` gained `ticketLevels` and `closedLevelOf`; neither was named in the architecture's ticket-1 contract for that module, though the level barrier and the level-close boundary need them.
- `LoopCommandDeps.run` (the command runner seam) and its `shellRunner` wrapper in `command.ts`. The architecture named no command-runner seam; the CI gate could not be run by code without one.
- `chainBriefFor` made public, and the new `LoopReport` fields, which no ticket named.
- Not changed, noted: `src/pi.ts` still carries the stale comment calling the loop command "read-only in this slice"; left untouched as out of scope.

### Behaviour choices the spec did not settle

- No detectable CI command (no package script, Makefile target, CI workflow test step, or `docs/testing.md` protocol) is a human stop (`outcome: "failed"`, `step: "ci"`), not a skip. "No CI command" is not in the settled list of human stops.
- The fix-forward repair is committed by the code (`fix(ci): repair the CI gate for <slug>`) from the child's `changed_paths`; the agent definition tells the child not to commit. Commit ownership stays with the code.
- The changelog body is the harvest's `ticket_note` when non-empty, else `Landed <title>.` No structured step carries a separate changelog body, and the loop's code does not author prose. A harvest that returns an empty `ticket_note` therefore still reaches `tw_write_ticket_note`, whose empty-note refusal stops the close-out at the `note` step.
- The note commit stages the whole `docs/tasks/` directory (`git add -- docs/tasks/`), not just `state.yaml` and the ticket doc. On a tree with unrelated uncommitted work under `docs/tasks/` (this repo's working tree carries a modified `docs/tasks/state.yaml`), that work rides the note commit.
- `reconcileLevel` commits the corrected architecture (`docs(architecture): reconcile level <n> of <effort>`) and tells the child not to commit. Neither the commit nor its subject is named in the ticket doc or the architecture; without it the write sits dirty across the next ticket's branch checkout.
- `LevelReconcileResult.wholeBody` exists beside `sections`, so a whole-body answer is distinguishable from "no section corrected" (`sections: []`, `wholeBody: false`, which reports reconciled with no commit).
- A reconcile failure retries once as specified; a `blocked` envelope (a stated stop from the child) and a cancelled delegation are not retried, matching the chain's verdict-gate rule. A refusal from `tw_write_architecture` also stops immediately without a retry.
- The push step pushes only when the profile's `push` is `"always"` and an effort branch is resolved; any other value pushes nothing.

### Ticket doc update needed?

yes. Append to `## Implementation notes`:

- The close-out needs a command-runner seam the architecture did not name: `LoopCommandDeps.run` (`CommandRun`), injected from `pi.exec` through `shellRunner`. The ticket loop runs only when `events`, `git`, and `run` are all injected; with two seams the command works one chain as ticket 4 left it.
- `LoopGit` gained `add(paths)` and `commit(message): Promise<boolean>`; `src/core/loop-state.ts` gained `ticketLevels` and `closedLevelOf`, and `nextTicket` shares `ticketLevels`.
- Commit subjects the code makes: `fix(ci): repair the CI gate for <slug>`, `docs(ticket): harvest knowledge for <slug>`, `docs(ticket): note <slug>` (stages all of `docs/tasks/`), `docs(architecture): reconcile level <n> of <effort>`.
- No detectable CI command is a human stop at `step: "ci"`; a `blocked` reconcile answer and a cancelled delegation are not retried; a whole-body reconcile answer sets `wholeBody` and leaves `sections` empty.
- The changelog body is the harvest's `ticket_note`, falling back to `Landed <title>.`.

### User attention needed?

yes, mild scope change. The interface contract grew beyond the architecture in four places a later ticket or a reviewer will lean on: the third injected seam `run`, `LoopGit.add`/`commit`, `loop-state`'s `ticketLevels`/`closedLevelOf`, and the `brief` picks each close-out entry point now demands. Two behaviour choices also deserve a look: staging all of `docs/tasks/` in the note commit, and treating "no detectable CI command" as a human stop rather than a skip. No ticket was split or dropped, and no existing abstraction was replaced.
