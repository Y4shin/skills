---
type: "unit"
id: "migration-report"
parent: ""
selectors: [{"form":"path-prefix","value":"src/migrate-report.ts"}]
declared_relationships: [{"target": "core", "kind": "depends-on", "label": "renders the migration report", "note": "The report renderer takes the report type the migration engine produces."}]
intended_api: ["renderMigrationReport"]
external: {"allow":[],"forbid":[]}
undeclared_edges: []
exceptions: []
prose_basis: "a9bcb5288e6b"
prose_recheck: {"status":"cleared","how":"acknowledged: prose states only the frozen report text, no numeric claim","source_basis":"a9bcb5288e6b"}
---
# migration-report <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#6b7280"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">~</text></svg> <b>FIX/OPT</b></span> <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#a16207"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">!</text></svg> <b>PROSE RECHECK</b></span>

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

- ± <mark>depends on core: 2 reference sites (src/migrate-report.ts:9 imports ./core/migrate.js, src/migrate-report.ts:12 uses MigrateReport)</mark>
- owned files: 1
- external packages: none
- ± <mark>coverage: 63 in-scope files parsed, 0 unresolved internal imports</mark>
