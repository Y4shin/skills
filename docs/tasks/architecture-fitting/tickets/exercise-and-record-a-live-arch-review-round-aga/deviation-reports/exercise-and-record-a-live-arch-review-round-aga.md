---
type: deviation report
title: Deviation report for exercise-and-record-a-live-arch-review-round-aga
status: stable
---

## Deviation report: exercise-and-record-a-live-arch-review-round-aga

Implementation: `ticket/exercise-and-record-a-live-arch-review-round-aga`, six
commits (`325e93f4` to `50f45ecf`) on top of `effort/architecture-fitting`,
diffed against it. It adds `reviewFileSnapshot` and `ReviewFileSnapshot` to
`src/crit/comments.ts`; replaces the private `readRoundStats` in
`src/crit/session.ts` with that snapshot and gives `watchRound` an optional
third `WatchOptions` parameter carrying `onSnapshot`; stores the snapshot as
`finalComments` in `review-state.json` from `src/tools/arch.ts` and has
`collect` read it back when crit's approval cleanup has removed the review
file; records the real crit 0.25.1 output under `tests/fixtures/crit/` with the
live acceptance run in its `README.md`; rewrites the fake listing in
`tests/lib/crit-fakes.ts` to the recorded shape; and re-syncs
`docs/engineering/architecture.md` and `docs/testing.md`. The gate ran clean:
typecheck, typecheck:tests, test and format. No tool surface changed, so the
pins stay at 48 tools.

All of the ticket's acceptance run was carried out: a fit at `dc8f8911` and an
update on top of the ticket's own code changes in a temporary clone, a review
round through `arch_review request_review`, an unapproved first round, `reply`,
a resumed approved second round, `collect include_resolved: true` after crit
had already deleted the review file, and `arch_promote confirm: true` committing
the promoted copy. The measured shapes confirmed the existing regexes
(`DAEMON_LINE`, the twelve-hex session id, the `c_`/`r_` six-hex comment ids,
`--all` for resolved threads), so the one real correction the binary forced was
the approved-finish cleanup: an approved round removes crit's review file, so
`collect` had nothing to read and now falls back to the snapshot taken when the
approved line appeared.

### API surface changes

- **Planned:** the architecture's `crit-integration-module` contract fixes
  `watchRound(session, deps): Promise<RoundResult { approved, round,
  unresolved }>`, enumerates the comment functions as `seedComments`,
  `readComments`, `replyToComments` and `DEFAULT_COMMENT_AUTHOR`, and the
  `architecture-review-tool` contract declares the stored review state as
  `{ sessionId, url, reviewFile, round, status, approved?, unresolvedCount?,
  updatedAt }`.
- **Actual:** `watchRound(session, deps, options?)` takes an optional third
  `WatchOptions { onSnapshot?(snapshot: RoundSnapshot): void }`;
  `src/crit/session.ts` exports `WatchOptions` and `RoundSnapshot` (an alias of
  `ReviewFileSnapshot`) and drops its private `readRoundStats`;
  `src/crit/comments.ts` exports `reviewFileSnapshot(text: string):
  ReviewFileSnapshot { round, unresolved, comments }` and the
  `ReviewFileSnapshot` interface, both re-exported through the `export *` in
  `src/crit/index.ts`; and `<architecture_dir>/review-state.json` gains
  `finalComments?: CritComment[]`.
- **Impact:** additive and backward compatible at the call level: every
  existing `watchRound` call site compiles unchanged, and `promote-candidate`'s
  `reviewGuard` reads only `status`, `unresolvedCount` and `approved`, so
  promotion is unaffected by the extra state field. Two consequences for
  dependents: `collect`'s returned `state` details now carry the full comment
  snapshot beside the `comments` list, and the committable review state now
  holds comment bodies, anchors and replies rather than counts alone, so a
  committed state file carries reviewer text. `finalComments` is read back in
  `readReviewState` with a bare cast and no per-field validation, so a
  hand-edited state file reaches `collect` unvalidated.

### Specification deviations

