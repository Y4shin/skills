---
type: deviation report
title: Deviation report for provider-aware-landing
status: stable
---

## Deviation report: provider-aware-landing

Reviewed at `ticket/provider-aware-landing` against `effort/effort-loop-followup`
(5 commits, 12 files, +999 / -21) against the architecture document's
per-ticket contract 11 ("Provider-aware landing"), the provider module layout
entry, the `ToolContext.exec` seam in "Seams and their contracts", and the
ticket's six acceptance criteria. `npx vitest run` on the five affected test
files is 976 tests passing (16 of them in the new `tests/provider-landing.test.ts`),
and `npx tsc --noEmit` is clean.

### API surface changes

- **Planned (contract 11):** `src/loop/provider.ts` exports `ProviderCommandRun`,
  `remoteHost`, `detectProvider`, `pushNamesCommand`, `pullRequestInstruction`,
  `ghPullRequestArgs`, `ghReady`, `openPullRequest`, `shortPullRequestBody`,
  `LandedTicket`, `LandEffortInput`, `LandEffortDeps`, `LandEffortResult` and
  `landEffort`.
  - **Actual:** all fourteen exist under those names. Five additive exports sit
    beside them: `GITHUB_HOST` (`"github.com"`), `ProviderId` (`"github"`),
    `CommandResult`, `PullRequestInput` and `OpenPullRequestResult`. `landEffort`
    returns the three-way `LandEffortResult` union (`local`, `opened`,
    `instruction`); `local` answers `kind: "local"` with a sentence telling the
    phase to perform the merge, deletion and push itself.
  - **Impact:** additive only. Ticket 12 has what it needs: `LandEffortInput.bodyFile`
    is optional and threaded to `ghPullRequestArgs` as `--body-file`, which wins
    over `--body` when present, and `shortPullRequestBody` / `LandedTicket` are
    the composer and row shape ticket 12 reuses.

- **Planned (contract 11, seams):** `ToolContext.exec` with `ToolExec` and
  `ToolExecResult` in `src/tools/support.ts`, wired to `pi.exec` in `src/pi.ts`,
  paralleling `ToolContext.git`.
  - **Actual:** both types exist and `exec` is optional on `ToolContext`. `src/pi.ts`
    wires it only when `typeof pi.exec === "function"`, turning the options bag
    into `{ cwd: options?.cwd ?? ctx.cwd }`. The two seam types are not
    assignment-compatible: `ProviderCommandRun` takes `cwd` as a positional
    third argument while `ToolExec` takes `{ cwd?: string }`, so the
    `tw_land_effort` handler carries a three-line `run` closure in
    `src/tools/release.ts` that adapts one to the other. The architecture named
    both types but no calling convention.
  - **Impact:** none on dependent tickets. A caller with a `ToolExec` needs the
    same small adapter to hand it to `landEffort`.

- **Planned (contract 11, tool):** `tw_land_effort` disclosed by the
  finalize-effort phase and named in `HAND_BACK_CLOSE_TOOLS`, returning an
  additive envelope (`effort`, `mode`, `profile`, `branch`, `trunk`, `push`,
  `opened`, `url`, `provider`, `reason`, `instruction`, `merged: false`,
  `deleted: false`, `diagnostics`).
  - **Actual:** all fourteen envelope fields are present, and the tool takes one
    parameter, `{ effort: string }`. It is added to the finalize-effort
    `SKILL_REGISTRY` toolset and to `HAND_BACK_CLOSE_TOOLS` in
    `src/disclosure.ts`, and stays `activeByDefault: false` (asserted by test),
    so only the open finalize-effort phase and the hand-back disclose it.
  - **Impact:** ticket 12 must add the body-file path to the handler (write
    `pr-body.md` under the archived effort's `.work/`, then pass it as
    `LandEffortInput.bodyFile`); the input and `ghPullRequestArgs` already
    accept it. The handler has no body-file parameter today.

- **Planned (spec, provider-aware close):** the tool "gates on the push policy,
  dispatches the body writer, writes the body, runs `gh pr create` ...".
  - **Actual:** the body writer and the `pr-body.md` write are deferred to
    ticket 12, as contract 11 states and the ticket's implementation notes
    record. In ticket 11 the title and body come from `effortLandingContent` in
    `src/tools/release.ts`: it reads the archived effort's `map.md` title (then
    the live effort's, then the slug), lists every directory under that effort's
    `tickets/` (unfiltered by `workflow_state`) with `readArtifactTitle` on each
    `ticket.md`, and calls `shortPullRequestBody`. The changeset entries the
    close wrote are not read here.
  - **Impact:** the "landed ticket list" is the tickets directory, which for a
    finished (archived) effort is the landed set; a live effort before archive
    would list unfinished tickets too. Ticket 12 replaces this source.

