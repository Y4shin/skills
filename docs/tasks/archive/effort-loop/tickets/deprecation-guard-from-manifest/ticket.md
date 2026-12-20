---
type: ticket
subtype: bug
title: Derive the deprecation guard's skill list from the manifest
status: deprecated
workflow_state: done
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

## Implementation notes

`tests/deprecation-docs.test.ts` no longer pins the deprecated skills with the hand-written `OLD_SKILLS` literal. A `promotedSkills()` helper reads `package.json` `pi.skills` into `{ skill, dir, page }` entries (dir from the manifest entry, skill from its basename, docs page from the promoted bucket layout), `marksDeprecated()` filters those whose `SKILL.md` `description:` starts with a quoted `Deprecated`, and one test asserts that derived set equals the settled two-skill pin (`implement-ticket`, `finalize-effort`), so a third deprecated skill or a removed stale entry fails loudly. Every per-skill assertion now iterates the derived set: description prefix, first body paragraph, shipped-and-reachable, docs-page top, the avoid-word prose scan, and the router-ordering check that `/skill:<name>` appears in the overview only after `/effort-loop`. No skill prose, docs page, or manifest entry changed.
