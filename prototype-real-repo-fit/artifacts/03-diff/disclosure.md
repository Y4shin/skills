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
change: {"category":"structural","raised":"the registry gained the loop and wayfinder skills and their toolsets","records":[{"scope":"content","note":"changed files: src/disclosure.ts (+164/-20)"},{"scope":"exports","op":"add","names":["HAND_BACK_CLOSE_TOOLS","PHASE_GRANTED_TOOLS","STATUS_NOTE_TOOL"]}]}
prose_recheck: ["facts changed in this diff"]
---
# disclosure

## Responsibility

The open and close engine behind tw_open, tw_close and tw_next: the skill registry with toolset declarations and symmetric exclusivity, the declared-set computation, and the open-set derivation from the active tool set.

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
- external rules: all observed packages allowed
- coverage: 14 in-scope files parsed, 0 unresolved internal imports

## Observed

- no outgoing dependency on another unit
- owned files: 1
- external packages: typebox (1)
- coverage: 63 in-scope files parsed, 0 unresolved internal imports
