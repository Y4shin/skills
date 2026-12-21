---
type: ticket
subtype: feature
title: Context-aware main-thread prompt builder
status: stable
workflow_state: ready
blocked_by: [prompt-layers]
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
