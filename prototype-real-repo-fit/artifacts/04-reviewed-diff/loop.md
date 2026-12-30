---
type: "unit"
id: "loop"
parent: ""
selectors: [{"form":"path-prefix","value":"src/loop"}]
declared_relationships: [{"target":"core","kind":"depends-on","label":"uses core","note":"Declared at review from 340 observed reference sites (src/loop/deviations.ts:13 imports ../core/shape.js, src/loop/deviations.ts:79 uses oneLine, src/loop/deviations.ts:160 uses numberOrNull)."},{"target":"tools","kind":"depends-on","label":"uses tools","note":"Declared at review from 103 observed reference sites (src/loop/delegation.ts:17 imports ../tools/support.js, src/loop/delegation.ts:94 uses DelegationEventBus, src/loop/delegation.ts:859 uses findRoot)."},{"target":"disclosure","kind":"depends-on","label":"uses disclosure","note":"Declared at review from 4 observed reference sites (src/loop/handback.ts:11 imports ../disclosure.js, src/loop/handback.ts:76 uses HAND_BACK_CLOSE_TOOLS, src/loop/wayfinder-command.ts:38 imports ../disclosure.js)."},{"target":"surface","kind":"depends-on","label":"uses surface","note":"Declared at review from 11 observed reference sites (src/loop/handback.ts:19 imports ../warning.js, src/loop/handback.ts:50 uses WarningMessage, src/loop/handback.ts:55 uses WarningMessageOptions)."}]
intended_api: []
external: {"allow":[],"forbid":[]}
undeclared_edges: []
exceptions: []
change: {"category":"new","op":"added-unit"}
---
# loop

## Responsibility

The effort loop: the ticket chain, the command gate, the review loop, the recovery ladder and the run journal.

## Boundary

Drives the chain and keeps the journal; artifacts, graph and state stay in core.

## Rationale

The loop is its own package so an effort can be driven, repaired and resumed without the extension entry.

## Relationship: core (depends-on)

Declared at review from 340 observed reference sites (src/loop/deviations.ts:13 imports ../core/shape.js, src/loop/deviations.ts:79 uses oneLine, src/loop/deviations.ts:160 uses numberOrNull).

## Relationship: tools (depends-on)

Declared at review from 103 observed reference sites (src/loop/delegation.ts:17 imports ../tools/support.js, src/loop/delegation.ts:94 uses DelegationEventBus, src/loop/delegation.ts:859 uses findRoot).

## Relationship: disclosure (depends-on)

Declared at review from 4 observed reference sites (src/loop/handback.ts:11 imports ../disclosure.js, src/loop/handback.ts:76 uses HAND_BACK_CLOSE_TOOLS, src/loop/wayfinder-command.ts:38 imports ../disclosure.js).

## Relationship: surface (depends-on)

Declared at review from 11 observed reference sites (src/loop/handback.ts:19 imports ../warning.js, src/loop/handback.ts:50 uses WarningMessage, src/loop/handback.ts:55 uses WarningMessageOptions).

## Observed

- depends on core: 340 reference sites (src/loop/deviations.ts:13 imports ../core/shape.js, src/loop/deviations.ts:79 uses oneLine, src/loop/deviations.ts:160 uses numberOrNull)
- depends on tools: 103 reference sites (src/loop/delegation.ts:17 imports ../tools/support.js, src/loop/delegation.ts:94 uses DelegationEventBus, src/loop/delegation.ts:859 uses findRoot)
- depends on disclosure: 4 reference sites (src/loop/handback.ts:11 imports ../disclosure.js, src/loop/handback.ts:76 uses HAND_BACK_CLOSE_TOOLS, src/loop/wayfinder-command.ts:38 imports ../disclosure.js)
- depends on surface: 11 reference sites (src/loop/handback.ts:19 imports ../warning.js, src/loop/handback.ts:50 uses WarningMessage, src/loop/handback.ts:55 uses WarningMessageOptions)
- owned files: 23
- external packages: @earendil-works/pi-coding-agent (2), node:crypto (1), node:fs (9), node:os (1), node:path (8), node:url (1)
- coverage: 63 in-scope files parsed, 0 unresolved internal imports
