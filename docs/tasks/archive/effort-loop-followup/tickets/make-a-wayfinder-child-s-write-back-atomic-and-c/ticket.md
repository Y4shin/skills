---
type: ticket
subtype: bug
title: Make a wayfinder child's write-back atomic and check the done-marking precondition before writing
status: deprecated
workflow_state: done
blocked_by: []
size: s
review_created: true
---

In `src/loop/wayfinder-command.ts`, `applyChildResult` writes a background child's result to the tree in an order that can leave partial state behind and never checks the child's map statement against `tw_mark_done`'s precondition.

Today it calls `tw_write_task_note` first, then rejects a whitespace-only `map_statement` (the guard fires only after the notes write), then appends the statement to the map's `## Decisions so far` through `tw_write_section`, and only then calls `tw_mark_done`. `tw_mark_done` refuses a planning task whose slug is not a standalone token in the map body (`src/tools/tickets.ts` around the map-reference precondition), so a child that returns a statement naming the slug only in passing, or a statement that vanishes under `oneLine`, is reported as failed in the pass while its notes and an unreferenced map line stay on disk. The next `/wayfinder` invocation re-dispatches the still-open task and appends a second line to the same section.

What to build:

- Validate the child's `map_statement` (non-empty after `oneLine`) before any write, so a bad statement writes nothing at all.
- Check the done-marking precondition before writing the notes and the map line: either verify the normalised statement makes the slug a standalone token in the map body, or verify with the same predicate `tw_mark_done` uses, and fail the child with a clear reason before touching the tree when it does not.
- Leave no partial write when the done-marking still refuses after the two writes have happened (for example, by reordering so the refusal can be predicted, or by rolling the notes and the map section back to their prior contents on failure). Name in the failure reason that the tree was left unchanged.
- Keep the child's failure surfaced in `result.failed` with the reason, as it is now.

Tests (in `tests/wayfinder-command.test.ts`): a child whose `map_statement` is whitespace-only writes no notes and no map line, and a child whose statement does not put the slug in the map leaves the map section and the task's `## Notes` exactly as they were before the invocation, while `result.failed` names the reason. Cover the refusing done-marking path, which today's stub (always returning a statement naming the slug) never reaches.

Do not change the child's structured schema (`WAYFINDER_CHILD_FIELDS_SCHEMA`) or the single-writer contract; the command still writes the notes, the map statement and the done-marking.

## Implementation notes

The wayfinder write-back now validates the child's map_statement and predicts tw_mark_done's unreferenced-map refusal before any write, so a whitespace-only or unreferenced statement touches no file and still surfaces in result.failed with `the tree was left unchanged` in the reason; the stand-alone-token predicate `referencesSlug` moved from `src/tools/tickets.ts` to `src/core/slug.ts` so the predicted refusal cannot drift from the writer's. When a writer still refuses after the notes landed, applyChildResult restores task.md and map.md to their prior bytes and appends the same phrase. tests/wayfinder-command.test.ts covers the whitespace-only, the longer-hyphenated-slug and the no-slug cases by answering the stub child with a bad statement and asserting both files' bytes; the restore path is unreachable through the precondition, so covering it needs a writer double that throws after the notes write. docs/testing.md records the pattern and the shared predicate.
