---
type: ticket
subtype: feature
title: In-memory status note tool, hidden by default, with its teaching skill
status: stable
workflow_state: ready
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
