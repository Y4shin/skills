---
type: "unit"
id: "loop"
parent: ""
selectors: [{"form":"path-prefix","value":"src/loop"}]
declared_relationships: []
intended_api: []
external: {"allow":[],"forbid":[]}
undeclared_edges: [{"target": "core", "status": "open", "reason": "observed at HEAD: 340 observed reference sites (src/loop/deviations.ts:13 imports ../core/shape.js, src/loop/deviations.ts:79 uses oneLine, src/loop/deviations.ts:160 uses numberOrNull)."}, {"target": "tools", "status": "open", "reason": "observed at HEAD: 103 observed reference sites (src/loop/delegation.ts:17 imports ../tools/support.js, src/loop/delegation.ts:94 uses DelegationEventBus, src/loop/delegation.ts:859 uses findRoot)."}, {"target": "disclosure", "status": "open", "reason": "observed at HEAD: 4 observed reference sites (src/loop/handback.ts:11 imports ../disclosure.js, src/loop/handback.ts:76 uses HAND_BACK_CLOSE_TOOLS, src/loop/wayfinder-command.ts:38 imports ../disclosure.js)."}, {"target": "surface", "status": "open", "reason": "observed at HEAD: 11 observed reference sites (src/loop/handback.ts:19 imports ../warning.js, src/loop/handback.ts:50 uses WarningMessage, src/loop/handback.ts:55 uses WarningMessageOptions)."}]
exceptions: []
prose_basis: "d0fbf99b34c6"
---
# loop <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#1e7e34"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">+</text></svg> <b>NEW</b></span>

## Responsibility

The effort loop: the ticket chain, the command gate, the review loop, the recovery ladder and the run journal.

## Boundary

Drives the chain and keeps the journal; artifacts, graph and state stay in core.

## Rationale

The loop is its own package so an effort can be driven, repaired and resumed without the extension entry.

## Observed

- depends on core: 340 reference sites (src/loop/deviations.ts:13 imports ../core/shape.js, src/loop/deviations.ts:79 uses oneLine, src/loop/deviations.ts:160 uses numberOrNull)
- depends on tools: 103 reference sites (src/loop/delegation.ts:17 imports ../tools/support.js, src/loop/delegation.ts:94 uses DelegationEventBus, src/loop/delegation.ts:859 uses findRoot)
- depends on disclosure: 4 reference sites (src/loop/handback.ts:11 imports ../disclosure.js, src/loop/handback.ts:76 uses HAND_BACK_CLOSE_TOOLS, src/loop/wayfinder-command.ts:38 imports ../disclosure.js)
- depends on surface: 11 reference sites (src/loop/handback.ts:19 imports ../warning.js, src/loop/handback.ts:50 uses WarningMessage, src/loop/handback.ts:55 uses WarningMessageOptions)
- owned files: 23
- external packages: @earendil-works/pi-coding-agent (2), node:crypto (1), node:fs (9), node:os (1), node:path (8), node:url (1)
- coverage: 63 in-scope files parsed, 0 unresolved internal imports
