---
type: ticket
subtype: feature
title: One in-flight shape and one one-line helper
status: deprecated
workflow_state: done
blocked_by: []
size: s
---

Two shapes are declared more than once, and one helper is copied.

- The in-flight artifact shape exists as `LiveLineArtifact` in `src/core/status-line.ts`, as an inline `{ slug: string; type: string }` in `src/live-line.ts`, and as `ArtifactRow` in `src/core/phase-state.ts`.
- The whitespace-collapse one-liner `.replace(/\s+/g, " ").trim()` now appears five times: `src/status-note.ts`, `src/subagent-client.ts`, and three pre-existing places in `src/core/changesets.ts` and `src/tools/effort.ts`.

## What to build

One definition each, without changing behaviour.

- Extract a named one-line `ArtifactRef { slug: string; type: string }` (or reuse the closest existing shape) and have `LiveLineArtifact`, the `live-line.ts` inline shape and `ArtifactRow` refer to it instead of re-declaring it. Keep `ArtifactRow`'s other fields where they are.
- Extract one `oneLine(text: unknown): string` helper (whitespace collapsed, trimmed) and call it from the five sites. Put it where the existing pure text helpers live; do not create a new module for one function unless no existing one fits.
- Change no behaviour and no rendered string. The existing tests are the guard.

## Acceptance criteria

- [ ] The in-flight artifact shape has one named definition, and the three sites refer to it.
- [ ] The whitespace-collapse helper has one definition and five call sites.
- [ ] The whole suite passes unchanged, with no assertion loosened.
- [ ] No rendered string differs before and after.

## Context

- `src/core/status-line.ts`, `src/live-line.ts`, `src/core/phase-state.ts` for the shape.
- `src/status-note.ts`, `src/subagent-client.ts`, `src/core/changesets.ts`, `src/tools/effort.ts` for the one-liner.
- `docs/testing.md` holds the repo's test conventions.

## Implementation notes

`ArtifactRef { slug, type }` now lives in `src/core/phase-state.ts`; `ArtifactRow` extends it, `src/live-line.ts` types `inFlight` as `ArtifactRef | null`, and `src/core/status-line.ts` keeps its public name as `type LiveLineArtifact = ArtifactRef` so nothing loses an export.

`oneLine(value: unknown)` now lives in `src/core/shape.ts` beside `text()`: whitespace runs collapse to one space, ends trim, non-strings read as `""`. Five call sites use it (`status-note.ts`, `subagent-client.ts`, `changesets.ts` twice, `effort.ts`), and the two private copies are deleted. `tests/shape.test.ts` is new with 5 tests.

`tests/skills.test.ts`'s `shape-docstring-truth` pins and the `shape.ts` docstring moved with the module's widened charter (guards plus the one-line helper); the importer list stays an exact `toEqual`, so no assertion was relaxed. Deliberately left alone: `src/live-line.ts:85` still projects slug and type explicitly, and `status-line.ts:69`'s non-trimming collapse is not one of the five sites.