1. **The effort architecture document was not updated.** Planned: the ticket
   ends "Record the run, its outcome and any behaviour the live binary showed
   that the documents do not describe in the effort's docs and in the limits
   section of docs/tasks/architecture-fitting/architecture.md". Actual:
   nothing under `docs/tasks/architecture-fitting/` changed on this branch. The
   live-run record and the measured behaviour went into
   `tests/fixtures/crit/README.md`, with a user-facing summary added to
   `docs/engineering/architecture.md` ("What does crit do when a round
   finishes?") and the fakes paragraph in `docs/testing.md`.
   `docs/tasks/architecture-fitting/architecture.md` still says in its crit
   facts paragraph and in the `crit-integration-module` contract that the
   comment id regex and the `--all` flag "were measured against a test double
   only" and that "the first live run is still where the real output shape is
   checked", and its known limits paragraph records neither the approval
   cleanup, the resume round increment nor the daemon polling delay. Impact:
   the effort's own document now understates what has been measured, and a
   dependant reading the contract would believe the shapes are still
   unverified. Every earlier ticket's reconciliation of that file landed as a
   separate docs commit, so leaving it matches the effort's practice, but this
   ticket names the file explicitly.

2. **The approved finish prompt is pinned in prose only.** Planned: correct and
   pin the real output with recorded fixtures, the ticket naming "the approved
   and finished-review output" among the shapes. Actual: the approved
   `approved: true` stderr line and its `Session: 2 files and 11s reviewed`
   summary are recorded in `round2.err`, the unapproved prompt and its comment
   JSON in `round1.out`, but the approved stdout prompt is stored nowhere: the
   real text carries an em-dash the repository's prose sweep forbids,
   `tests/fixtures/crit/README.md` says so, and `tests/lib/crit-fakes.ts`
   synthesises `Review approved. All comments are resolved` without the
   em-dash. Impact: none on parsing, because the finish verdict comes from the
   stderr `approved:` line through `approvedFromStderr` and no parser reads the
   stdout prompt; the unpinned text is display-only.

3. **`collect` after an approved finish no longer reports `commentsError`.**
   Planned: the architecture has `collect` "return the stored state and its
   comments after a finished round" with `{ state, comments, commentsError? }`,
   and nothing in the documents says comments survive crit's approval cleanup.
   Actual: the snapshot taken when the approved line appears is stored as
   `finalComments`, and `collect` falls back to it when `readComments` throws,
   so an approved round returns its resolved and replied comments with no
   `commentsError`; `commentsError` is now set only when the review file is
   unreadable and no snapshot was stored. The snapshot is captured on an
   unapproved `approved: false` line too, so any finished round writes comment
   bodies into the state file, while only an approved round reads them back.
   Impact: the fallback was needed for the ticket's own acceptance run, which
   reads the resolved threads after approval; it is invisible to `arch_promote`,
   whose guard reads no comments.

4. **Two robustness notes, neither a behaviour change.** In `watchRound` the
   `onSnapshot` callback is invoked inside the exit-path `try`, so a throwing
   callback is reported as "crit finished without a readable review file"
   rather than as itself; and the stderr capture sets the snapshot before
   calling the callback, so the callback can never run twice.

### Abstraction usage

- Used/was specified: **yes**.
  - The review-file reader is one implementation: `readRoundStats` in
    `src/crit/session.ts` was deleted and its parsing of the round number and
    unresolved count now comes from `reviewFileSnapshot` in
    `src/crit/comments.ts`, which maps every comment through the same
    `mapComment` as `readComments` and orders review comments then files in
    sorted path order, the order the recorded `--all` listing has. The
    agreement between the two readings is pinned in `tests/crit-comments.test.ts`.
  - `watchRound` keeps one responsibility and gains an optional observer rather
    than a second watcher; `arch_review` still starts it unawaited and only
    stores the snapshot.
  - No second comment parser, no new crit call and no second review-state
    reader: `readReviewState` in `src/tools/arch.ts` and `reviewGuard` in
    `src/arch/promote.ts` stay the only readers of `review-state.json`, and the
    no-resolve-flag sweep in `tests/crit-comments.test.ts` still passes over the
    widened module surface.
  - The fakes stay in `tests/lib/crit-fakes.ts` and are driven only by the
    recorded fixtures under `tests/fixtures/crit/`, as `docs/testing.md` now
    states.
  - Only `src/crit/comments.ts`, `src/crit/session.ts` and `src/tools/arch.ts`
    changed under `src/`; no tool surface, registry row, skill or docs pin
    moved.

### Out-of-scope changes

- `docs/engineering/architecture.md` gains one Common questions entry, "What
  does crit do when a round finishes?". It is the architecture skill's docs
  page rather than the effort's docs the ticket named, and it follows the
  repository's rule that a behaviour change re-syncs the skill docs page; it
  states nothing the fixtures README does not.
- `docs/testing.md` gains the fixture directory and the snapshot fallback in
  its crit-fakes paragraph, which is the fake's own documentation and inside
  the ticket's "so the fakes match the binary".
- `docs/tasks/state.yaml` is modified in the working tree; that is the loop's
  own bookkeeping, not the implementation's.

### Deviation categories

- architecture: `watchRound` gained an optional third `WatchOptions`
  parameter, `src/crit/session.ts` exports `WatchOptions` and `RoundSnapshot`,
  and `src/crit/comments.ts` exports `reviewFileSnapshot` and
  `ReviewFileSnapshot`, none of them in the `crit-integration-module`
  contract's export list.
- architecture: `<architecture_dir>/review-state.json` gained `finalComments`,
  so the stored, committable state shape differs from the
  `{ sessionId, url, reviewFile, round, status, approved?, unresolvedCount?,
  updatedAt }` shape the `architecture-review-tool` contract declares, and
  `collect`'s `state` details carry it too.
- spec: the ticket's instruction to record the live run and the measured crit
  behaviour in the effort's docs and in the limits section of
  `docs/tasks/architecture-fitting/architecture.md` was not carried out; the
  run record lives in `tests/fixtures/crit/README.md` and the architecture
  document still says the crit shapes were measured against a test double only.
- spec: the approved finish prompt stdout is documented in prose rather than
  pinned as a recorded fixture, because the real text carries an em-dash the
  repository's prose sweep forbids; the fake synthesises the prompt without one.
- product: `collect` after an approved finish returns the comments from the
  stored snapshot instead of reporting `commentsError`, and the snapshot is
  written to the review state on unapproved rounds too, so reviewer reply text
  is persisted in a committable file the documents describe as counts only.

### Ticket doc update needed?

Yes. Append to the ticket a `## Implementation notes` section recording: the
recorded crit 0.25.1 output lives in `tests/fixtures/crit/` (version, started
and connected daemon stderr, unapproved stdout prompt, status json, review files
before and after resolution, comments json with and without `--all`, comment
stdout) with the live acceptance run recorded in its `README.md`; the measured
shapes confirmed `DAEMON_LINE`, the twelve-hex session id, the `c_`/`r_`
six-hex comment ids and the `--all` listing unchanged, and the listing uses
`anchor` for the quoted line and omits `path` and `resolved` on review-level
comments; an approved finish removes crit's review file and stops its daemon
while an unapproved finish keeps both, so `watchRound` snapshots the review
file when the approved line appears (through `reviewFileSnapshot` and the new
`WatchOptions.onSnapshot`) and `arch_review` stores that snapshot as
`finalComments` in `review-state.json` for `collect` to read back after the
cleanup; `docs/engineering/architecture.md` gained the "What does crit do when
a round finishes?" entry and `docs/testing.md` names the fixture set; and
`docs/tasks/architecture-fitting/architecture.md` still carries the pre-run
text and is owed the live-run facts in its limits section.

### User attention needed?

Yes, for the architecture document, and nothing blocking.

Nothing here contradicts the spirit of the ticket: the live run really was made
against the real crit 0.25.1 binary on this repository's candidate, the finish
and readback behaviour was corrected where the binary disagreed with the fake
(an approved finish deletes the review file, so `collect` had nothing to read),
and the recorded fixtures now pin the binary's output instead of the fake's. The
API additions are optional and additive, and no tool surface moved.

The decision is the effort architecture document. The ticket names it for an
update; the effort's practice has been to reconcile it in a separate docs
commit, so the omission is recorded rather than treated as a blocker. Two ways
forward: append the measured behaviour to the crit facts and known limits
paragraphs of `docs/tasks/architecture-fitting/architecture.md` and correct the
two places that still call the crit shapes measured against a double only, or
leave it to the loop's reconcile step. A smaller second question is whether
`finalComments` belongs in the committable `review-state.json`: storing comment
bodies and replies there is what lets `collect` answer after crit's own
cleanup, at the cost of reviewer text living in a checked-in file the contract
describes as counts only.
