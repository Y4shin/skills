---
type: ticket
subtype: feature
title: Context-aware main-thread prompt builder
status: deprecated
workflow_state: done
blocked_by:
- prompt-layers
size: m
---

## What to build

A second prompt builder, for prompts the extension injects into the main thread
(the wayfinder command's instructions). It composes from the same block library
as the sub-agent builder, is context aware, and tracks in memory for the session
which layer blocks it has already sent: a block already sent is skipped, a fresh
session sends everything, and the task layer is always sent. It also injects the
concrete effort into the markdown instruction files it loads, so the resource
files stop being plain prose.

## Acceptance criteria

- [ ] The first injection in a session sends the effort block, the phase-and-role block and the task block.
- [ ] A later injection in the same session skips the blocks already sent and still sends the task layer.
- [ ] A fresh session sends everything again.
- [ ] The effort's concrete values appear in the loaded instruction text.
- [ ] The block text comes from the shared library, not from a second copy.

## Blocked by

- `prompt-layers`

## Implementation notes

Landed `src/loop/main-thread-prompt.ts`: `createMainThreadPromptBuilder()` returns one builder per session (`compose`, `sentBlocks`, `reset`) that composes the library's three blocks, skips the stable block ids (`effort:<slug>`, `phase:<phase>:<role>`) the session already sent, and always re-emits the task block. `injectEffort` and `loadInstructionFile` substitute the wayfinder resources' `<effort>`, `<effort-slug>` and `<task-slug>` tokens literally, leaving an absent value and the model-facing `<...>` prose placeholders alone. Decision: the builder orders its own task pointers (`effort:`, the six effort-stable keys, `ticket:`, the volatile keys) and keeps a by-hand copy of `steps.ts`'s `EFFORT_STABLE_POINTERS` and `renderPointer` because `composeTask` stays private, so a new effort-stable key must be added in both modules. `/wayfinder` should hold one builder per Pi session and pass the resource path as `instructionFile` with the resource stem (`grilling`, `reconcile`) as `role`; the new `oneLine` import also forced updating `src/core/shape.ts`'s docstring and the `shape-docstring-truth` pin in `tests/skills.test.ts`.
