---
type: deviation report
title: Deviation report for loop-command-module-split
status: stable
---

## Deviation report: loop-command-module-split

### API surface changes

- **Planned:** the architecture document places the whole loop in
  `src/loop/command.ts`: command registration and handler, `runLoopCommand`,
  the `LoopReport` type and its text, `driveEffort` and the chain position,
  `chainBriefFor`, `OPERATOR_STOP_REASON`, the hand-back
  (`EFFORT_LOOP_ENTRY`, `EFFORT_LOOP_SUMMARY_MESSAGE`, `activateCloseTools`,
  `handBack`), and the five renderers. The ticket asks for the drive loop, the
  hand-back, and the report rendering to move to their own modules "with the
  architecture document updated to match".
- **Actual:** `src/loop/command.ts` is down from 950 to 265 lines and keeps
  `LOOP_COMMAND`, `runLoopCommand`, `createLoopCommandHandler`,
  `registerLoopCommand`, `LoopCommandDeps`, `LoopCommandApi`, and
  `shellRunner`. Three modules were created:
  - `src/loop/report.ts` (275 lines): `LoopReport`, `emptyReport`,
    `refuseReport`, `markStopped`, `OPERATOR_STOP_REASON`, `preflightLine`,
    `renderReport` and its five renderers.
  - `src/loop/handback.ts` (127 lines): `EFFORT_LOOP_ENTRY`,
    `EFFORT_LOOP_SUMMARY_MESSAGE`, `EffortLoopEntryData`, `HandBackMessage`,
    `HandBackMessageOptions`, `HandBackDeps`, `activateCloseTools`, `handBack`.
  - `src/loop/drive.ts` (361 lines): `driveEffort`, `workTickets`,
    `runChainForTicket`, `chainBriefFor`, `stopRequested`,
    `ChainPosition`/`currentChainPosition`, `DriveDeps`.

  `command.ts` re-exports every name it exported before, so no caller or
  existing test import path changed. `chainBriefFor` and `currentChainPosition`
  moved to `drive.ts` (and are re-exported) because keeping them in `command.ts`
  would have made a runtime import cycle between the two modules.
  `OPERATOR_STOP_REASON` and `LoopReport` moved to `report.ts`, the hand-back
  constants and types to `handback.ts`, each re-exported from `command.ts`.
  `LoopCommandDeps` is now `extends DriveDeps, HandBackDeps` with the same
  field set as before. The module-private renderer `describe` was renamed
  `renderReport`.
- **Impact:** none on dependent tickets. Every public name resolves from
  `src/loop/command.ts` unchanged, `LoopCommandDeps` keeps its field set, and
  `LoopReport` keeps its shape and report text. Newly exported names
  (`emptyReport`, `refuseReport`, `markStopped`, `renderReport`,
  `preflightLine`, `activateCloseTools`, `handBack`, `driveEffort`,
  `stopRequested`, `DriveDeps`, `HandBackDeps`) are reachable from their own
  modules only; none of them was exported from `command.ts` before.

  The architecture document is the piece that lags: it was **not** updated on
  this branch. It still says `command.ts` owns the drive, the hand-back, the
  chain position, and `chainBriefFor`, still lists only the pre-split module
  layout, and still names `describe` as the renderer in ticket 8's contract.
  The replacement text for the three affected sections is prepared in the tdd
  worker's result under "Architecture document replacement text" (sections
  `Module layout`, `What to reuse, and not build twice`, and `Per-ticket
  contracts`) and needs to be applied through `tw_write_architecture` by the
  parent.

### Abstraction usage

- Used/was specified: yes. `emptyReport` is now the one `LoopReport` literal,
  built once per `runLoopCommand` call; `refuseReport` is the one refusal
  helper (`runLoopCommand`, every refusal in `driveEffort`, `workTickets`'
  preflight refusal, and `markStopped` go through it). The five renderers and
  `preflightLine` are byte-identical to the functions removed from
  `command.ts` (bodies extracted and diffed); `driveEffort`, `workTickets`,
  `runChainForTicket`, `chainBriefFor`, `handBackData`, and
  `currentChainPosition` are unchanged apart from deps type names, `export`,
  and `describe` -> `renderReport`. Existing abstractions untouched:
  `runTicketChain`, `closeOutTicket`/`reconcileLevel`, `runEndOfEffortPass`,
  `runReviewLoop`, `readLoopSettings`, `HAND_BACK_CLOSE_TOOLS`. No new
  dependency, validator, settings read, or write path.

### Out-of-scope changes

- No behaviour change and no existing test edited. The diff from
  `effort/effort-loop...HEAD` is exactly `src/loop/command.ts`,
  `src/loop/report.ts`, `src/loop/handback.ts`, `src/loop/drive.ts`, and three
  new test files: `tests/loop-report.test.ts` (8 tests),
  `tests/loop-handback-module.test.ts` (5 tests), and
  `tests/loop-drive.test.ts` (6 tests). Those tests import the new modules
  directly; the ticket doc only required the existing tests to keep passing.
- Cosmetic: in `src/loop/report.ts` the JSDoc comment and the function sit on
  one line (`/** Turn one preflight reason code into the prose the report
  names. */export function preflightLine`); it needs one newline the next time
  the file is touched.
- Working tree carries two items outside this ticket's diff, uncommitted and
  unstaged: `docs/tasks/state.yaml` modified (`task: loop-command-module-split`,
  set by the branch/preflight state pointer) and untracked `prototypes/` (the
  effort-loop probe from an earlier phase).

### Ticket doc update needed?

yes: append to `## Implementation notes`:

- `src/loop/command.ts` was split into four modules: `command.ts` (265 lines),
  `report.ts`, `handback.ts`, `drive.ts`; all moved public names are
  re-exported from `command.ts`, so caller and test import paths are unchanged.
- `emptyReport` is the one `LoopReport` literal and `refuseReport` the one
  refusal helper; `markStopped` is `stopped = true` plus
  `refuseReport(report, OPERATOR_STOP_REASON)`. `renderReport` is the renamed
  private `describe`.
- The architecture document update was not applied by the worker (the
  `docs/tasks/` write lockdown refused built-in `edit` and the tdd worker holds
  no `tw_write_architecture`); the replacement section bodies are in the tdd
  result and await a `tw_write_architecture` write by the supervisor.

### User attention needed?

yes: the ticket's acceptance criterion "with the architecture document updated
to match" is not met on this branch yet. The code split is complete and green,
and no public seam changed, but `docs/tasks/effort-loop/architecture.md` still
describes the pre-split layout. Applying the three prepared section writes
(`Module layout`, `What to reuse, and not build twice`, `Per-ticket contracts`)
from the tdd result file completes the ticket. The friction that caused it: a
ticket whose acceptance criteria require an architecture edit cannot be
completed by a tdd worker that holds no writer tool and runs under the
`docs/tasks/` write lockdown.

### Verification

- `npx vitest run` -> 53 files, 2116 tests passed
- `npx tsc --noEmit` -> clean
- `npx tsc -p tsconfig.test.json` -> clean
- `git diff effort/effort-loop...HEAD --stat` -> 7 files (`command.ts`,
  `report.ts`, `handback.ts`, `drive.ts`, and the three new test files); no
  existing test file changed
- Function-body diff of the moved renderers, hand-back, and drive against
  `effort/effort-loop:src/loop/command.ts` -> identical apart from `export`,
  deps type names, `describe` -> `renderReport`, and the `refuseReport`
  collapse
