---
type: ticket
subtype: feature
title: /effort-status renders an effort's timeline into the transcript
status: stable
workflow_state: ready
blocked_by:
- extract-phase-state
size: m
---

## What to build

An operator can type `/effort-status <effort>` and read the state of that effort as a rendered timeline in the transcript, at no context cost and with no model turn.

The block shows the effort's phases in order, each marked through, current or not started, and the current phase expanded into its artifacts with their states (which tickets are done, which is next, what is running). An archived effort renders as fully through. An ambiguous or unknown name produces a clear refusal naming the candidates, never a guess.

The command appends a custom entry and registers the renderer that draws it, which is what keeps the block out of model context. The renderer is a pure function from the phase state to lines, so the same function can draw the tool path later.

## Acceptance criteria

- [ ] Running the command for a live effort appends one rendered block to the transcript.
- [ ] Running it adds no message to the model context and starts no turn.
- [ ] The block lists every phase in order with a distinguishable mark per state.
- [ ] The current phase lists its artifacts, with done, next and in-flight visible.
- [ ] A live effort resolves before an archived one of the same name.
- [ ] A missing or ambiguous effort produces a refusal that names the candidates and changes nothing.
- [ ] An archived effort renders, and shows every phase as through.
- [ ] The renderer is a pure function tested on its string output for a through, a current and a not-started phase.
- [ ] The command appears in the package's documented command surface.

## Blocked by

- `extract-phase-state`: the block's marks must come from the one phase-state module, not from a second reading of the tree.
