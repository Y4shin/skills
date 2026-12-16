---
type: ticket
subtype: feature
title: In-memory status note tool, hidden by default, with its teaching skill
status: deprecated
workflow_state: done
blocked_by:
- live-line-derived-segment
size: m
---

## What to build

A model can write one short note onto the same live line, and a skill teaches it when to do so.

Inside a workflow the note is appended after the derived segments and the child segment, and cleared when the phase changes or closes. Outside a workflow it is the whole line, so a session in a repository with no workflow still has somewhere to say what it is doing. It is held in memory only: never written to disk, so two agents in one directory cannot collide and a repository without the workflow needs no setup.

The tool is not declared to the model by default. It is reachable from a codemod script, and opening any workflow phase activates it into that phase's toolset so a workflow skill can call it directly and close takes it away again. The text is bounded and stripped to a single line.

`status-notes` is a new promoted, model-invoked skill: it explains when the note applies, how to phrase one, and what it must not be used for (restating derived facts, narrating routine steps). It ships with the package and documentation like every other promoted skill.

## Acceptance criteria

- [ ] Inside an open phase, a note appears after the derived segment and is cleared when the phase closes.
- [ ] A note set while the phase is open is cleared when a different phase opens.
- [ ] Outside any workflow skill, a note becomes the whole line, and clearing it clears the line.
- [ ] The note tool is not in the tool list a model sees by default, and no workflow phase's derived open state changes because of it.
- [ ] A codemod script can call it, and an open phase can call it directly.
- [ ] Text longer than the bound is truncated and a multi-line note collapses to one line.
- [ ] Nothing the note tool writes reaches the filesystem; a test asserts it holds state in memory only.
- [ ] `status-notes` exists as a promoted skill: `package.json` entry, top-level README reference, bucket README line, docs page, overview-router mention, and the skills test green.
- [ ] The tool and the skill are documented in the surface the package already documents.

## Blocked by

- `live-line-derived-segment`: the note is the last slot in the composition that ticket defines, and its clearing follows the phase open and close events that ticket wires.

## Implementation notes

An in-memory status note now shares the live line. `src/status-note.ts` holds one module-level string, with `STATUS_NOTE_BOUND` (120), `normalizeStatusNote` (whitespace collapsed to a single trimmed line, cut at the bound), `setStatusNote` (empty clears), `currentStatusNote` and `clearStatusNote`; it imports nothing from `node:fs`, so two agents in one directory cannot collide and a repository with no workflow needs no setup. `tw_status_note` joins the `tw_*` status family in `src/tools/status.ts` with no `activeByDefault`, so a model's default tool list does not carry it.

It is reachable two ways: a codemod script can execute it with no session-bound tool set, and `tw_open` grants `PHASE_GRANTED_TOOLS` (the note alone, in `src/disclosure.ts`) to every open phase while `tw_close` releases it. `refreshLiveLine` passes `currentStatusNote()` into the composition's `note` slot, so inside an open phase the note is drawn after the derived segments and the children; outside any workflow it is the whole line and null clears it.

Clearing is wired to the open and close tools' shared success path in `src/tools/gates.ts`, so it fires for any successful open or close, including a nested `skill-creator` open and close under a phase that stays open, not only for a real phase change. The grant release rule is nesting-aware: `PHASE_GRANTED_TOOLS` rides while any skill remains open and is released with the last close, and it joins no toolset, so the open-set derivation is untouched. If the wider clearing is not wanted, the clear belongs behind an `openPhase`-changed or `remaining.size === 0` check.

Registration: the note is in `GATED_REGISTERED_TOOLS` (inactive) as well as the full ungated surface, so a `tw_open` grant never names an unregistered tool in a work repo. `docs/migration-target.yaml`'s `promoted_skills` is load-bearing (a suite test compares it to `pi.skills`), so a promoted skill needs an entry there too. The note is read by direct import in `refreshLiveLine`, not through a new parameter, unlike ticket 5's `children` source; redraw comes from the existing `tw_*` `tool_execution_end` listener, so the tool itself draws nothing.

`status-notes` shipped as a new promoted, model-invoked skill with its `package.json` entry, top-level and bucket README lines, `docs/engineering/status-notes.md`, the `docs/migration-target.yaml` entry, an overview-router mention, and README and `WORKFLOW-INTERNALS.md` coverage of the tool.

Tests: `tests/status-note.test.ts` (16 tests) covers the note inside an open phase, clearing on a different phase's open, the whole-line case outside any workflow (including a repository with no `docs/tasks` tree), default-invisibility, "granting it changes no phase's derived open state" over every registry entry, both reach paths, the bound and line collapsing, and memory-only holding (tree byte-identical after set, change and clear, no file carries the text). Four foreign surface-list test files were widened by the ticket's own criteria, with no assertion weakened. The full suite (1740 tests) passes on the merge target.

Residual risk: whether the note reads well on a real footer in a live session is the operator's check, not a test gap. Criterion 2's open-path clearing is not isolated by its test, because the test closes the previous phase first, so the open-path clear would pass even if removed.

Correction recorded at the end-of-effort review: the note is cleared on a real phase change only. `src/tools/gates.ts:596` and `:686` guard the clear on `openPhase(next) !== openPhase(active)`, so a nested `skill-creator` open and close under a phase that stays open does not clear the note. The earlier prose in this ticket's body and its first implementation note overstated the clear as firing on any successful open or close; the module docstring and `review.md` describe the code correctly.
