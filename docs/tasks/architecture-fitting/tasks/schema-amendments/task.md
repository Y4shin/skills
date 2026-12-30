---
type: task
subtype: grilling
title: Amend the architecture schema after the prototype review
status: stable
workflow_state: done
blocked_by: []
---

## Decision to settle

Seven questions an external review of the `diff-update-roundtrip` prototype raised about the settled architecture schema. The review agrees with the format and its direction (authored intent, observed facts and review markup kept apart, strict ownership, mechanical update) and asks for amendments, not a redesign. The answers amend the `architecture-schema` result and unblock `real-repo-fit`.

## Parent decisions it depends on

`architecture-schema` settled the layout, selectors, authored and generated sections, change tiers, and the `[U]` and `[ND]` diagram styling. `non-negotiables` settled clean-`HEAD` analysis, guided fitting, stable assignments, and update as markup removal. `diff-update-roundtrip` validated the format and the round trip only; it did not validate change detection, real extraction or usefulness.

## Questions to settle

1. What are the exact statuses for undeclared edges, and where are the decisions stored?
2. How does an accepted exception differ from a declared relationship, in the data and in the diagram?
3. Which external dependencies are recorded: all, only selected ones, or only those covered by a rule?
4. Are `owns`, `does not own` and `provides` new front-matter fields, or fixed parts of the existing prose sections?
5. How does `provides` relate to `intended_api`?
6. Which changes trigger a prose recheck?
7. Who assigns the tier when facts alone cannot separate a fix from a feature?

## Findings, reproduced at af8b0d22

- F1, undeclared edges are declared automatically. `generateDiff` drafts every undeclared observed edge into `declared_relationships` with a review note (lines 584 to 604). Reproduced twice: on a content-only commit that kept `src/core/parsers`, its never-declared edge to `database` came back declared with a `structural-import` change record although its code did not change; and diffing the clean architecture again at the same `HEAD` re-drafted the rejected `database/schema -> util` edge. `update` refuses only open proposals (line 749), so the unanswered `cli -> core` review note was stripped and the relationship kept in `05-clean-architecture`.
- F2, changes inside existing files are invisible. Change records come only from added or removed owned files, new sub-units and undeclared imports. A content-only commit that changed `fmt` behaviour and added a new exported function calling `fetch` produced no change record for `util`. `intended_api` is written (line 394) and never compared with real exports.
- F3, removed edges are not recorded. The base's red `core -> database` edge and `cli`'s stopped use of `database` show up only as diagram differences, never as change records.
- F4, the clean architecture keeps stale text and unmeasured claims. `05-clean-architecture/core/index.md` still draws the removed `core/parsers` node, `core/model.md` still reads "Everything in core outside the parsers sub-unit.", `cli.md` still says it reads records through `database`, and `database/index.md` says "no outgoing dependency on another unit (coverage complete)" while the root diagram shows its child reaching `util`. "coverage complete" is a fixed string (line 247). `unresolved` is `references - resolved`, where `resolved` counts only cross-unit edges, so intra-unit imports count as unresolved (the fixture reports 5 references, 2 resolved, 3 unresolved). The base root also reports `"unowned": null`.
- F5, external dependencies are absent from the model, which can express only unit-to-unit edges. The review's example holds on this repository: `src/pi.ts` states that core modules are pure data with no file I/O, while `src/core/changesets.ts`, `src/core/fs-port.ts`, `src/core/git-profile.ts`, `src/core/migrate.ts` and `src/core/repo-gate.ts` import `node:fs`.
- F6, accepted exceptions have no representation. `src/pi.ts` imports `src/tools/gates.ts` and `src/tools/gates.ts` imports `../pi.js`; `gates.ts:78` explains the cycle in a comment. The model cannot show it as a known exception with a reason.
- F7, nothing helps against duplicated or scattered functionality. No field records what a unit owns, what it explicitly does not own, or what it provides for reuse.

## Recommended starting answers (to confirm with the operator, not settled)

- F1: never declare an observed edge automatically. Show it as `[ND]` with a status of `open`, `accepted` or `rejected` and a reason; only `accepted` adds it to `declared_relationships`; `update` refuses while any edge is `open`; the decision persists in the clean architecture so later diffs do not ask again unless the evidence changes.
- F2: extract the same facts at the base commit and at `HEAD` and compare edges, exports and external dependencies as added, removed or changed; mark every unit whose owned files changed in any way, so "unchanged" means no owned file changed; report `intended_api` against actual exports; let the script compute facts and the agent explain them, proposing the tier with a file or symbol reference for each claim.
- F3: record removed observed edges, resolved violations, and declared relationships that became unused.
- F4: render diagrams from the reviewed model during update, which needs no code analysis if observed edges are stored structurally (confirm this against the rule that update never repeats analysis); flag prose for rechecking when a unit's facts change or its text names a removed unit, and refuse update until each flag is handled; derive coverage statements from provider results; include child edges in a parent unit.
- F5: record relevant external dependencies per unit, with allowed and forbidden ones.
- F6: give accepted exceptions a representation with a reason, shown as neither an intended dependency nor a fresh violation.
- F7: give each unit authored `owns`, `does not own` (naming the owning unit) and `provides`.

