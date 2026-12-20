---
type: ticket
subtype: feature
title: Mechanical close-out, local tags, and the level-close reconcile
status: deprecated
workflow_state: done
blocked_by:
- loop-ticket-chain
size: m
---

## What to build

After a ticket lands, the loop closes it out from code and moves to the next
ready ticket in level order, then reconciles the architecture at the end of the
level.

- The inlined close-out, in order, with the writers called in process by the
  loop's code and no child holding a workflow tool:
  - the CI gate: the project's CI command is detected from the repo tooling and
    the testing guide, run by code, and, when red, a fix-forward agent step
    repairs it on the effort branch and the gate re-runs; a still-red gate stops
    the loop and hands the effort back;
  - the knowledge harvest agent step, returning the documentation updates and
    the ticket note text; the code commits the documentation updates;
  - the changelog entry through the changelog writer;
  - done-marking through the done writer, after the changelog references the
    slug;
  - the finalizable check, with any anomaly surfaced in the report;
  - the state pointer cleared and the ticket note written, committed together
    so the tracked pointer never crosses into the next ticket's checkout dirty;
  - the push step exactly as the profile's push policy renders it, carrying no
    tags;
  - the completion tag, created with `--no-sign`.
- The loop then continues to the next ready ticket in dependency-level order,
  the level barrier holding: level N+1 starts only after every ticket in level
  N is done.
- Level close: after every ticket of a level is done and the level holds
  feature tickets, the reconcile agent names the corrected architecture
  sections and the code writes each through the architecture writer. A
  reconcile failure retries once, then stops to the operator.
- The three close-out agents get their definitions here, with structured
  outputs and no workflow tool in their allowlists.

## Acceptance criteria

- [ ] On a fixture effort with two ready tickets, the command closes out the first, marks it done, tags it, commits the note and cleared pointer together, pushes without tags, and then works the second.
- [ ] The changelog is written before done-marking, and the done writer's refusal order is respected.
- [ ] A red CI gate dispatches the fix-forward step on the effort branch and re-runs; a second red stop hands the effort back.
- [ ] The knowledge harvest's documentation updates are committed and its note reaches the ticket note writer.
- [ ] The push step follows the profile's push policy and the remote carries none of the loop tags.
- [ ] The level barrier holds: a level-1 ticket waits until every level-0 ticket is done.
- [ ] The level-close reconcile writes corrected sections through the architecture writer and retries once before stopping.
- [ ] Tests cover the close-out order, the writer calls, the tags, the push, and the level barrier against a fixture tree and a temp git repository with a bare origin.

## Blocked by

- `loop-ticket-chain`

## Implementation notes

Landed `src/loop/closeout.ts` (CI gate, harvest, changelog, done, finalizable, pointer clear plus note, push, completion tag; `reconcileLevel`), `LoopGit.add` and `commit` in `src/loop/git.ts`, `ticketLevels` and `closedLevelOf` in `src/core/loop-state.ts`, the ticket loop and `LoopCommandDeps.run` seam in `src/loop/command.ts`, and the three close-out agent definitions (`agents/loop-ci-fixer.md`, `agents/loop-harvest-worker.md`, `agents/loop-architecture-reconciler.md`), with 26 new tests in `tests/loop-closeout.test.ts` plus additions in `tests/loop-git.test.ts` and `tests/loop-agents.test.ts`.

Contracts later tickets must honour:

- The close-out needs a third injected seam the architecture did not name: `LoopCommandDeps.run` (`(command, cwd) => { code, stdout, stderr }`), injected from `pi.exec` through `shellRunner` (`sh -lc`, `cmd /c` on win32). The per-ticket loop runs only when `events`, `git`, and `run` are all injected; with `events` and `git` only the command works one chain and reports.
- `LoopGit.add(paths)` and `LoopGit.commit(message): Promise<boolean>` (false on nothing to commit), `ticketLevels(facts)` and `closedLevelOf(facts, ticket)` in `loop-state.ts` (shared by `nextTicket`), and exported `chainBriefFor` from `command.ts`.
- `LoopReport` gains `worked`, `closeouts`, `reconciles`.
- Commit subjects the code makes: `fix(ci): repair the CI gate for <slug>`, `docs(ticket): harvest knowledge for <slug>`, `docs(ticket): note <slug>` (stages all of `docs/tasks/`), `docs(architecture): reconcile level <n> of <effort>`.
- No detectable CI command is a human stop (`outcome: "failed"`, `step: "ci"`), not a skip. A second red CI gate after one `loop-ci-fixer` dispatch stops the loop the same way.
- The changelog body is the harvest's `ticket_note` when non-empty, else `Landed <title>.`; an empty `ticket_note` still reaches `tw_write_ticket_note` whose refusal stops the close-out at the `note` step.
- A writer refusal in `closeOutTicket` stops the close-out at that step with the writer's message in `reason`; the changelog is always written before done-marking.
- `reconcileLevel` skips a level with no feature tickets, writes each named section (or the whole body, `wholeBody: true` with `sections: []`) through `tw_write_architecture` taking the body without the `##` heading, retries a failure once, never retries a stated `blocked` answer or a cancelled delegation, and commits the corrected architecture.
- The push step pushes only when the profile's `push` is `"always"` and an effort branch is resolved.
- `CLOSEOUT_STEP_TIMEOUT_MS` is 15 minutes; the ticket loop has no iteration cap.
- `src/pi.ts` still carries the stale comment calling the loop command "read-only in this slice".
