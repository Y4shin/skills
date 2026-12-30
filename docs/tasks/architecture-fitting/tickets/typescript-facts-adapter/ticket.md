---
type: ticket
subtype: feature
title: Native TypeScript facts adapter
status: deprecated
workflow_state: done
blocked_by: []
size: l
---

## What to build

The production native TypeScript adapter behind the shared fact schema: exact semantic declarations, imports, resolved bindings, usages with their containing functions and methods, export status, and visibility, within a measured coverage.

It runs in-process on a pinned TypeScript 5.x runtime of its own, independent of the target repository's compiler version and independent of the TypeScript the package builds with. Built-in module imports are normalized rather than reported unresolved. External package sources are coverage-reported and not extracted as target declarations. Non-literal dynamic imports stay unresolved. Reference queries are batched or cached so a real repository stays affordable.

Coverage and gaps come out as facts: what was analyzed, what was skipped, and what stayed unresolved, each with the adapter's producer and tier.

## Acceptance criteria

- [ ] The known-answer fixture set passes: barrels, two-level and renamed re-exports, export visibility, nested containing methods and arrow functions, unresolved imports, dynamic imports and same-name isolation.
- [ ] Built-in imports are normalized and never counted unresolved; external package sources are reported as coverage, not as target declarations.
- [ ] Usages carry their containing function or method, and the same-name fixtures produce no cross-file claim they cannot support.
- [ ] A run against this repository completes with zero unresolved imports and records its coverage and gaps.
- [ ] Raw usage evidence is aggregated with sampled or paged detail, never one mandatory in-memory document.

## Blocked by

- `fact-schema-provider-workspace`

Superseded by typescript-semantic-facts.
