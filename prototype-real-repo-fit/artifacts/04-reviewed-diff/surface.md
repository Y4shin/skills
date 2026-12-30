---
type: "unit"
id: "surface"
parent: ""
selectors: [{"form":"path-prefix","value":"src/live-line.ts"},{"form":"path-prefix","value":"src/status-note.ts"},{"form":"path-prefix","value":"src/status.ts"},{"form":"path-prefix","value":"src/subagent-client.ts"},{"form":"path-prefix","value":"src/warning.ts"}]
declared_relationships: [{"target":"core","kind":"depends-on","label":"uses core","note":"Declared at review from 40 observed reference sites (src/status-note.ts:22 imports ./core/shape.js, src/status-note.ts:43 uses cutTo, src/status-note.ts:43 uses oneLine)."},{"target":"disclosure","kind":"depends-on","label":"uses disclosure","note":"Declared at review from 2 observed reference sites (src/live-line.ts:21 imports ./disclosure.js, src/live-line.ts:70 uses openSkillsIn)."},{"target":"loop","kind":"depends-on","label":"uses loop","note":"Declared at review from 2 observed reference sites (src/live-line.ts:34 imports ./loop/journal.js, src/live-line.ts:235 uses spendTotals)."},{"target":"tools","kind":"depends-on","label":"uses tools","note":"Declared at review from 9 observed reference sites (src/live-line.ts:42 imports ./tools/support.js, src/live-line.ts:88 uses loadState, src/live-line.ts:96 uses resolveEffort)."}]
intended_api: []
external: {"allow":[],"forbid":[]}
undeclared_edges: []
exceptions: []
change: {"category":"new","op":"added-unit"}
---
# surface

## Responsibility

The operator-facing surface: the live status line, the memory-only status note, the /effort-status command, the subagent child client and the one warning seam.

## Boundary

Renders state and forwards notifications; it computes no workflow state and writes no artifact.

## Rationale

The operator's view is one concern with one refresh path, kept apart from the tools that change state.

## Relationship: core (depends-on)

Declared at review from 40 observed reference sites (src/status-note.ts:22 imports ./core/shape.js, src/status-note.ts:43 uses cutTo, src/status-note.ts:43 uses oneLine).

## Relationship: disclosure (depends-on)

Declared at review from 2 observed reference sites (src/live-line.ts:21 imports ./disclosure.js, src/live-line.ts:70 uses openSkillsIn).

## Relationship: loop (depends-on)

Declared at review from 2 observed reference sites (src/live-line.ts:34 imports ./loop/journal.js, src/live-line.ts:235 uses spendTotals).

## Relationship: tools (depends-on)

Declared at review from 9 observed reference sites (src/live-line.ts:42 imports ./tools/support.js, src/live-line.ts:88 uses loadState, src/live-line.ts:96 uses resolveEffort).

## Observed

- depends on core: 40 reference sites (src/status-note.ts:22 imports ./core/shape.js, src/status-note.ts:43 uses cutTo, src/status-note.ts:43 uses oneLine)
- depends on disclosure: 2 reference sites (src/live-line.ts:21 imports ./disclosure.js, src/live-line.ts:70 uses openSkillsIn)
- depends on loop: 2 reference sites (src/live-line.ts:34 imports ./loop/journal.js, src/live-line.ts:235 uses spendTotals)
- depends on tools: 9 reference sites (src/live-line.ts:42 imports ./tools/support.js, src/live-line.ts:88 uses loadState, src/live-line.ts:96 uses resolveEffort)
- owned files: 5
- external packages: @earendil-works/pi-coding-agent (3)
- coverage: 63 in-scope files parsed, 0 unresolved internal imports
