---
type: review
title: End-of-effort review of workflow-visibility
pass: end-of-effort
---

# Two-axis review: effort `workflow-visibility`

**Fixed point:** `main` (`d63bbc3e9d8663714dd4ff70d2debc931b5f8ca6`), diff taken as `git diff main...HEAD`.
**Diff size:** 74 files, 8415 insertions, 201 deletions (9626 diff lines).
**Spec source:** `docs/tasks/workflow-visibility/architecture.md`, `spec.md`, `map.md`, the eleven ticket docs, their deviation reports, `review.md`, `end-of-effort-review.md`.
**Standards source:** `AGENTS.md`, `CONTEXT.md`, `docs/testing.md`, `docs/repo-gating.md` (there is no `docs/standards.md`), plus the code-review smell baseline (`skills/engineering/code-review/smells.md`).

## Standards

### Documented-standard breaches (hard)

1. **`docs/repo-gating.md:20-24` is now false.** It states a gated repo registers "exactly the passive `tw_*` set (`tw_open`, `tw_close`, `tw_feedback`)". `src/pi.ts:385` changes that to four:
   ```ts
   const GATED_REGISTERED_TOOLS = ["tw_open", "tw_close", "tw_feedback", "tw_status_note"] as const;
   ```
   The doc is shipped (`package.json` `files`) and was not touched by the diff. Nothing pins the doc, so `tests/gate-factory.test.ts` went green against a stale promise.
2. **`README.md:134-141` (Work repos) is stale for the same reason.** "A small passive surface stays (the opener, the closer, the feedback wrapper, `notify_user`, and skill-creator…)" omits `tw_status_note`, and the preceding "the `tw_*` writers never register" now needs the note's in-memory qualifier.
3. **`src/tools/support.ts:414-419`, a docstring the diff edited, keeps a false clause:** "a gated repo registers the opener and the closer only". Four tools register; the neighbouring sentence was rewritten while this clause was left standing.
4. **`src/tools/status.ts:4` says "One tool, `tw_effort_state`"**, but the family also defines `tw_status_note` (`src/tools/status.ts:101`). A comment that misdescribes its own module.
5. **Docs-page re-sync (`AGENTS.md`):** `task-workflow-overview`'s behaviour changed (new reference, new always-declared tool), yet `docs/engineering/task-workflow-overview.md` is unchanged and no docs page mentions `/effort-status`, `tw_effort_state`, or the note. Only the new `docs/engineering/status-notes.md` (all four H2s, in order) is correct.

Green: zero em-dashes in added prose (corpus sweep also covers it); `package.json` `pi.skills` (34) ↔ `SKILL_FILES` ↔ README lists ↔ bucket README ↔ `docs/migration-target.yaml` all in sync; `status-notes` is model-invoked in frontmatter and listed under Model-invoked everywhere; top-level README list order holds.

### Baseline smells (judgement calls)

- **Duplicated Code:** `src/core/effort-view.ts:29-36` (`ELLIPSIS` + `fit`) and `src/subagent-client.ts:57-63` (`CHILD_GOAL_ELLIPSIS` + `boundGoal`) are the same "truncate at N, mark the cut" shape, twice, with two spellings of the ellipsis (`"…"` vs `"\u2026"`).
- **Duplicated Code, self-contradicting:** `src/core/status-line.ts:69` hand-rolls `.replace(/\s+/g, " ")` while this diff's own `shape.ts` docstring claims `oneLine` "is the one whitespace collapse every single-line surface calls… replaced five hand-rolled copies".
- **Divergent Change / Mysterious Name:** `src/tools/status.ts` carries the effort view and the status note; `src/status.ts` is the effort-status *command*, not the status line, whose modules are `live-line.ts` and `status-note.ts`. `status` names three unrelated things.
- **Repeated Switches:** `src/core/phase-state.ts:221` `holdsOf` and `:306` `artifactsOf` are two `switch (phase)` cascades over the same `PhaseKind` with the same case labels; one table would keep a phase's hold and its rows together.
- **Middle Man:** `src/pi.ts:474`: `renderResult: (result: any) => def.renderResult!(result)`, a pass-through that also drops the type.

## Spec

**Verification basis:** read spec.md, architecture.md, map.md, all 11 tickets plus deviation reports, review.md, end-of-effort-review.md, and the code (`src/core/phase-state.ts`, `status-line.ts`, `effort-view.ts`, `live-line.ts`, `status-note.ts`, `status.ts`, `subagent-client.ts`, `tools/{status,gates,support,effort}.ts`, `pi.ts`, `disclosure.ts`, `repo-gate.ts`). The seven effort test files were run: 164 tests, all pass (`tests/phase-state.test.ts` parity, `live-line*.test.ts`, `status-note`, `effort-status-command`, `effort-state-tool`, `shape`). The documented test coverage is real, including the opener-parity suite driven through real `tw_open`/`tw_archive_effort` and the session-start dedupe reset.

