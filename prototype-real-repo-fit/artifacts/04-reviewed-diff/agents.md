---
type: "unit"
id: "agents"
parent: ""
selectors: [{"form":"path-prefix","value":"src/agents"}]
declared_relationships: [{"target":"core","kind":"depends-on","label":"uses core","note":"Declared at review from 6 observed reference sites (src/agents/loop-agent-sources.ts:19 imports ../core/deviation-report.js, src/agents/loop-agent-sources.ts:152 uses DEVIATION_SECTIONS, src/agents/loop-agent-sources.ts:153 uses DEVIATION_SECTIONS)."},{"target":"loop","kind":"depends-on","label":"uses loop","note":"Declared at review from 22 observed reference sites (src/agents/loop-agent-sources.ts:20 imports ../loop/delegation.js, src/agents/loop-agent-sources.ts:43 uses JsonSchema, src/agents/loop-agent-sources.ts:80 uses JsonSchema)."}]
intended_api: []
external: {"allow":[],"forbid":[]}
undeclared_edges: []
exceptions: []
change: {"category":"new","op":"added-unit"}
---
# agents

## Responsibility

The packaged agent sources the loop dispatches, with their per-procedure prompts.

## Boundary

Prompt and procedure sources only; the dispatch itself belongs to loop.

## Rationale

Agent text is edited by writers, so it lives in its own unit rather than inside the loop code.

## Relationship: core (depends-on)

Declared at review from 6 observed reference sites (src/agents/loop-agent-sources.ts:19 imports ../core/deviation-report.js, src/agents/loop-agent-sources.ts:152 uses DEVIATION_SECTIONS, src/agents/loop-agent-sources.ts:153 uses DEVIATION_SECTIONS).

## Relationship: loop (depends-on)

Declared at review from 22 observed reference sites (src/agents/loop-agent-sources.ts:20 imports ../loop/delegation.js, src/agents/loop-agent-sources.ts:43 uses JsonSchema, src/agents/loop-agent-sources.ts:80 uses JsonSchema).

## Observed

- depends on core: 6 reference sites (src/agents/loop-agent-sources.ts:19 imports ../core/deviation-report.js, src/agents/loop-agent-sources.ts:152 uses DEVIATION_SECTIONS, src/agents/loop-agent-sources.ts:153 uses DEVIATION_SECTIONS)
- depends on loop: 22 reference sites (src/agents/loop-agent-sources.ts:20 imports ../loop/delegation.js, src/agents/loop-agent-sources.ts:43 uses JsonSchema, src/agents/loop-agent-sources.ts:80 uses JsonSchema)
- owned files: 1
- external packages: node:fs (1), node:path (1), node:url (1)
- coverage: 63 in-scope files parsed, 0 unresolved internal imports
