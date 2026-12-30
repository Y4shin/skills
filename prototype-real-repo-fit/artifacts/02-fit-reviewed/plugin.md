---
type: "unit"
id: "plugin"
parent: ""
selectors: [{"form":"path-prefix","value":"src/pi.ts"}]
declared_relationships: [{"target":"core","kind":"depends-on","label":"runs the workflow algorithms","note":"The extension entry calls core for artifacts, state, graph, migration and the gate."},{"target":"disclosure","kind":"depends-on","label":"derives the declared tool set","note":"tw_open, tw_close and tw_next read the registry and the open set from here."},{"target":"migration-report","kind":"depends-on","label":"renders the migration report","note":"tw_migrate returns the frozen report text."}]
intended_api: ["createTools","default","notifyConfigPath"]
external: {"allow":["@earendil-works/pi-ai","@earendil-works/pi-coding-agent","typebox","yaml","node:child_process","node:fs","node:os","node:path","node:url"],"forbid":[]}
undeclared_edges: []
exceptions: []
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
