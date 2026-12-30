---
type: "unit"
id: "agents"
parent: ""
selectors: [{"form":"path-prefix","value":"src/agents"}]
declared_relationships: []
intended_api: []
external: {"allow":[],"forbid":[]}
undeclared_edges: [{"target": "core", "status": "open", "reason": "observed at HEAD: 6 observed reference sites (src/agents/loop-agent-sources.ts:19 imports ../core/deviation-report.js, src/agents/loop-agent-sources.ts:152 uses DEVIATION_SECTIONS, src/agents/loop-agent-sources.ts:153 uses DEVIATION_SECTIONS)."}, {"target": "loop", "status": "open", "reason": "observed at HEAD: 22 observed reference sites (src/agents/loop-agent-sources.ts:20 imports ../loop/delegation.js, src/agents/loop-agent-sources.ts:43 uses JsonSchema, src/agents/loop-agent-sources.ts:80 uses JsonSchema)."}]
exceptions: []
prose_basis: "329b675c524e"
---
# agents <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#1e7e34"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">+</text></svg> <b>NEW</b></span>

## Responsibility

The packaged agent sources the loop dispatches, with their per-procedure prompts.

## Boundary

Prompt and procedure sources only; the dispatch itself belongs to loop.

## Rationale

Agent text is edited by writers, so it lives in its own unit rather than inside the loop code.

## Observed

- depends on core: 6 reference sites (src/agents/loop-agent-sources.ts:19 imports ../core/deviation-report.js, src/agents/loop-agent-sources.ts:152 uses DEVIATION_SECTIONS, src/agents/loop-agent-sources.ts:153 uses DEVIATION_SECTIONS)
- depends on loop: 22 reference sites (src/agents/loop-agent-sources.ts:20 imports ../loop/delegation.js, src/agents/loop-agent-sources.ts:43 uses JsonSchema, src/agents/loop-agent-sources.ts:80 uses JsonSchema)
- owned files: 1
- external packages: node:fs (1), node:path (1), node:url (1)
- coverage: 63 in-scope files parsed, 0 unresolved internal imports
