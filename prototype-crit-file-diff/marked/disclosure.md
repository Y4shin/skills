---
type: "unit"
id: "disclosure"
parent: ""
selectors: [{"form":"path-prefix","value":"src/disclosure.ts"}]
declared_relationships: []
intended_api: ["SKILL_REGISTRY","ALWAYS_DECLARED","CLOSER","assertDerivableOpenSets","buildOpenParameters","openSkillsIn"]
external: {"allow":["typebox"],"forbid":["node:fs","node:child_process"]}
undeclared_edges: []
exceptions: []
prose_basis: "889995e6b009"
prose_recheck: {"status":"cleared","how":"prose edited at this diff: Responsibility names the loop and wayfinder skills","source_basis":"889995e6b009"}
---
# disclosure <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#c0392b"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">▲</text></svg> <b>STRUCTURAL</b></span> <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#a16207"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">!</text></svg> <b>PROSE RECHECK</b></span>

## Responsibility

The open and close engine behind tw_open, tw_close and tw_next: the skill registry with toolset declarations and symmetric exclusivity, the declared-set computation, and the open-set derivation from the active tool set. <mark>The registry now also carries the loop and wayfinder skills and their toolsets.</mark>

## Boundary

Pure data and pure functions; all file I/O and pi wiring live in plugin.

## Rationale

One data table per skill keeps disclosure rules reviewable and lets the engine be checked without a running extension.

## Owns

- the skill registry: toolsets, always-declared tools, the closer and the symmetric exclusivity table
- the declared-set and open-set computations
- the open and close argument validation

## Does not own

- registering tools and carrying out the open and close calls (plugin)

## Provides

- the skill registry data (SKILL_REGISTRY, ALWAYS_DECLARED, CLOSER)
- the declared and open set derivation (openSkillsIn, buildOpenParameters)
- consistency checks over the registry (assertDerivableOpenSets)

## Observed

- no outgoing dependency on another unit
- owned files: 1
- external packages: typebox (1)
- ± <mark>coverage: 63 in-scope files parsed, 0 unresolved internal imports</mark>
