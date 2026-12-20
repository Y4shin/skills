---
type: ticket
subtype: bug
title: Point README, the overview router, and the loop tdd worker at /effort-loop and the real output fields
status: deprecated
workflow_state: done
blocked_by: []
size: s
---

## What to build

Three prose corrections so every reader is pointed at `/effort-loop` as the intended path and no reader is told something false about a loop worker's output.

- `README.md` `## How a request moves`: steps 5 and 6 still present `/skill:implement-ticket` and `/skill:finalize-effort` as the unmarked way a request travels, while the paragraph above calls them the deprecated fallback. The numbered steps name `/effort-loop` as the step that takes the effort from tickets to archived, and the two skills appear as the marked deprecated fallback.
- `skills/engineering/task-workflow-overview/SKILL.md`: the `### Context hygiene` paragraph says "Each `/skill:implement-ticket` run then starts fresh from the ticket", reading as though that skill is the route. Name `/effort-loop` instead, audit the rest of the file and `docs/engineering/task-workflow-overview.md` for any other spot where the two skills read as the intended path rather than the fallback, and keep the two files in sync.
- `agents/loop-tdd-worker.md`: the `## Loop differences` bullet says "Your divergence output is the envelope's `changed_paths` and `test_files` fields"; the tdd worker reports a change, not a divergence. Name the fields without the wrong label.

## Defect record

- **Expected:** a reader of the README, the overview router, or the loop tdd worker's definition is pointed at `/effort-loop` as the preferred path, and the worker's fields are described by what they are.
- **Actual:** `README.md` steps 5 and 6 list the two deprecated skills with no deprecation mark; `skills/engineering/task-workflow-overview/SKILL.md`'s context-hygiene paragraph says each `/skill:implement-ticket` run starts fresh; `agents/loop-tdd-worker.md` calls `changed_paths` and `test_files` its "divergence output".
- **Reproduction:** `sed -n '55,66p' README.md`; `grep -n "implement-ticket run" skills/engineering/task-workflow-overview/SKILL.md`; `grep -n "divergence output" agents/loop-tdd-worker.md`.

## Acceptance criteria

- README steps 5 and 6 name `/effort-loop` as the implementation and close path and mark `implement-ticket` and `finalize-effort` as the deprecated fallback.
- The overview router and its docs page hold `/effort-loop` as the intended path everywhere, including the context-hygiene paragraph.
- `agents/loop-tdd-worker.md` no longer calls the tdd worker's fields its divergence output, and `npm run agents:sync` plus the loop agent tests stay green.
- No em dashes in the touched prose; the deprecation guards in `tests/deprecation-docs.test.ts` and the docs-page structure pin keep passing.

## Implementation notes

Prose corrections so the README, the overview router, and the loop tdd worker definition name `/effort-loop` as the intended path and describe the tdd worker's fields accurately.

- `README.md` (`## How a request moves`): step 5 names `/effort-loop` as the implementation and close path; step 6 marks `/skill:implement-ticket` and `/skill:finalize-effort` as the deprecated fallback; the context-hygiene sentence after the list names `/effort-loop`.
- `skills/engineering/task-workflow-overview/SKILL.md`: the `### Context hygiene` paragraph names `/effort-loop`, and the three read-only query rows that name the two skills mark them the deprecated phase.
- `docs/engineering/task-workflow-overview.md`: the context-hygiene answer names `/effort-loop`; the query-table "It's working if" bullet mirrors the deprecation marks.
- `agents/loop-tdd-worker.md`: "Your divergence output is the envelope's `changed_paths` and `test_files` fields" is now "The change you report is the envelope's `changed_paths` and `test_files` fields".
- Tests: 7 new prose pins in `tests/deprecation-docs.test.ts` and 1 new pin in `tests/loop-agents.test.ts` forbidding the "divergence output" label.
- Divergences: the README context-hygiene sentence, the overview query rows, and the docs-page mirror were corrected under the ticket's audit clause.
- Residual: `WORKFLOW-INTERNALS.md` still describes the two deprecated phases as the flow, left unchanged because the ticket scoped the audit to the overview router and its docs page; README still opens "Seven skills move a request" over a six-step list, pre-existing wording left untouched.
- Verified: `npm test` 53 files / 2178 tests, `npm run agents:sync` in sync, both type checks clean, no em dashes in touched files.
