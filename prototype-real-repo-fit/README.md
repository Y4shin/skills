# Prototype: real-repo-fit (THROWAWAY)

Throwaway prototype for the planning task `architecture-fitting/tasks/real-repo-fit`.
It asks one question: does the amended architecture format, driven by real
TypeScript extraction, show the architectural changes between `v5.4.0` and HEAD
of this repository without hiding or inventing any?

Nothing here is production code.

- `lib/extract.mjs`: real extraction with a TypeScript 5.x program and checker
  (needs `typescript@5.9.2` at `ARCH_PROTO_TS`).
- `fit.mjs` + `proposal.json`: fit an architecture at `base_ref` from the
  authored proposal plus extraction facts.
- `diff.mjs`: the diff step under the amended schema.
- `artifacts/02-fit-reviewed/`: the fit after the operator's review (units
  unchanged; `node:child_process` allowed in `core` and its boundary prose
  corrected, since the repository gate legitimately spawns git).
- `artifacts/03-diff/`: the complete diff copy at HEAD.
- `artifacts/04-diff-report.txt`: the one-screen summary.