### 1. Missing or partial requirements

None outstanding. Every acceptance criterion checked against code holds: phase-state extraction and gate rewrite (`src/tools/gates.ts:139-200` asks `phaseHolds`/`phaseThrough`), cumulative detail levels plus note-last (`src/core/status-line.ts:100-119`), project-over-user settings with one diagnostic (`src/core/repo-gate.ts:519-538`), event-only refresh with coalescing (`src/live-line.ts:249-268`), capability-gated child segment (`src/subagent-client.ts:240`), bounded memory-only note (`src/status-note.ts:29-38`), width truncation (`src/core/effort-view.ts:33-38`, forwarded at `src/tools/status.ts:40`), and a promoted `status-notes` skill with all six registration surfaces.

### 2. Scope creep

Nothing beyond documented deviations. `resolveEffort` beside `liveEffortDir`, `pickSetting`'s `label`, `statusBlockOf`, `src/core/shape.ts`'s `oneLine`, and `docs/testing.md`'s two new conventions are each recorded in a deviation report or a ticket's own context. The architecture's "Modified" inventory omits `src/core/shape.ts`, but ticket `shared-status-helpers` authorised the location.

### 3. Implemented wrongly

- `architecture.md:457-458`: "an entry with no goal draws the agent alone, and an entry with no `agent` is dropped." Code does not drop the entry: `fleetRowsFrom` returns `null` for the whole reply (`src/subagent-client.ts:117`), so one malformed row hides every running child. Compliant with the user story ("vanish rather than guess") but not with the contract as written, and no ticket records the difference.

### 4. Coherence gaps

- `architecture.md:434-435` and `:554-555` still claim "An unknown detail level notifies once per refresh, not once per session". False since `status-setting-diagnostic-dedupe`: `reportDiagnostics` (`src/live-line.ts:143-152`) dedupes, reset at session start. `review.md:5` asserts the reconcile corrected the document; it did not.
- `architecture.md:399-405` lists `src/live-line.ts`'s exports and omits `resetStatusDiagnosticMemory` (exported at `src/live-line.ts:127`), which `architecture.md:589-592` and `src/pi.ts:608` require.
- `architecture.md:32` (inlined decision, "truncated to the terminal width by the renderer") remains only half true: the live line has no width. Documented by `live-line-width-truncation`, so not a finding, but the inlined text was never annotated.

**Standards worst issue:** `docs/repo-gating.md` still promises a three-tool gated surface while `src/pi.ts` registers four, and no test pins the doc.

**Spec worst issue:** the living architecture still contradicts the shipped diagnostic-dedupe behaviour in two places and omits the export that implements it.

## Coordinator notes (not part of either axis)

Independently verified while the two reviewers ran, so the reader knows what is load-bearing:

- Full suite green: `npx vitest run` -> 36 files, 1778 tests, all pass. `npx tsc --noEmit` and `npx tsc -p tsconfig.test.json` both clean.
- Confirmed the four stale-prose findings above at their cited lines, including `docs/repo-gating.md:20-24` and `README.md:134-141`.
- Confirmed the `architecture.md` contradictions at `:434-435`, `:554-555`, `:457-458`, `:399-405`, and the `fleetRowsFrom` whole-reply `null` at `src/subagent-client.ts:117`.
- One smell neither axis listed: `src/subagent-client.ts:88` `isRecord` is a byte-identical duplicate of `src/core/shape.ts:37` `isObject`, and that file already imports `oneLine` from the same module. Ticket `shared-status-helpers` created `shape.ts` to end exactly this kind of copy, so this is the same finding class the Standards axis raised, missed at one more site.
- The `workflow_state: done` marks and the `## Implementation notes` inside the ticket docs assert things the code contradicts in one place: `status-note-tool-and-skill/ticket.md` says the clear "fires for any successful open or close, including a nested `skill-creator` open and close under a phase that stays open", while `src/tools/gates.ts:596,686` guard on `openPhase(next) !== openPhase(active)`, so a nested open or close does not clear the note. The module docstring and `review.md` describe the code correctly; the ticket prose is the stale copy.

*Note added when this review was recorded:* the coherence gaps in section 4 were confirmed against the pre-reconcile document. The final reconcile, recorded after the review ran, corrects the two "once per refresh" statements and lists `resetStatusDiagnosticMemory`. The `fleetRowsFrom` contract mismatch in section 3 stands and goes to the coherence pass.
