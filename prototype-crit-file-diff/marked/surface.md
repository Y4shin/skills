---
type: "unit"
id: "surface"
parent: ""
selectors: [{"form":"path-prefix","value":"src/live-line.ts"},{"form":"path-prefix","value":"src/status-note.ts"},{"form":"path-prefix","value":"src/status.ts"},{"form":"path-prefix","value":"src/subagent-client.ts"},{"form":"path-prefix","value":"src/warning.ts"}]
declared_relationships: []
intended_api: []
external: {"allow":[],"forbid":[]}
undeclared_edges: [{"target": "core", "status": "open", "reason": "observed at HEAD: 40 observed reference sites (src/status-note.ts:22 imports ./core/shape.js, src/status-note.ts:43 uses cutTo, src/status-note.ts:43 uses oneLine)."}, {"target": "disclosure", "status": "open", "reason": "observed at HEAD: 2 observed reference sites (src/live-line.ts:21 imports ./disclosure.js, src/live-line.ts:70 uses openSkillsIn)."}, {"target": "loop", "status": "open", "reason": "observed at HEAD: 2 observed reference sites (src/live-line.ts:34 imports ./loop/journal.js, src/live-line.ts:235 uses spendTotals)."}, {"target": "tools", "status": "open", "reason": "observed at HEAD: 9 observed reference sites (src/live-line.ts:42 imports ./tools/support.js, src/live-line.ts:88 uses loadState, src/live-line.ts:96 uses resolveEffort)."}]
exceptions: []
prose_basis: "ab2da5f7db01"
---
# surface <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#1e7e34"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">+</text></svg> <b>NEW</b></span>

## Responsibility

The operator-facing surface: the live status line, the memory-only status note, the /effort-status command, the subagent child client and the one warning seam.

## Boundary

Renders state and forwards notifications; it computes no workflow state and writes no artifact.

## Rationale

The operator's view is one concern with one refresh path, kept apart from the tools that change state.

## Observed

- depends on core: 40 reference sites (src/status-note.ts:22 imports ./core/shape.js, src/status-note.ts:43 uses cutTo, src/status-note.ts:43 uses oneLine)
- depends on disclosure: 2 reference sites (src/live-line.ts:21 imports ./disclosure.js, src/live-line.ts:70 uses openSkillsIn)
- depends on loop: 2 reference sites (src/live-line.ts:34 imports ./loop/journal.js, src/live-line.ts:235 uses spendTotals)
- depends on tools: 9 reference sites (src/live-line.ts:42 imports ./tools/support.js, src/live-line.ts:88 uses loadState, src/live-line.ts:96 uses resolveEffort)
- owned files: 5
- external packages: @earendil-works/pi-coding-agent (3)
- coverage: 63 in-scope files parsed, 0 unresolved internal imports
