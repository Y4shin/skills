---
type: deviation report
title: Deviation report for loop-command-and-state
status: stable
---

## Deviation report: loop-command-and-state

### API surface changes

- **Planned:** `preflightHolds(root, effort, ticket?)` in `src/core/loop-state.ts`; the contract names a `root` argument but does not type it, and the module layout requires the module to be pure (no file I/O, caller supplies the scan index).
- **Actual:** `preflightHolds(root: LoopRoot, effort, ticket?)` where `LoopRoot = { index, schemaVersion }`, built by the new exported helper `loopRoot(index, schemaVersion)`. The caller (the command) reads `schema_version` from the state file and passes it in.
- **Impact:** Tickets 4, 5, and 7 must call `loopRoot(scanMemo(root)(), schemaVersion)` rather than passing a repo path. `preflightHolds` needs the state file's `schema_version` supplied by its caller; it does not read it.

- **Planned:** `src/core/loop-state.ts` exports `LoopState`, `loopStateOf`, `loopStateHolds`, `preflightHolds`, `nextTicket`, `ticketsCreatedAfterFirstReview`.
- **Actual:** Those six are present, plus `LOOP_STATES`, `ACCEPTED_FOR_ARCHIVAL_FIELD` (`"accepted_for_archival"`), `LoopHold` (`"tickets-unfinished" | "no-review" | "not-accepted-for-archival"`), `PreflightHold` (10 codes, including `ticket-not-ready`), `LoopRoot`, `loopRoot`, `LoopFacts`, `LoopReview`, `EffortFactsSource`, and `loopFacts(index, dir, archived?)`. `loopFacts` attaches review bodies from the scan hits on top of `effortFacts`; the other functions accept plain `EffortFacts` too.
- **Impact:** Ticket 7 should read the budget count through `loopFacts` (not `effortFacts`), because `EffortFacts.reviews` carries frontmatter only and `ticketsCreatedAfterFirstReview` parses the `## Dispositions` body. `ACCEPTED_FOR_ARCHIVAL_FIELD` matches the field name ticket 2 must write. The command report carries `stateHolds` and `preflightHolds` arrays of these reason codes.

- **Planned:** `nextTicket(facts)` returns "the first ready ticket in dependency-level order, with the level barrier applied" and `null` when the frontier is empty.
- **Actual:** Levels are computed over every ticket (`graph.tickets`, done ones included) rather than over the unfinished set that `graph.ts`'s `effortLevels` uses, so a finished blocker does not collapse the levels and promote a blocked level-1 ticket past an unfinished level-0 sibling. Within the lowest unfinished level an `in-progress` ticket is preferred over a `ready` one (resume), before falling back to the first ready ticket. Returns `null` also when the lowest unfinished level has no ready or in-progress member, even if a higher level does.
- **Impact:** The acceptance criterion reads "first ready ticket in level order"; the in-progress tie-break is a deliberate extension that tests assert (`resume` fixture). Tickets 4 and 7 that select work must call `nextTicket`, not `effortLevels`, or they lose the barrier. `nextTicket` re-states the ready-edge test inline instead of calling `effortFrontier`; the semantics match (unknown slugs ignored, task blockers ignored for tickets).

- **Planned:** `src/core/repo-gate.ts` exports `readLoopSettings(cwd, deps)` returning `{ ticketBudget, diagnostics }`, default 5, and `LOOP_SETTINGS_DEFAULTS`; the module-layout line also names `loopBlockOf` "beside `readGitSettings` and `readStatusSettings`".
- **Actual:** `readLoopSettings` and `LOOP_SETTINGS_DEFAULTS` (`{ ticketBudget: 5 }`) are exported as specified, using `pickSetting` with label `taskWorkflow.loop.ticketBudget`, so the diagnostic text matches the git block's style. `loopBlockOf` is module-private, matching `gitBlockOf`, `trunkBlockOf`, and `statusBlockOf`, none of which are exported. Budget validity is integer `>= 0`; non-integer, negative, and non-numeric values are malformed and fall back with one diagnostic. A non-object `taskWorkflow.loop` also produces one diagnostic and the default.
- **Impact:** None for dependents; ticket 7 imports `readLoopSettings` only.

