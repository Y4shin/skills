---
type: deviation report
title: Deviation report for status-note-tool-and-skill
status: stable
---

## Deviation report: status-note-tool-and-skill

### API surface changes

- **Planned:** the architecture's module layout names "status tool family: the
  `tw_effort_state` definition and the note tool definition, built like every
  other family", and says the note is "registered so that it is not declared to
  the model by default, reachable from a codemode script, and `tw_open`
  activates it into the phase toolset". The disclosure registry paragraph says
  the note tool "joins the activation that `tw_open` performs for every open
  phase, without joining any skill's toolset". No gate state is mentioned
  anywhere in the architecture, and the layout counts "five new modules".
- **Actual:** every planned piece landed, plus three surfaces the spec did not
  name.
  - `src/status-note.ts` is a **sixth** new module (60 lines): the in-memory
    store. Exports `STATUS_NOTE_BOUND` (120), `normalizeStatusNote(text:
    unknown): string`, `currentStatusNote(): string | null`,
    `setStatusNote(text: unknown): string`, `clearStatusNote(): void`. The state
    is one module-level `let note: string | null`, so it is process-global, not
    session- or extension-instance-scoped.
  - `src/tools/status.ts`: `tw_status_note` joins the family as planned, with
    `note: string` (empty clears), a one-line result text, `details.note`
    (`string | null`), and no `activeByDefault`. As specified.
  - `src/disclosure.ts` gains two exports the spec did not name:
    `STATUS_NOTE_TOOL = "tw_status_note"` and
    `PHASE_GRANTED_TOOLS: readonly string[] = [STATUS_NOTE_TOOL]`. The latter is
    a new concept: a grant list that lives outside `SKILL_REGISTRY` because a
    toolset membership would make a closed skill derive as open.
  - `src/live-line.ts` reads the note by **importing `currentStatusNote()`
    directly**, not through an injected source. The architecture's ticket 4
    contract says "`refreshLiveLine` accepts no child or note source, so each of
    tickets 5 and 6 adds one hook there; the end-of-effort pass unifies it".
    Ticket 5 added the `children?: ChildSegmentSource` parameter; ticket 6 added
    no `note` parameter. The segment order and the note-last guarantee are still
    owned by `src/core/status-line.ts` (the note feeds the existing `note` slot),
    so composition is as planned, but the refresh seam is now asymmetric.
  - `src/pi.ts`: `tw_status_note` is added to `GATED_REGISTERED_TOOLS`. This is
    the implementer's self-declared scope addition and it is not in the
    architecture. Rationale in the code: `tw_open` grants the note with every
    open, a gated (work) repo keeps `skill-creator` openable, so a grant naming
    an unregistered tool would be the "kept in name only" failure. It registers
    inactive, as everywhere.
- **Impact:** ticket 6 is the last ticket in the chain, so nothing downstream
  consumes the new surface; the end-of-effort pass does. Three things it should
  account for: `src/status-note.ts` as a new module not in the layout's five;
  `PHASE_GRANTED_TOOLS` as a second grant mechanism beside the registry
  toolsets; and the missing note-source parameter, which leaves the "unify the
  segment sources" job with one source to unify rather than two.

### Abstraction usage

