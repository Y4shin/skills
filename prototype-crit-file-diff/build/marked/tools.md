---
type: "unit"
id: "tools"
parent: ""
selectors: [{"form":"path-prefix","value":"src/tools"}]
declared_relationships: []
intended_api: []
external: {"allow":[],"forbid":[]}
undeclared_edges: [{"target": "core", "status": "open", "reason": "observed at HEAD: 256 observed reference sites (src/tools/support.ts:28 imports ../core/frontmatter.js, src/tools/support.ts:110 uses parse, src/tools/support.ts:148 uses Document)."}, {"target": "surface", "status": "open", "reason": "observed at HEAD: 18 observed reference sites (src/tools/support.ts:48 imports ../warning.js, src/tools/support.ts:684 uses WarningMessage, src/tools/support.ts:685 uses WarningMessageOptions)."}, {"target": "loop", "status": "open", "reason": "observed at HEAD: 8 observed reference sites (src/tools/release.ts:30 imports ../loop/provider.js, src/tools/release.ts:184 uses shortPullRequestBody, src/tools/release.ts:186 uses shortPullRequestBody)."}, {"target": "disclosure", "status": "open", "reason": "observed at HEAD: 28 observed reference sites (src/tools/gates.ts:25 imports ../disclosure.js, src/tools/gates.ts:89 uses openSkillsIn, src/tools/gates.ts:117 uses SkillEntry)."}, {"target": "migration-report", "status": "open", "reason": "observed at HEAD: 2 observed reference sites (src/tools/gates.ts:34 imports ../migrate-report.js, src/tools/gates.ts:1146 uses renderMigrationReport)."}, {"target": "plugin", "status": "open", "reason": "observed at HEAD: 2 observed reference sites (src/tools/gates.ts:79 imports ../pi.js, src/tools/gates.ts:677 uses createTools)."}]
exceptions: [{"target":"plugin","rule":"no dependency cycle between units","reason":"tw_request_tool refuses a tool this package does not register, so the gate family reads createTools() from the entry; the binding is a function declaration read only when a tool runs, so the cycle is bound by then (src/tools/gates.ts:76-79)."}]
prose_basis: "30d768ab4d48"
---
# tools <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#1e7e34"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">+</text></svg> <b>NEW</b></span>

## Responsibility

The tw_* tool implementations split out of the plugin: artifacts, deprecation, effort, feedback, gates, release, skill-creator, status and tickets.

## Boundary

Tool handlers only; shared algorithms stay in core.

## Rationale

One module per tool keeps the plugin small without moving algorithms out of core.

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
