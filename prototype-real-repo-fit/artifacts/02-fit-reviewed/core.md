---
type: "unit"
id: "core"
parent: ""
selectors: [{"form":"path-prefix","value":"src/core"}]
declared_relationships: []
intended_api: ["parse","dump","fromFrontmatter","findAnomalies","dependencyLevels","migrate","resolveGate","FsPort"]
external: {"allow":["yaml","node:fs","node:path","node:os","node:child_process"],"forbid":[]}
undeclared_edges: []
exceptions: []
---
# core

## Responsibility

The shared workflow domain: artifact and frontmatter handling, the workflow state document, the effort dependency graph, the schema migration engine, the repository gate, and the file-system port that carries the migration's tree access.

## Boundary

No pi wiring, no tool registration and no skill text. Process spawning and file access stay behind the repository gate and the file-system port.

## Rationale

These algorithms are pure or go through a port, so tools, hooks and the migration can reuse them without the extension entry.

## Owns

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
- owned files: 11
- external packages: node:child_process (1), node:fs (2), node:os (1), node:path (2), yaml (2)
- external rules: all observed packages allowed
- coverage: 14 in-scope files parsed, 0 unresolved internal imports
