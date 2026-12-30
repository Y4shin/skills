---
type: "unit"
id: "tools"
parent: ""
selectors: [{"form":"path-prefix","value":"src/tools"}]
declared_relationships: [{"target":"core","kind":"depends-on","label":"uses core","note":"Declared at review from 256 observed reference sites (src/tools/support.ts:28 imports ../core/frontmatter.js, src/tools/support.ts:110 uses parse, src/tools/support.ts:148 uses Document)."},{"target":"surface","kind":"depends-on","label":"uses surface","note":"Declared at review from 18 observed reference sites (src/tools/support.ts:48 imports ../warning.js, src/tools/support.ts:684 uses WarningMessage, src/tools/support.ts:685 uses WarningMessageOptions)."},{"target":"loop","kind":"depends-on","label":"uses loop","note":"Declared at review from 8 observed reference sites (src/tools/release.ts:30 imports ../loop/provider.js, src/tools/release.ts:184 uses shortPullRequestBody, src/tools/release.ts:186 uses shortPullRequestBody)."},{"target":"disclosure","kind":"depends-on","label":"uses disclosure","note":"Declared at review from 28 observed reference sites (src/tools/gates.ts:25 imports ../disclosure.js, src/tools/gates.ts:89 uses openSkillsIn, src/tools/gates.ts:117 uses SkillEntry)."},{"target":"migration-report","kind":"depends-on","label":"uses migration-report","note":"Declared at review from 2 observed reference sites (src/tools/gates.ts:34 imports ../migrate-report.js, src/tools/gates.ts:1146 uses renderMigrationReport)."},{"target":"plugin","kind":"depends-on","label":"reads the registered tool names","note":"Declared at review from 2 observed reference sites (src/tools/gates.ts:79 imports ../pi.js, src/tools/gates.ts:677 uses createTools)."}]
intended_api: []
external: {"allow":[],"forbid":[]}
undeclared_edges: []
exceptions: [{"target":"plugin","rule":"no dependency cycle between units","reason":"tw_request_tool refuses a tool this package does not register, so the gate family reads createTools() from the entry; the binding is a function declaration read only when a tool runs, so the cycle is bound by then (src/tools/gates.ts:76-79)."}]
change: {"category":"new","op":"added-unit"}
---
# tools

## Responsibility

The tw_* tool implementations split out of the plugin: artifacts, deprecation, effort, feedback, gates, release, skill-creator, status and tickets.

## Boundary

Tool handlers only; shared algorithms stay in core.

## Rationale

One module per tool keeps the plugin small without moving algorithms out of core.

## Relationship: core (depends-on)

Declared at review from 256 observed reference sites (src/tools/support.ts:28 imports ../core/frontmatter.js, src/tools/support.ts:110 uses parse, src/tools/support.ts:148 uses Document).

## Relationship: surface (depends-on)

Declared at review from 18 observed reference sites (src/tools/support.ts:48 imports ../warning.js, src/tools/support.ts:684 uses WarningMessage, src/tools/support.ts:685 uses WarningMessageOptions).

## Relationship: loop (depends-on)

Declared at review from 8 observed reference sites (src/tools/release.ts:30 imports ../loop/provider.js, src/tools/release.ts:184 uses shortPullRequestBody, src/tools/release.ts:186 uses shortPullRequestBody).

## Relationship: disclosure (depends-on)

Declared at review from 28 observed reference sites (src/tools/gates.ts:25 imports ../disclosure.js, src/tools/gates.ts:89 uses openSkillsIn, src/tools/gates.ts:117 uses SkillEntry).

## Relationship: migration-report (depends-on)

Declared at review from 2 observed reference sites (src/tools/gates.ts:34 imports ../migrate-report.js, src/tools/gates.ts:1146 uses renderMigrationReport).

## Relationship: plugin (depends-on)

Declared at review from 2 observed reference sites (src/tools/gates.ts:79 imports ../pi.js, src/tools/gates.ts:677 uses createTools).

## Observed

- depends on core: 256 reference sites (src/tools/support.ts:28 imports ../core/frontmatter.js, src/tools/support.ts:110 uses parse, src/tools/support.ts:148 uses Document)
- depends on surface: 18 reference sites (src/tools/support.ts:48 imports ../warning.js, src/tools/support.ts:684 uses WarningMessage, src/tools/support.ts:685 uses WarningMessageOptions)
- depends on loop: 8 reference sites (src/tools/release.ts:30 imports ../loop/provider.js, src/tools/release.ts:184 uses shortPullRequestBody, src/tools/release.ts:186 uses shortPullRequestBody)
- depends on disclosure: 28 reference sites (src/tools/gates.ts:25 imports ../disclosure.js, src/tools/gates.ts:89 uses openSkillsIn, src/tools/gates.ts:117 uses SkillEntry)
- depends on migration-report: 2 reference sites (src/tools/gates.ts:34 imports ../migrate-report.js, src/tools/gates.ts:1146 uses renderMigrationReport)
- depends on plugin: 2 reference sites (src/tools/gates.ts:79 imports ../pi.js, src/tools/gates.ts:677 uses createTools)
- owned files: 10
- external packages: node:child_process (1), node:fs (5), node:path (7), node:url (1), typebox (8), yaml (1)
- coverage: 63 in-scope files parsed, 0 unresolved internal imports
