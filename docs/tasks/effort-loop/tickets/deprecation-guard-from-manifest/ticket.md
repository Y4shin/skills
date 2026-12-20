---
type: ticket
subtype: bug
title: Derive the deprecation guard's skill list from the manifest
status: stable
workflow_state: ready
blocked_by: []
size: s
---

## What to build

`tests/deprecation-docs.test.ts` pins the two deprecated skills as a hand-written literal. Derive the set from `package.json` `pi.skills` so the guard covers every deprecated skill and cannot go stale.

## Defect record

- **Expected:** the repository rule is that a presence pin is derived from `package.json` `pi.skills`, never a hardcoded list, and a static keep-list gets a bidirectional consistency test.
- **Actual:** `tests/deprecation-docs.test.ts:45` declares `OLD_SKILLS` as a two-entry literal, so a third skill whose description starts with `Deprecated` fails no test, and a removed skill would leave a stale entry.
- **Reproduction:** mark any other promoted skill's description with the `Deprecated:` prefix: no test fails.

## Acceptance criteria

- The guard derives the promoted skill set from `package.json` `pi.skills`, selects the ones whose description marks them deprecated, and asserts that set equals the expected two so a third deprecated skill fails loudly.
- Each deprecated skill keeps its description, docs-page top, and router-ordering assertions.
- The suite stays green with no change to the two skills' prose.

## Evidence

Finding 6 of `docs/tasks/effort-loop/review.md`; `AGENTS.md` manifest-derived pin rule; `tests/deprecation-docs.test.ts:45`.
