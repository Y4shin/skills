---
type: "unit"
id: "core"
parent: ""
selectors: [{"form":"path-prefix","value":"src/core"},{"form":"path-prefix","value":"src/profiles"}]
declared_relationships: []
intended_api: ["parse","dump","fromFrontmatter","findAnomalies","dependencyLevels","migrate","resolveGate","FsPort"]
external: {"allow":["yaml","node:fs","node:path","node:os","node:child_process","@changesets/apply-release-plan","@changesets/assemble-release-plan","@changesets/changelog-git","@changesets/config","@changesets/git","@changesets/read","@changesets/types","@changesets/write","@manypkg/get-packages","node:module","node:url"],"forbid":[]}
undeclared_edges: []
exceptions: []
prose_basis: "50a04409c7fd"
prose_recheck: {"status":"cleared","how":"prose edited at this diff: Responsibility, Owns and Observed refreshed","source_basis":"50a04409c7fd"}
---
# core <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#c0392b"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">▲</text></svg> <b>STRUCTURAL</b></span> <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#a16207"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">!</text></svg> <b>PROSE RECHECK</b></span>

## Responsibility

The shared workflow domain: artifact and frontmatter handling, the workflow state document, the effort dependency graph, the schema migration engine, the repository gate, and the file-system port that carries the migration's tree access. <mark>Since the fit commit it also carries the changeset reading, the repository profile handling and the loop's state and phase modules.</mark>

## Boundary

No pi wiring, no tool registration and no skill text. Process spawning and file access stay behind the repository gate and the file-system port.

## Rationale

These algorithms are pure or go through a port, so tools, hooks and the migration can reuse them without the extension entry.

## Owns

- <mark>the changeset entries, the git profile and the loop state and phase documents</mark>
- artifact validation, frontmatter parsing and the workflow state document
- the effort dependency graph and its frontier computation
- the schema migration engine and its tree port
- the repository gate and origin reading
- text encoding and slug rules
- the git queries the repository gate runs

## Does not own

- tool registration, lifecycle hooks and file writes (plugin)
- the skill registry and the declared and open tool sets (disclosure)
- the migration report text (migration-report)

## Provides

- artifact and frontmatter helpers (parse, dump, fromFrontmatter, findAnomalies)
- workflow state reading and writing
- the effort dependency graph (dependencyLevels, effortFrontier)
- the migration engine (migrate, verifyStagedWrite)
- the repository gate (resolveGate, readGateConfig) and the FsPort adapter

## Observed

- no outgoing dependency on another unit
- ± <mark>owned files: 21</mark>
- ± <mark>external packages: @changesets/apply-release-plan (1), @changesets/assemble-release-plan (1), @changesets/changelog-git (1), @changesets/config (1), @changesets/git (1), @changesets/read (1), @changesets/types (1), @changesets/write (1), @manypkg/get-packages (1), node:child_process (1), node:fs (4), node:module (1), node:os (1), node:path (5), node:url (2), yaml (2)</mark>
- ± <mark>coverage: 63 in-scope files parsed, 0 unresolved internal imports</mark>
