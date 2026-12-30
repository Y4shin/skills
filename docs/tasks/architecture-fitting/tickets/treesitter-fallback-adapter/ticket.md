---
type: ticket
subtype: feature
title: Tree-sitter WASM fallback facts adapter
status: deprecated
workflow_state: done
blocked_by: []
size: l
---

## What to build

The language-agnostic fallback behind the shared fact schema: one owned Tree-sitter query layer over the WASM runtime, with pinned TypeScript, Go and Python grammars whose versions, licences and checksums are recorded, and no compiler or native build toolchain.

It gives exact declarations, ranges, raw imports and aliases, containing scopes, visibility with its rule or an explicit unknown, and explicit unresolved cross-file symbol bindings. Package paths and Go `internal/` reachability are path-derived inference carrying the lowest evidence tier. Name matching is never used to invent a binding. Parse failures are reported as coverage gaps. Raw usage evidence is aggregated, paged or sampled.

## Acceptance criteria

- [ ] The 28 known-answer checks across TypeScript, Go and Python pass, including visibility, aliases, relative imports, `__all__`, underscore conventions, scopes and `internal/` reachability at the lowest tier.
- [ ] The name-matching refusal cases pass: where the fallback cannot prove a binding it emits no cross-file claim, including the same-name traps.
- [ ] A parse failure is recorded as a coverage gap with its file and grammar version, never as an empty result.
- [ ] Every fact carries its producer, grammar provenance and tier; path-derived claims are labelled as such.
- [ ] Runtime and grammar footprint stay within the measured range, and the grammars ship pinned with checksums and licences.

## Blocked by

- `fact-schema-provider-workspace`

Superseded by treesitter-facts-adapter.