## Downstream work this may create

Spec sections for the amended schema, validation and update; the `real-repo-fit` prototype blocked on this decision; `skill-surface`, which waits for that prototype. The operator's three out-of-scope ideas (planned versus actual diff, an independent description, a planning gate against duplication) are recorded outside this effort.

## Notes

## Settled (shared understanding confirmed by the operator, 2026-12-29)

Seven amendments to the `architecture-schema` result, settled in two grilling rounds plus an explicit shared-understanding confirmation. The operator's stance is recorded with them: none is claimed to be right in the abstract, they are tried out on the real repository, and the operator will come back with their own experiences after using the feature. The amendments do not reopen the settled schema: the directory layout, free-form IDs, form-tagged selectors, strict partitioning, the tier ladder, review notes and change records stay as they are.

- **Undeclared edges.** An observed dependency nobody declared shows as `[ND]` with a status of `open`, `accepted` or `rejected` and a reason, stored on the source unit in the clean architecture. Only `accepted` adds the relationship to `declared_relationships`, which stays the single authoritative list of intent. `rejected` is remembered so a later diff does not ask again, and is re-asked only when the evidence changes (the edge disappears, or new file and symbol locations appear). Update refuses while any undeclared observed edge is `open`.
- **Accepted exceptions.** A knowingly permitted violation, such as the `src/pi.ts` and `src/tools/gates.ts` cycle, is a separate authored list on the unit: the target (unit or external package), the rule it breaks, and the reason. It stays apart from `declared_relationships` because intent and permitted breach are different claims. The diagram gives it its own label prefix, for example `[EX]`, with a neutral but visible style, since solid reads as intent and red as a fresh error. Validation refuses an exception that names no rule forbidding it.
- **External dependencies.** The full set of external packages each unit imports is recorded from provider facts, with authored allow and forbid rules checked against it. An incomplete list would let a violation hide behind an omission.
- **`owns`, `does not own`, `provides`.** Fixed authored prose sections beside Responsibility and Boundary, with each `does not own` entry naming the owning unit as a unit reference that validation can check.
- **`provides` and `intended_api`.** Both stay. `intended_api` is the authored symbol-name list compared against real exports, which is what catches the renamed `buildModel`. `provides` is authored prose about what the unit offers for reuse; any symbol it names must exist in `intended_api` or in real exports, so prose cannot drift from the surface.
- **Prose recheck.** A unit is flagged when its observed facts change (edges, owned files, exports) or when its prose names a unit, path or symbol that no longer exists. Each flag is cleared by editing the text or acknowledging it, and update refuses while a flag is uncleared.
- **Tier assignment.** The script sets the fact-implied floor (a new unit is `new`, a new cross-unit edge at least `structural-import`), the agent explaining the change may raise it with a file or symbol reference, and the operator confirms it at review like any other change record.

Important rejected alternatives: one root-index ledger or a binary accept-or-ignore list for undeclared edges; an exception noted on a declared relationship, or permission living only in the rule definitions; recording only rule-referenced or author-selected external packages; front-matter lists, or a front-matter and prose split, for the three ownership fields; merging `provides` with `intended_api` or deriving `intended_api` from facts; flagging only fact changes, or flagging every changed unit on every diff; the agent assigning tiers freely, or the operator assigning every tier.

Consequences for dependent tasks: the specification sections for the model, validation, fitting, diff and update take these answers. `real-repo-fit` is unblocked, and its minimum regression cases already match them: an existing `[ND]` edge stays `[ND]`, a rejected edge stays rejected in the next diff, a second diff with no code changes is empty, update refuses unanswered review items, a content-only change marks its unit changed, a renamed export and a new external dependency are reported, a removed edge is reported, and a removed unit appears nowhere in the clean architecture except its history. `skill-surface` still waits behind `real-repo-fit`.

Remaining fog or newly discovered work: none. The three carried spec questions from `diff-update-roundtrip` (the forced rest sub-unit name, the all-children-removed degenerate case, the subtree-covering rule for declared relationships) and the refresh of root provider counts during review remain part of the specification's work, not open decisions.
