---
type: ticket
subtype: feature
title: Native TypeScript facts adapter
status: stable
workflow_state: done
blocked_by:
- fact-schema-provider-workspace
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

## Implementation notes

Landed the native TypeScript facts adapter at `src/arch/providers/typescript/` (`index.ts` adapter, `extract.ts` per-file extraction, `runtime.ts` the pinned runtime), re-exported from `src/arch/providers/index.ts` as `typescriptAdapter(options?: { maxUsagesPerFile? })` with `TYPESCRIPT_LANGUAGE`, `TYPESCRIPT_RUNTIME`, `typescriptProvenance` and `TypeScriptAdapterOptions`; it runs one in-process program on the npm alias `typescript5: npm:typescript@5.9.3`, distinct from the build compiler (`typescript@^7.0.2`), at tier E1 and producer `typescript`.
It reads the target's `tsconfig.json` options with a file-walk fallback, resolves imports, bindings and usages through the type checker in one cached pass with `containing` scopes, normalizes builtins to `node:*`, keeps non-literal dynamic imports unresolved, skips external package sources as `external-source` gaps, and aggregates usages with a per-file cap of 1000 (`usage-sampled` gap). Tests are `tests/arch-typescript.test.ts` over `tests/fixtures/arch-typescript/`; the runtime pin reads `package.json` and `node_modules/typescript5/package.json`.
A later ticket should know three landed deviations: a bare specifier that resolves nowhere is still classified `external` with a synthesised `node_modules/<name>` path and no gap, so the zero-unresolved repository run does not prove a dependency is installed; `usage-sampled` and `external-source` gaps live in `facts.gaps`/`file.gaps` only and leave coverage `complete: true`; and the provider seam re-exports `typescriptAdapter` while `treesitterAdapter` remains only on its deep path, so `fit-over-codebase` imports the two from different paths.
