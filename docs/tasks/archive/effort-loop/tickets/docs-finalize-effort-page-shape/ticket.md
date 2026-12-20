---
type: ticket
subtype: bug
title: Restore the four-section shape of the finalize-effort docs page
status: deprecated
workflow_state: done
blocked_by: []
size: s
---

## What to build

`docs/engineering/finalize-effort.md` carries a fifth H2. Restore the four-section shape the repository requires of a finished docs page.

## Defect record

- **Expected:** `AGENTS.md` says a finished docs page carries four sections, `What it does`, `When to reach for it`, `Common questions`, and `It's working if`; `tests/skills.test.ts` pins the four H2s in order for every promoted skill's page.
- **Actual:** `docs/engineering/finalize-effort.md` has a fifth H2, `## Landing the effort branch`, at line 95 between `## What it does` and `## When to reach for it`.
- **Reproduction:** `grep -n '^## ' docs/engineering/finalize-effort.md` lists five H2 headings.

## Acceptance criteria

- The page carries exactly the four required H2 sections, in order, with the landing content folded into the section it belongs to rather than standing as its own H2.
- No em dashes; the deprecation note at the top and the `/effort-loop` preferred-path wording are unchanged.
- The docs-page structure pin in `tests/skills.test.ts` covers this page's four H2s, or a test pins them, so a fifth H2 fails the suite rather than passing silently.

## Evidence

Finding 5 of `docs/tasks/effort-loop/review.md`; `AGENTS.md` docs-page rule; `docs/engineering/finalize-effort.md:95`.

## Implementation notes

`docs/engineering/finalize-effort.md` lost the fifth H2 (`## Landing the effort branch`) and folded its paragraph into the end of `## What it does`, so the page carries exactly `What it does`, `When to reach for it`, `Common questions`, and `It's working if` in order; the top deprecation note and the `/effort-loop` wording are unchanged and no em dashes were introduced. The structure pin in `tests/skills.test.ts` (`every docs page carries the four sections in order`) now extracts every `^## ` heading and asserts exact ordered equality with `DOC_PAGE_SECTIONS` for every promoted skill's page, so any extra H2 fails the suite. The pin was strengthened in the shared promoted-skill test rather than as a finalize-effort-only assertion, which guards the whole set at no API cost.
