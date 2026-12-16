---
type: ticket
subtype: feature
title: tw_effort_state draws the same block inside an answer
status: stable
workflow_state: ready
blocked_by:
- effort-status-command
size: m
---

## What to build

When the operator asks where an effort stands, the model answers from artifacts instead of prose: a new tool returns one line naming the effort, its current phase and the position in it, and the same tool call draws the full timeline block in the transcript through its result renderer.

The model pays one line of context. The operator sees the same block the command draws, from the same renderer, so the two surfaces cannot disagree. Effort resolution and refusals are the command's: same resolver, same wording for a missing or ambiguous name.

## Acceptance criteria

- [ ] The tool returns a single-line text result naming the effort, the current phase and the position.
- [ ] The tool's result renderer draws the same block the command draws, from the same pure renderer.
- [ ] A missing or ambiguous effort returns the same refusal the command gives, as an error result that carries the candidates.
- [ ] An archived effort renders as fully through.
- [ ] The tool appears in the package's tool surface, with a description that says when to call it, and in its documentation.
- [ ] A test asserts the text payload is one line and that the structured result carries the full phase state.

## Blocked by

- `effort-status-command`: there is one renderer, and the command introduces it. Building the tool first would duplicate the block.
