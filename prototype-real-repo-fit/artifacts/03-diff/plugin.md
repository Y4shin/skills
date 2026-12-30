---
type: "unit"
id: "plugin"
parent: ""
selectors: [{"form":"path-prefix","value":"src/pi.ts"}]
declared_relationships: [{"target":"core","kind":"depends-on","label":"runs the workflow algorithms","note":"The extension entry calls core for artifacts, state, graph, migration and the gate."},{"target":"disclosure","kind":"depends-on","label":"derives the declared tool set","note":"tw_open, tw_close and tw_next read the registry and the open set from here."},{"target":"migration-report","kind":"depends-on","label":"renders the migration report","note":"tw_migrate returns the frozen report text."}]
intended_api: ["createTools","default","notifyConfigPath"]
external: {"allow":["@earendil-works/pi-ai","@earendil-works/pi-coding-agent","typebox","yaml","node:child_process","node:fs","node:os","node:path","node:url"],"forbid":[]}
undeclared_edges: [{"target":"loop","status":"open","reason":"observed at HEAD: 6 reference sites (src/pi.ts:43 ./loop/command.js, src/pi.ts:737 registerLoopCommand, src/pi.ts:44 ./loop/wayfinder-command.js)"},{"target":"surface","status":"open","reason":"observed at HEAD: 15 reference sites (src/pi.ts:42 ./status.js, src/pi.ts:733 registerEffortStatus, src/pi.ts:45 ./live-line.js)"},{"target":"tools","status":"open","reason":"observed at HEAD: 27 reference sites (src/pi.ts:33 ./tools/artifacts.js, src/pi.ts:102 artifactTools, src/pi.ts:34 ./tools/effort.js)"}]
exceptions: []
change: {"category":"structural-import","records":[{"scope":"content","note":"changed files: src/pi.ts (+522/-3536)"},{"scope":"external","op":"remove","names":["node:child_process","yaml"]},{"scope":"edges","op":"add","target":"loop"},{"scope":"edges","op":"add","target":"surface"},{"scope":"edges","op":"add","target":"tools"},{"scope":"edges","op":"remove","target":"migration-report"}]}
prose_recheck: ["facts changed in this diff"]
---
# plugin

## Responsibility

The single extension entry: registers the tw_* tools, the lifecycle hooks and the commands, and owns every file write and process spawn.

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

## Relationship: migration-report (depends-on)

tw_migrate returns the frozen report text.

## Observed

- depends on core: 189 reference sites (src/pi.ts:24 imports ./core/frontmatter.js, src/pi.ts:247 uses parse, src/pi.ts:270 uses Document)
- depends on disclosure: 22 reference sites (src/pi.ts:42 imports ./disclosure.js, src/pi.ts:116 uses GATED_SKILL_NAMES, src/pi.ts:160 uses GATED_SKILL_NAMES)
- depends on migration-report: 2 reference sites (src/pi.ts:57 imports ./migrate-report.js, src/pi.ts:3170 uses renderMigrationReport)
- owned files: 1
- external packages: @earendil-works/pi-ai (1), @earendil-works/pi-coding-agent (1), node:child_process (1), node:fs (1), node:os (1), node:path (1), node:url (1), typebox (1), yaml (1)
- external rules: all observed packages allowed
- coverage: 14 in-scope files parsed, 0 unresolved internal imports

## Observed

- depends on disclosure: 3 reference sites (src/pi.ts:30 imports ./disclosure.js, src/pi.ts:168 uses GATED_SKILL_NAMES, src/pi.ts:216 uses GATED_SKILL_NAMES)
- depends on core: 7 reference sites (src/pi.ts:31 imports ./core/repo-gate.js, src/pi.ts:502 uses ResolveGateResult, src/pi.ts:509 uses ResolveGateResult)
- depends on tools: 27 reference sites (src/pi.ts:33 imports ./tools/artifacts.js, src/pi.ts:102 uses artifactTools, src/pi.ts:34 imports ./tools/effort.js)
- depends on surface: 15 reference sites (src/pi.ts:42 imports ./status.js, src/pi.ts:733 uses registerEffortStatus, src/pi.ts:45 imports ./live-line.js)
- depends on loop: 6 reference sites (src/pi.ts:43 imports ./loop/command.js, src/pi.ts:737 uses registerLoopCommand, src/pi.ts:44 imports ./loop/wayfinder-command.js)
- owned files: 1
- external packages: @earendil-works/pi-ai (1), @earendil-works/pi-coding-agent (1), node:fs (1), node:os (1), node:path (1), node:url (1), typebox (1)
- coverage: 63 in-scope files parsed, 0 unresolved internal imports