- Used/was specified: **yes**, with the qualifications below.
  - Ticket 4's composition was consumed, not rebuilt: `refreshLiveLine` passes
    `note: currentStatusNote()` into the existing `note` slot, and
    `composeLiveLine` already appends it after the derived segment and after
    children, so `note` stays last by construction. No change to
    `src/core/status-line.ts`.
  - The store is memory-only as required: no `node:fs` import, and the test
    snapshots the whole fixture tree byte-identical across set, change and
    clear, greps the module for `node:fs` / `require(` / `process.env`, and
    asserts no file carries the note text.
  - Redraw is not driven by the tool. `tw_status_note` writes the store and
    returns; the footer updates on the existing `tw_*` `tool_execution_end`
    listener in `registerLiveLine`. That is the existing coalescer, reused
    rather than duplicated, but it means the tool's own result is the only
    in-turn feedback: a script calling it outside a session gets no footer.
  - Bound and strip are the store's job, not the tool's: `normalizeStatusNote`
    collapses `\s+` to one space, trims, then cuts at 120. Both criteria 6
    paths are tested at the tool boundary.
  - Clearing is event-driven exactly where the ticket asks (open and close), but
    see the first out-of-scope item for how wide that turned out to be.
  - Reused: the `defStructured`/`outcome` family idiom, `SKILL_REGISTRY`, the
    `openSkillsIn` derivation (untouched, and a test proves granting the note
    changes no entry's derived open state), and ticket 4's composition slot.

### Out-of-scope changes

- **Clearing fires on any successful open or close, not on a phase change or a
  phase close.** `clearStatusNote()` sits on the shared success path of both
  tools in `src/tools/gates.ts`, after every refusal and gate check. Since a
  nested discipline (`skill-creator`) opens and closes under a phase that stays
  open (`tests/integration/disclosure.test.ts` covers both directions), the
  note is also wiped when `skill-creator` opens and when it closes with the
  phase still open. The ticket says "cleared when the phase changes or closes";
  the architecture says "cleared on phase open and phase close". A nested
  `skill-creator` open is neither. Note that the **grant** release rule in
  `activeAfterClose` is nesting-aware (it rides while any skill remains open),
  so today the tool survives a nested close while the note it writes does not.
- **The grant release rule is new behaviour the spec does not state.** The
  first cut dropped the note on any close; `activeAfterClose` now keeps
  `PHASE_GRANTED_TOOLS` while `remaining.size > 0` and adds them to the
  `workflow` set so a close does not treat them as another extension's tools.
  Correct per the integration suite, but it is a rule the architecture left
  open ("`tw_open` activates it into the phase toolset", with no release
  semantics beyond "`tw_close` takes it away").
- **`docs/migration-target.yaml` gained a `promoted_skills` entry.** A suite
  test compares that list to `pi.skills`, so promoting the skill required it.
  The ticket's registration list does not name this file.
- **Five foreign test files were edited**, all pinned-surface lists that this
  ticket's own acceptance criteria change: `tests/gate-factory.test.ts`
  (`FULL_TOOL_SURFACE`, `GATED_TOOL_SURFACE`, the inactive-in-a-gated-repo
  loop), `tests/plugin.test.ts` (registration list), `tests/skills.test.ts`
  (`pi.skills` length 33 to 34 twice, `SURVIVING_TOOLS`, `SKILL_FILES`, tool
  count 41 to 42), `tests/opener-gate.test.ts` (three assertions now include
  `PHASE_GRANTED_TOOLS`, and the "every registered workflow tool is disclosed
  by some toolset" test exempts the granted list), and `tests/status-note.test.ts`
  (new). No assertion was weakened; the exemptions are reasoned in comments.
- **The store is process-global, not session-scoped.** One module-level string
  serves every session in one process. The integration tests run several
  sessions in one process, so two concurrent sessions in a single pi process
  share one note. The ticket's "two agents in one directory cannot collide" is
  about processes and still holds; sessions inside one process are not
  separated. The previous ticket set the same kind of precedent with
  `liveContext` on the entry.
- **A comment in `src/pi.ts` overstates what registers in a gated repo.** It
  says "the status surfaces it feeds register in both states too", but
  `tw_effort_state` is not in `GATED_REGISTERED_TOOLS` and does not register in
  a gated repo. Cosmetic, but the comment is load-bearing prose for the next
  reader.
- **Criterion 2's open-path clearing is not isolated by its test.** `the note
  inside an open phase > opening a different phase clears the note` closes
  `implement-ticket` (which already clears) before opening `wayfinder`, so the
  open-path `clearStatusNote()` would pass even if it were removed. The
  behaviour is correct in the code; the test does not prove it. Same for the
  nested cases above: nothing pins them either way.
- `docs/tasks/state.yaml` is dirty in the worktree from the dispatch pointer,
  not from this ticket. No file from this ticket reached `docs/tasks/**`.

### Ticket doc update needed?

**Yes.** Append to `## Implementation notes`:

- Where the code lives: `src/status-note.ts` (the store: `STATUS_NOTE_BOUND`
  120, `normalizeStatusNote`, `currentStatusNote`, `setStatusNote`,
  `clearStatusNote`, one module-level string, no filesystem import),
  `tw_status_note` in `src/tools/status.ts`, `STATUS_NOTE_TOOL` and
  `PHASE_GRANTED_TOOLS` in `src/disclosure.ts`, the grant and the two
  `clearStatusNote()` calls plus the nesting-aware `activeAfterClose` rule in
  `src/tools/gates.ts`, the note slot in `src/live-line.ts`, the gated
  registration in `src/pi.ts`.
- Clearing is wired to the open and close tools' shared success path, so it
  fires for a nested `skill-creator` open and close as well as for a phase
  change. If that is not wanted, the clear belongs behind an
  `openPhase`-changed / `remaining.size === 0` check.
- The grant release rule: `PHASE_GRANTED_TOOLS` rides while any skill remains
  open and is released with the last close; it joins no toolset, so the
  open-set derivation is untouched.
- The note is read by direct import in `refreshLiveLine`, not through a new
  parameter, unlike ticket 5's `children` source.
- Redraw comes from the existing `tw_*` `tool_execution_end` listener, so the
  tool itself draws nothing.
- Registration: the note is in `GATED_REGISTERED_TOOLS` (inactive) as well as
  the full ungated surface, so `tw_open`'s grant never names an unregistered
  tool in a work repo.
- `docs/migration-target.yaml`'s `promoted_skills` is load-bearing (a suite test
  compares it to `pi.skills`), so a promoted skill needs an entry there too.

### User attention needed?

**Yes**, on two points.

1. **A nested `skill-creator` open or close wipes the note.** The ticket's rule
   is "cleared when the phase changes or closes"; the implementation clears on
   any successful open or close. Practically: you write a note, open
   `skill-creator` to author a skill inside the phase, and the note is gone even
   though the phase did not change, while the note *tool* stays granted because
   the release rule is nesting-aware. Either narrow the clear to a real phase
   change (and pin it with a test that opens a phase without a preceding
   close), or accept the wider rule and say so in the ticket doc.
2. **The note refresh seam diverges from the recorded contract.** The
   architecture says tickets 5 and 6 each add one hook to `refreshLiveLine` and
   the end-of-effort pass unifies them. Ticket 5 added a `children` parameter;
   ticket 6 imports the store directly. Composition is unaffected, but the
   end-of-effort pass now has one parameter and one module import to reconcile,
   and a test cannot substitute a note source the way it substitutes a child
   source. Nothing is broken; it is a seam the plan expected to be uniform.
