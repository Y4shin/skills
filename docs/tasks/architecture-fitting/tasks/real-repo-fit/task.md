---
type: task
subtype: prototype
title: Does the amended format show real architectural change on this repository?
status: stable
workflow_state: done
blocked_by:
- schema-amendments
---

## Single design question

Does the amended format, driven by real TypeScript extraction, show the architectural changes between an older commit of this repository and `HEAD` without hiding or inventing any?

## Alternatives worth comparing

- Fit at an older commit the operator chooses, review that fit, then diff it against `HEAD` and check whether the diff reports the changes the operator remembers.
- Fit at `HEAD` only, as a control: it tests whether a fit alone is credible, but cannot test change detection.
- Fit the fixture again under the amended format: cheap regression coverage, but it cannot answer the usefulness question.

## Smallest artifact

A throwaway script plus a fitted architecture over this repository's `src/` (26 TypeScript files at the last measurement), produced with real TypeScript extraction rather than the regex scan the previous prototype used while labelling its output `native-ts` 5.9.2. The operator picks the older commit, reviews the fit, and then reviews the diff against `HEAD`. Keep the artifacts inspectable the way `prototype/diff-update-roundtrip` did, and delete the throwaway code when the question is answered.

## Minimum regression cases

The previous prototype's 16 checks stay, plus:

- an existing `[ND]` edge stays `[ND]` across a diff
- a rejected edge stays rejected in the next diff
- a second diff with no code changes is empty
- update refuses unanswered review items
- a content-only change marks its unit as changed
- a renamed export and a new external dependency are reported
- a removed edge is reported
- a removed unit appears nowhere in the clean architecture except its history

The prototype also fixes the mechanical defects the review found: update stripped diagram text but left the removed `core/parsers` node behind, stale prose survived (the boundary text naming parsers, `cli` still describing a dependency it dropped), coverage statements were a fixed string, and parent units omitted their children's edges.

## Who must react

The operator, twice: approving the fit at the chosen older commit, and judging whether the diff shows the changes they remember.

## Decision output and dependents

Evidence that the amended format works on a real codebase, or the list of what it still hides. This unblocks `skill-surface`, which settles the modes, the reusable core and the tool boundary once the review steps and tools are known.

## Notes

## Prototype result, 2026-12-30

### Verdict

Yes: the amended format, driven by real TypeScript extraction, showed the architectural change between `v5.4.0` and HEAD without hiding or inventing any of it. The operator reviewed both gates (the fit and the diff) and judged the surface correct while noting they are not yet deep in this codebase; the point of the effort is to get that visibility.

Prototype: branch `prototype/real-repo-fit` (commits `aac00480` to `c43b7715`, pushed to origin), directory `prototype-real-repo-fit/`. Artifacts: `02-fit-reviewed/`, `03-diff/`, `04-reviewed-diff/`, `05-clean-architecture/`, plus `04-diff-report.txt` and `06-regression-report.txt`. Needs TypeScript 5.9.2 outside the repository (`ARCH_PROTO_TS`), because this repository's installed TypeScript 7.0.2 has no `createProgram` API.

### What it showed

Extraction at HEAD: 63 TypeScript files in scope, 297 internal imports, 0 unresolved, 0 diagnostics.

- Fit at `v5.4.0` (b0f18df1): four units, `core` (11 files), `plugin` (`src/pi.ts`), `disclosure`, `migration-report`; four observed unit edges, all declared; 0 unowned files.
- Diff to HEAD (3916fcf1): `core` structural (raised from the feature floor: gained 10 modules, all 11 earlier files changed, new `@changesets/*` external packages); `plugin` structural-import (src/pi.ts +522/-3536, lost `migration-report` edge, gained `loop`, `tools`, `surface`, lost `node:child_process` and `yaml`); `disclosure` structural (three new exports, registry carries the loop skills); `migration-report` fix or optimization (content only); four new units proposed (`loop`, `tools`, `surface`, `agents`); two unowned non-TypeScript files (`src/profiles/*.json`); prose recheck flags on the four pre-existing units; three open undeclared edges on `plugin`, and every observed edge of a new unit carried with its proposal.

### Review rulings and the agent's calls

- Units and ownership accepted as proposed.
- The operator's stance: fit the current architecture as it is, not a cleaned-up one; clean up later once fitted. So every open undeclared edge was accepted and written into `declared_relationships`.
- `plugin -> migration-report` was retired, since the edge no longer exists at HEAD.
- `core`: the review allowed `node:child_process` and corrected the boundary prose. The forbid rule had come from `src/pi.ts`'s own header comment ("Core modules are pure data (no file I/O)"), which is contradicted by the code at `v5.4.0` too (`core/fs-port.ts`, `core/repo-gate.ts`). The comment is the defect, not the architecture.
- `src/profiles/*.json` assigned to `core` by an added `src/profiles` selector.
- `tools/gates.ts` importing `createTools` from `../pi.js` closes a cycle with `plugin`. It was accepted as an exception, not a violation, because the source states the reason at `src/tools/gates.ts:76-79`: `tw_request_tool` refuses a tool this package does not register, so the gate family reads the entry's factory record, and the binding is a function declaration read only when a tool runs.

### Regression checks (06-regression-report.txt)

- PASS update refuses the unreviewed diff (open proposals, open undeclared edges, uncleared flags).
- PASS the clean architecture carries no review layer.
- PASS a second diff with no code changes is empty.
- PASS a newly undeclared edge appears open.
- PASS a rejected edge stays rejected in the next diff while its evidence is unchanged.
- SKIP removed unit absent from the clean copy: no unit was removed between `v5.4.0` and HEAD, so this repository has no data for it.
- Covered by the diff itself: a content-only change marks its unit changed (`migration-report`), new external dependencies are reported (`@changesets/*` in core), removed edges are reported (`plugin -> migration-report`), existing `[ND]` edges stay `[ND]` until a ruling.

### Prototype defects found and fixed while exercising it

The duplicate `## Observed` section the operator spotted (the diff appended a fresh one to the fit body, which already had one); a stale worktree reused across commits that made a second diff compare the wrong commit; undeclared-edge detection only looking at edges this diff added, fixed to cover every observed edge without a declaration. The duplicate-heading check from the earlier prototype now guards the first of these. Remaining prototype limit: the root provider inventory counts TypeScript files while ownership counts all files, so `owned` and `unowned` disagree on non-TypeScript files.

### Consequences for dependent tasks

`skill-surface` is unblocked in dependency terms and is the last planning task. The specification's model, validation, fitting, diff and update sections take the amended schema as exercised here, including the exception list, the retired declaration, prose recheck clearance and the tier floor plus raise. Rejected alternatives: fitting only at HEAD (no change detection to review) and fitting the earlier fixture again (no usefulness signal). Out of scope, recorded earlier: planned versus actual diff, an independent description, a planning gate against duplication.
