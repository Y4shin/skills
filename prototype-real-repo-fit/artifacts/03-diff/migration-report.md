---
type: "unit"
id: "migration-report"
parent: ""
selectors: [{"form":"path-prefix","value":"src/migrate-report.ts"}]
declared_relationships: [{"target":"core","kind":"depends-on","label":"renders the migration report","note":"The report renderer takes the report type the migration engine produces."}]
intended_api: ["renderMigrationReport"]
external: {"allow":[],"forbid":[]}
undeclared_edges: []
exceptions: []
change: {"category":"fix or optimization","records":[{"scope":"content","note":"changed files: src/migrate-report.ts (+4/-1)"}]}
prose_recheck: ["facts changed in this diff"]
---
# migration-report

## Responsibility

The frozen rendering of the migration report that tw_migrate returns.

## Boundary

Renders a report it is handed; the migration itself belongs to core.

## Rationale

The report text is pinned by a parity decision, so it is kept apart from the engine that produces the data.

## Owns

- the migration report text and its formatting

## Does not own

- detecting the vintage and migrating the tree (core)

## Provides

- renderMigrationReport

## Relationship: core (depends-on)

The report renderer takes the report type the migration engine produces.

## Observed

- depends on core: 2 reference sites (src/migrate-report.ts:9 imports ./core/migrate.js, src/migrate-report.ts:11 uses MigrateReport)
- owned files: 1
- external packages: none
- external rules: all observed packages allowed
- coverage: 14 in-scope files parsed, 0 unresolved internal imports

## Observed

- depends on core: 2 reference sites (src/migrate-report.ts:9 imports ./core/migrate.js, src/migrate-report.ts:12 uses MigrateReport)
- owned files: 1
- external packages: none
- coverage: 63 in-scope files parsed, 0 unresolved internal imports
