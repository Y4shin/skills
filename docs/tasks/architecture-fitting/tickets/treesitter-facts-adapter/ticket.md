---
type: ticket
subtype: feature
title: Tree-sitter WASM fallback facts adapter
status: stable
workflow_state: done
blocked_by:
- fact-schema-provider-workspace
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

## Implementation notes

Landed the Tree-sitter WASM fallback at `src/arch/providers/treesitter/` serving TypeScript, Go and Python, with the three grammar WASMs plus `web-tree-sitter@0.27.2` pinned by version, MIT licence, byte size and SHA-256, and no native build toolchain; the shared fact schema in `src/arch/fact.ts` gained optional `Provenance.grammar`, `DeclarationFact.endLine`, `ImportFact.aliases`/`kind`/`reason`/`derivedFrom`, `UsageFact.reason`/`count` and `PackageFact.derivedFrom`. The decision that mattered: exact syntax is E2, only Go `internal/` reachability and path-derived package facts are E3, and a path-proved import resolution is E2 labelled `derivedFrom: "path"`, so consumers must read `derivedFrom` and not tier alone; name matching never invents a binding, and a parse failure keeps partial facts while recording a gap with file and grammar version. A later ticket must import the fallback from the deep path `src/arch/providers/treesitter/index.js` (not re-exported from the provider seam), note that files in languages no pinned grammar claims are neither analyzed nor reported, and that `tests/fixtures/` is ignored by Prettier and `tsconfig.test.json` while `*.wasm` is declared binary in `.gitattributes`.
