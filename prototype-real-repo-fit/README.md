# Prototype: real-repo-fit (THROWAWAY)

Throwaway prototype for the planning task `architecture-fitting/tasks/real-repo-fit`.
It asks one question: does the amended architecture format, driven by real
TypeScript extraction, show the architectural changes between `v5.4.0` and HEAD
of this repository without hiding or inventing any?

Nothing here is production code.

- `lib/extract.mjs`: real extraction with a TypeScript 5.x program and checker
  (needs `typescript@5.9.2`; path in `ARCH_PROTO_TS`, default
  `/home/patric/.cache/skills-prototypes/deps/node_modules/typescript`).
- `fit.mjs`: fits an architecture at `proposal.json`'s `base_ref` from the
  authored proposal plus extraction facts, into `artifacts/NN-name/`.
- `artifacts/01-fit-proposed/`: the fit as proposed for review.
- `artifacts/02-fit-reviewed/`: the fit after the operator's review (units
  unchanged; `node:child_process` allowed in `core` and the boundary prose
  corrected, since the gate legitimately spawns git).
- `diff.mjs`: the diff and update steps (added after the fit review).
