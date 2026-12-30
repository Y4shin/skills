# Prototype: real-repo-fit (THROWAWAY)

Throwaway prototype for the planning task `architecture-fitting/tasks/real-repo-fit`.
It asks one question: does the amended architecture format, driven by real
TypeScript extraction, show the architectural changes between `v5.4.0` and HEAD
of this repository without hiding or inventing any?

Nothing here is production code.

- `lib/extract.mjs`: real extraction with a TypeScript 5.x program and checker
  (needs `typescript@5.9.2` at `ARCH_PROTO_TS`, installed outside the repo).
- `fit.mjs` + `proposal.json`: fit an architecture at `base_ref` from the
  authored proposal plus extraction facts.
- `diff.mjs`: the diff step under the amended schema (change records, tier
  floors and raises, open undeclared edges, prose recheck flags, proposals).
- `review.mjs`: applies the operator's review rulings, runs the update step
  (validate and strip the review layer), and runs the minimum regression cases.
- `artifacts/02-fit-reviewed/`: the fit at `v5.4.0` after review.
- `artifacts/03-diff/`: the complete diff copy at HEAD.
- `artifacts/04-reviewed-diff/`: the diff after the review rulings.
- `artifacts/05-clean-architecture/`: the clean authoritative architecture.
- `artifacts/04-diff-report.txt` and `artifacts/06-regression-report.txt`.
