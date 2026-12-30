---
type: "unit"
id: "plugin"
parent: ""
selectors: [{"form":"path-prefix","value":"src/pi.ts"}]
declared_relationships: [{"target": "core", "kind": "depends-on", "label": "runs the workflow algorithms", "note": "The extension entry calls core for artifacts, state, graph, migration and the gate."}, {"target": "disclosure", "kind": "depends-on", "label": "derives the declared tool set", "note": "tw_open, tw_close and tw_next read the registry and the open set from here."}]
intended_api: ["createTools","default","notifyConfigPath"]
external: {"allow":["@earendil-works/pi-ai","@earendil-works/pi-coding-agent","typebox","yaml","node:child_process","node:fs","node:os","node:path","node:url"],"forbid":[]}
undeclared_edges: [{"target": "loop", "status": "open", "reason": "observed at HEAD: 6 reference sites (src/pi.ts:43 ./loop/command.js, src/pi.ts:737 registerLoopCommand, src/pi.ts:44 ./loop/wayfinder-command.js)."}, {"target": "surface", "status": "open", "reason": "observed at HEAD: 15 reference sites (src/pi.ts:42 ./status.js, src/pi.ts:733 registerEffortStatus, src/pi.ts:45 ./live-line.js)."}, {"target": "tools", "status": "open", "reason": "observed at HEAD: 27 reference sites (src/pi.ts:33 ./tools/artifacts.js, src/pi.ts:102 artifactTools, src/pi.ts:34 ./tools/effort.js)."}]
exceptions: []
retired_declarations: [{"target":"migration-report","reason":"no longer observed at HEAD; retired at review"}]
prose_basis: "70fb6a99845d"
prose_recheck: {"status":"cleared","how":"prose edited at this diff: Responsibility no longer claims the tool handlers, relationship sections updated","source_basis":"70fb6a99845d"}
---
# plugin <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#b45309"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">◆</text></svg> <b>STRUCTURAL-IMPORT</b></span> <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#a16207"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">!</text></svg> <b>PROSE RECHECK</b></span>

## Responsibility

The single extension entry: registers the tw_* tools, the lifecycle hooks and the commands, and owns the extension wiring. <mark>The tool handlers live in tools; the status surface lives in surface.</mark>

## Boundary

No workflow algorithms and no disclosure rules; it composes core, disclosure and migration-report and does the I/O around them.

## Rationale

One entry point keeps the extension surface in one reviewable place while the pure parts stay testable elsewhere.

## Owns

- the tw_* tool registrations and their arguments
- the lifecycle hooks for pi-subagents and pi-telemetry checks
- all file reads and writes and the subprocess spawns

## Does not own

- artifact, state, graph and migration algorithms (core)
- the skill registry and the open and close rules (disclosure)
- the migration report text (migration-report)

## Provides

- the extension entry (default) and its tool factory (createTools)
- the notify config path helper

## Relationship: core (depends-on)

The extension entry calls core for artifacts, state, graph, migration and the gate.

## Relationship: disclosure (depends-on)

tw_open, tw_close and tw_next read the registry and the open set from here.

## Observed

<div data-arch-note="true"><b>Edge removed</b>: plugin no longer depends on <b>migration-report</b>; the declaration was retired at HEAD. Three observed edges are new and undeclared: <b>loop</b>, <b>surface</b>, <b>tools</b>.</div>
- depends on disclosure: 3 reference sites (src/pi.ts:30 imports ./disclosure.js, src/pi.ts:168 uses GATED_SKILL_NAMES, src/pi.ts:216 uses GATED_SKILL_NAMES)
- depends on core: 7 reference sites (src/pi.ts:31 imports ./core/repo-gate.js, src/pi.ts:502 uses ResolveGateResult, src/pi.ts:509 uses ResolveGateResult)
- ± <mark>depends on tools: 27 reference sites (src/pi.ts:33 imports ./tools/artifacts.js, src/pi.ts:102 uses artifactTools, src/pi.ts:34 imports ./tools/effort.js)</mark>
- ± <mark>depends on surface: 15 reference sites (src/pi.ts:42 imports ./status.js, src/pi.ts:733 uses registerEffortStatus, src/pi.ts:45 imports ./live-line.js)</mark>
- ± <mark>depends on loop: 6 reference sites (src/pi.ts:43 imports ./loop/command.js, src/pi.ts:737 uses registerLoopCommand, src/pi.ts:44 imports ./loop/wayfinder-command.js)</mark>
- owned files: 1
- external packages: @earendil-works/pi-ai (1), @earendil-works/pi-coding-agent (1), node:fs (1), node:os (1), node:path (1), node:url (1), typebox (1)
- ± <mark>coverage: 63 in-scope files parsed, 0 unresolved internal imports</mark>