- **Planned:** `src/loop/command.ts` registers `/effort-loop`, takes the effort as its argument (defaulting to the state file's map pointer), reports state, eligible ticket, budget, and refusal, and writes and dispatches nothing.
- **Actual:** `LOOP_COMMAND = "effort-loop"`, `runLoopCommand(deps, args)` returning a structured `LoopReport` (with a rendered `text`), `createLoopCommandHandler(deps)`, and `registerLoopCommand(pi)` are exported. The command parses `args` as `<effort> [ticket]`: a second positional token names the ticket for preflight; with none, the ticket preflight uses is the `nextTicket` result. `LoopCommandDeps` is `{ cwd, settingsDeps?, notify? }`; the architecture's seam list also anticipated injected git runner, event bus, `setActiveTools`, `sendMessage`, and the live-session flag, none of which are on the deps object yet. The budget is read from `findRoot(cwd)` rather than raw cwd, which resolves to the same `.pi/settings.json` because `settingsPaths` walks to the git root. The report text includes budget diagnostics lines.
- **Impact:** Ticket 4 and ticket 8 extend `LoopCommandDeps` and `registerLoopCommand` with the remaining seams (git runner, event bus, `setActiveTools`, `sendMessage`, `ctx.hasUI`). The optional second positional ticket token is a new operator-facing argument not named in the ticket doc; it is what the human-owned-ticket command test drives.

- **Planned:** `src/pi.ts` registers `/effort-loop` in every gate state.
- **Actual:** `registerLoopCommand(pi)` is called unconditionally right after `registerEffortStatus(pi)`. A test drives the extension in a repo-gated and a personal repo and asserts registration in both.
- **Impact:** None.

### Abstraction usage

- Used/was specified: yes, with three recorded caveats.
  - Reused: `effortFacts`, `dependencyLevels`, `scanMemo`, `findRoot`/`loadState`/`resolveEffort`, `pickSetting`, `settingsPaths`, `readSettingsJson`, `getTaskWorkflow`, and the artifact scan index. No file reads for tree questions outside the scan; `loopFacts` only reads `hit.doc.body` off the scan hits.
  - Not reused as such: `effortLevels` and `effortFrontier` from `graph.ts` (levels are rebuilt from `dependencyLevels` over all tickets to make the static barrier real, and the ready edge is restated inline). Same shared primitives, no second scan or traversal.
  - Duplicated private helpers: `allTickets`, `ticketDone`, `gatingReviews`, `bugOnly`, and `isStable` mirror the module-private helpers in `src/core/phase-state.ts` instead of shared exports. The semantics match (`status: deprecated` counts as done, matching `tw_split_ticket` and `effortFrontier`); note one latent edge: `ticketDone` treats any deprecated ticket as done, while `itemFinalizable` (used by the phase gates) requires `workflow_state: done`. The two agree for tickets created by `tw_split_ticket`, which sets both.
  - Budget target parsing couples to the existing review writer's disposition line (`- <finding>: ticket \`<slug>\``), which `ticketsCreatedAfterFirstReview` matches with `/:\s*ticket\s+`([^`]+)`/` over the `## Dispositions` section. Ticket 2 must keep that rendering when it adds severity.

### Out-of-scope changes

- No committed out-of-scope edits. The diff from `effort/effort-loop...HEAD` is exactly: `src/core/loop-state.ts`, `src/core/repo-gate.ts`, `src/loop/command.ts`, `src/pi.ts`, `tests/loop-state.test.ts`, `tests/loop-settings.test.ts`, `tests/loop-command.test.ts`.
- Working tree carries a pre-existing uncommitted `docs/tasks/state.yaml` pointer change (`task: subagent-contract` to `task: loop-command-and-state`) and an untracked `prototypes/` directory; neither was touched or staged by this ticket.
- No documentation changes in this ticket; the `/effort-loop` README and docs page entry belongs to ticket 9.
- `loopBlockOf` is not exported although the architecture's modified-files line lists it; consistent with the existing private `*BlockOf` helpers.

### Ticket doc update needed?

yes: append to `## Implementation notes`:

- `preflightHolds(root, effort, ticket?)` takes a pure `LoopRoot = { index, schemaVersion }` snapshot built with `loopRoot(scanMemo(root)(), schemaVersion)`, not a repo path; the module does no file I/O.
- `loopFacts(index, dir, archived?)` adds review bodies to `effortFacts` for `ticketsCreatedAfterFirstReview`; later tickets must pass `loopFacts` for the budget count.
- `loopStateHolds` codes: `tickets-unfinished` (open), `no-review` (done tickets, no finalize review), `not-accepted-for-archival` (finalize review without the marker), `[]` when accepted.
- `nextTicket` computes levels over all tickets (done included) so the barrier holds, prefers an in-progress ticket before a ready one in the lowest unfinished level, and returns `null` when that level has no runnable member.
- `/effort-loop <effort> [ticket]` accepts an optional second token naming the ticket for preflight; with none, the `nextTicket` result is checked.
- `readLoopSettings` accepts integer budgets `>= 0`; a non-object `taskWorkflow.loop` is one diagnostic and the default of 5.
- The command's deps are `{ cwd, settingsDeps?, notify? }`; the git runner, event bus, active-tool setter, message sender, and live-session flag seams arrive with tickets 4 and 8.

### User attention needed?

yes: scope is unchanged and all acceptance criteria are covered by passing tests, but two API details are worth a look before dependents build on them: (1) `preflightHolds`'s first argument is the new `LoopRoot` snapshot rather than a path, a resolution of an underspecified contract; (2) `nextTicket` resumes an in-progress ticket ahead of a ready sibling within the lowest unfinished level, which is a deliberate extension of the literal "first ready ticket in level order" criterion.