- **Planned (contract 11, order of operations):** in `handoff` the landing
  pushes the effort branch when the push policy is `always`, then opens a pull
  request when the origin host is `github.com` and `gh` is installed and
  authenticated; every other case ends at the printed instruction.
  - **Actual:** exactly that order. The push happens before the host check, so
    an unrecognised host (or a missing `gh`) still pushes when the policy passes
    the gate, which is today's handoff behaviour; a policy that names no push
    command returns before both the push and any `gh` call. An absent `exec`
    seam surfaces as "the gh CLI is not installed (...)" and an absent `git`
    seam as "the push ... failed: ...", both ending at the instruction.
  - **Edge not specified by the contract:** a handoff profile that names no
    effort branch answers `branch: null` with `instruction: ""` and a sentence
    saying there is no branch to open from. The envelope still carries all
    fourteen fields.

### Abstraction usage

- Used/was specified: **yes**. The host comes from `normalizeRemote`'s existing
  output (`remoteHost` splits the first segment, no second remote reader); the
  origin comes from `readOriginRemote`; the profile, trunk, merge mode and push
  policy come from `phaseBrief` in `src/core/git-profile.ts`; the title comes
  from the shared `readArtifactTitle`; commands run only through
  `ToolContext.exec` (no `child_process` in `src/loop/provider.ts`) and the push
  only through `ToolContext.git`; `pushNamesCommand` compares the policy literal
  `always`, matching the existing checks in `src/loop/closeout.ts` and
  `src/tools/gates.ts`. No new settings reader, no second dispatch id, no writes
  to `docs/tasks/` from the tool, no agent preset or prompt change, nothing in
  pi-subagents.
- `pullRequestInstruction` is the one owner of the printed instruction text, and
  the finalize-effort skill quotes the same sentence, so the fallback prints
  today's handoff wording verbatim (asserted by test).
- The landing never merges or deletes: the only git call is
  `git push origin <effort-branch>`, and the envelope always reports
  `merged: false` and `deleted: false` (asserted in all three modes).

### Out-of-scope changes

- `skills/engineering/finalize-effort/SKILL.md`: the landing section and step 7
  now call `tw_land_effort` and report what it answers, with the local merge,
  deletion and push left with the phase and `handoff` stating that approval and
  merge stay the operator's. Required by acceptance criterion 5 ("the skill's
  landing step calls it").
- `docs/engineering/finalize-effort.md`: the landing paragraph re-synced to the
  tool's behaviour. `AGENTS.md` requires a docs page re-sync when a bundled
  skill's behaviour changes.
- Tests: new `tests/provider-landing.test.ts` (16 tests in 6 describes); tool
  surface lists updated in `tests/opener-gate.test.ts` (finalize-effort phase
  toolset), `tests/gate-factory.test.ts` (`FULL_TOOL_SURFACE`),
  `tests/plugin.test.ts` (registered tool names), and `tests/skills.test.ts`
  (`SURVIVING_TOOLS` entry for the skill's prose, and the tool count 42 -> 43).
- Documentation staleness left behind: `skills/engineering/task-workflow-overview/WORKFLOW-INTERNALS.md`
  still omits `tw_land_effort` from its finalize-effort tool row and from its
  "What each tool does" table. No test pins that table, and ticket 16's scope is
  the wayfinder page and the settings docs, so a line added to ticket 16 (or a
  small follow-up) closes the gap. No CHANGELOG entry either.
- Nothing removed.
- The working tree carries the loop's unstaged `docs/tasks/state.yaml`
  (`task: provider-aware-landing`) and the pre-existing untracked `prototypes/`
  directory; this ticket committed neither. This report file is also left
  uncommitted.

### Ticket doc update needed?

yes. `## Implementation notes` already records the seam choice, the push-then-open
order, the fallback set, the `shortPullRequestBody` / `LandedTicket` reuse and the
`pushNamesCommand` literal. Append: the five additive exports beside contract 11's
fourteen; `effortLandingContent` as the ticket-11 title and body source (archived
map then live map then slug, every directory under `tickets/` unfiltered by state)
and that the handler has no body-file parameter for ticket 12 to fill; the
`branch: null` / `instruction: ""` envelope for a handoff profile with no effort
branch; and the `ProviderCommandRun` (positional `cwd`) versus `ToolExec`
(`{ cwd? }`) adapter in `src/tools/release.ts`.

### User attention needed?

no. Scope is unchanged and all six acceptance criteria hold on this checkout: a
`github.com` origin with an authenticated `gh` and a push command opens a pull
request and reports the URL with the expected `gh pr create` arguments (one
test); an unrecognised host, a missing `gh`, an unauthenticated `gh`, a failed
call and a throwing call each end at the printed instruction without a `pr create`
call, and a no-push profile ends there with no push and no `gh` at all (six
tests); `local` mode runs no git and no `gh` call and prints no instruction (one
test); neither mode merges or deletes and the envelope always reports
`merged: false`, `deleted: false` (three tests); the finalize-effort phase
discloses the tool behind the opener and the skill's landing section calls it
with the effort slug (two tests, plus the updated opener-gate and gate-factory
surface lists); and approval and merge stay the operator's in the skill prose and
in the code (two tests).

Two forward notes, neither blocking: the `WORKFLOW-INTERNALS.md` tool table
needs `tw_land_effort` (ticket 16 or a follow-up), and ticket 12 should route
its written `pr-body.md` through a new optional input on `tw_land_effort` since
the handler accepts only `effort` today.
