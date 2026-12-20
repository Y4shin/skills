---
type: deviation report
title: Deviation report for loop-vocabulary-in-context
status: stable
---

## Deviation report: loop-vocabulary-in-context

### API surface changes

- **Planned:** none. The ticket doc asks only for glossary entries in
  `CONTEXT.md` plus term alignment in `README.md`, `skills/engineering/README.md`,
  `docs/engineering`, and `agents/loop-*.md`, and states "No behaviour changes
  and no other document rewritten". `docs/tasks/effort-loop/architecture.md`
  carries no per-ticket contract for this ticket (it was raised as finding 7 of
  `docs/tasks/effort-loop/review.md` after the architecture's contracts 1 to 9
  were written), so the ticket doc is the only specification.
  - **Actual:** no source, API, or behaviour change. `CONTEXT.md` gains five
    glossary entries in the file's existing `**Term**:` / body / `_Avoid_:`
    shape (`Effort loop`, `Loop state`, `Ticket budget`, `Hand-back`,
    `Accepted for archival`) and two `## Relationships` bullets. Three one-line
    prose renames land: `ready for archival` becomes `accepted for archival` in
    `README.md` (line 112) and
    `skills/engineering/task-workflow-overview/SKILL.md` (line 205), and
    `handback` becomes `hand-back` in `docs/engineering/implement-ticket.md`
    (line 159). `tests/skills.test.ts` gains seven pins under
    `the loop's vocabulary in CONTEXT.md (loop-vocabulary-in-context)`.
  - **Impact:** none on dependent tickets. `CONTEXT.md` has no machine
    consumers; the only cross-cutting effect is the new test in
    `tests/skills.test.ts`, which guards the two variants (`\bhandback\b`,
    `\bready for archival\b`) across `README.md`,
    `skills/engineering/README.md`,
    `skills/engineering/task-workflow-overview/SKILL.md`,
    `docs/engineering/*.md`, and `agents/loop-*.md`. Any later edit to those
    files that reintroduces either variant fails the suite; historical wording
    under `docs/tasks/` and `prototypes/` is outside the guard.

- **Planned:** "Entries for effort loop, loop state (open tickets, ready for
  review, accepted for archival), ticket budget, hand-back, and accepted for
  archival". The parenthetical can be read either as one `Loop state` entry
  naming the three states or as three separate state entries.
  - **Actual:** the first reading was implemented: one `Loop state` entry naming
    and defining `open tickets`, `ready for review`, and `accepted for
    archival`, plus the separate `Accepted for archival` entry for the review
    marker, for five entries in all. The implementer recorded this choice as a
    divergence in the TDD result.
  - **Impact:** none. The ticket names five terms and five entries exist; the
    three states are all defined inside `Loop state`.

- **Planned:** each entry carries "the meaning the code and the README give
  it". Checked against the implementation: `Loop state` matches `loopStateOf`
  in `src/core/loop-state.ts` (three states derived from the tree, marker read
  from a finalize review, nothing in `state.yaml`); `Ticket budget` matches
  `readLoopSettings`'s default 5 and one-diagnostic fallback in
  `src/core/repo-gate.ts` and the `ticketsCreatedAfterFirstReview` count;
  `Hand-back` matches `handBack` / `activateCloseTools` in `src/loop/handback.ts`
  and the live-versus-print split; `Accepted for archival` matches
  `accepted_for_archival` and its separation from `dispositioned` in
  `src/tools/effort.ts`.
  - **Actual:** accurate. One inherited nuance: `Hand-back` says "in print mode
    the summary is the command's output", which follows the architecture's
    wording, while the host discards the handler's return value and print mode
    wires no `notify` (already reported in
    `loop-handback/deviation-reports/loop-handback.md`). The glossary entry
    repeats the spec wording rather than a behaviour this ticket introduced.

### Abstraction usage

- Used/was specified: **yes**. No code path is touched, so no abstraction was
  bypassed. The entries reuse the glossary's existing entry shape and existing
  cross-reference style (terms bolded in `## Relationships`); the new tests
  reuse `readFile`, `languageEntries`, `readdirSync`, `join`, and `PROJECT`
  from `tests/skills.test.ts` rather than opening new helpers.

### Out-of-scope changes

- `skills/engineering/task-workflow-overview/SKILL.md`: a one-word rename
  (`ready for archival` to `accepted for archival`) outside the ticket's four
  named corpora. It is the router that names the loop and carried the same
  variant, so the change is consistent with the ticket's intent and the
  repository rule to keep the router accurate, and the new test now scans it.
- `tests/skills.test.ts`: 84 added lines, seven tests. Not requested by the
  ticket doc, but expected of the TDD chain and the only executable evidence
  for the entries; the suite passes (53 files, 2156 tests; the new describe
  alone runs 7 passing).
- `CONTEXT.md`: two `## Relationships` bullets beyond the five entries, tying
  the new terms to the existing ticket graph, review artifact, and operator-yes
  vocabulary.
- Residual, left as implementer judgement: several other loop-introduced terms
  in the named corpora remain undefined in `CONTEXT.md` (per-ticket chain,
  close-out, end-of-effort pass, coherence refactor, failure toolbelt, triage,
  loopback). If the "a term the loop introduced is either defined or renamed to
  match" bullet was meant to cover all of them and not only the five named
  terms, this ticket is partial; no test pins that wider reading.
- Historical records under `docs/tasks/` and `prototypes/` still contain the
  older wording and were deliberately left untouched.
- Nothing removed and no source file changed. A pre-existing unstaged
  `docs/tasks/state.yaml` modification and untracked `prototypes/` directory
  remain untouched and unstaged; this report file is likewise left unstaged.

### Ticket doc update needed?

yes. Append to `## Implementation notes` (the section does not exist yet;
create it after `## Evidence`):

- Five entries added to `CONTEXT.md`: `Effort loop`, `Loop state` (names
  `open tickets`, `ready for review`, and `accepted for archival` and their
  derivation from the artifact tree), `Ticket budget`, `Hand-back`, and
  `Accepted for archival` (the `accepted_for_archival` marker, separate from
  `dispositioned`), each with an `_Avoid_` line, plus two `## Relationships`
  bullets.
- Prose aligned to the entries: `ready for archival` to `accepted for archival`
  in `README.md` and `skills/engineering/task-workflow-overview/SKILL.md`;
  `handback` to `hand-back` in `docs/engineering/implement-ticket.md`.
- Seven tests added in `tests/skills.test.ts` under
  `the loop's vocabulary in CONTEXT.md (loop-vocabulary-in-context)`, pinning
  the five entries and banning the two variants across the named corpora plus
  the router `SKILL.md`.
- No source or behaviour change. Other loop-introduced terms (per-ticket chain,
  close-out, end-of-effort pass, coherence refactor, failure toolbelt, triage,
  loopback) stay undefined in `CONTEXT.md`.

### User attention needed?

no. No API surface or behaviour changed; the only scope additions are the
one-word router rename outside the named corpora, the two Relationships bullets,
and the test pins, all documentation-level and consistent with the ticket. The
one judgement call worth knowing about is the residual list of undefined
loop-introduced terms above.
