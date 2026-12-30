# Recorded crit 0.25.1 output

These fixtures are verbatim output from the real crit 0.25.1 binary, recorded
on 2026-12-30 against a throwaway git repository so the parsers and the fake
crit stay measured against the binary rather than against each other.

- `version.txt`: `crit --version` (the real output has a second tagline line
  after `crit 0.25.1`).
- `round1.err`, `round1.out`: stderr and stdout of an unapproved finish. The
  started daemon line is followed by crit's integration tip lines, then
  `approved: false`; the prompt lists the unresolved comments as JSON.
- `round2.err`: stderr of reconnecting with `crit --session <id>` and
  approving: `Connected to crit daemon at ... (session ...)`, `approved: true`,
  and the session summary line.
- `status.json`: `crit status --json` while the review session is alive.
- `review.json`, `review-resolved.json`: crit's own review file before and
  after the reviewer resolves the threads. Review-level comments live under
  `review_comments` and carry `start_line: 0` and `end_line: 0`; line comments
  live under `files.<path>.comments`; `resolved` appears only when true;
  carried-forward comments gain `carried_forward` after a reconnect.
- `comments.json`, `comments-all.json`: `crit comments --json <review-file>`
  and `crit comments --json --all <review-file>`. The `--all` listing adds
  resolved threads and their replies; both list review-level comments first,
  then files in sorted path order. A line comment's `anchor` is the quoted
  source text.
- `comment-added.stdout`, `comment-replied.stdout`,
  `comment-replied-resolved.stdout`: stdout of `crit comment` for adding a
  line comment, replying without resolving, and replying with `--resolve`.
  Comment ids are `c_` or `r_` followed by six hex digits; session ids are
  twelve hex digits. The approved finish prompt is not stored here because its
  text carries an em-dash and the repository's prose sweep scans the fixture
  tree.

## Recorded live acceptance run

A live fit, update, review-round and promotion ran on this repository in a
temporary clone against the crit 0.25.1 binary on `PATH`:

- Base commit `dc8f8911` (the ticket base): `arch_fit` wrote 50 units and 78
  numbered assumptions, with TypeScript 90 of 90 files complete and the
  recorded coverage gaps (2 parse-error, 1 star-import, 45 external-source,
  68 type-error) making the dependency claim a gap. Validation was clean.
- The ticket's code changes were applied on top (source branch commits
  `325e93f4` and `c94b9240`, clone HEAD `73e0ff50`; the later commits on this
  branch add this record and a test-only fixture pin, and touch no analyzed
  source). `arch_update` reported two changed units (`src/crit`, feature tier,
  with an open prose recheck; `src/tools`, fix or optimization), 2
  assumptions, 52 candidate files, and validated clean.
- `arch_review request_review` started session `ae6b9fac4cc8` over 52 files
  and seeded 4 comments (2 assumptions, one landing and one report comment
  each). Round 1 resolved 3 threads and left 1 with a reviewer reply, finished
  unapproved with 1 unresolved, and `collect` returned all 4 comments (3
  resolved). `reply` posted 1 reply. Round 2 resumed the session with 0
  re-seeded comments, resolved the last thread, and finished approved with 0
  unresolved. `collect include_resolved: true` after approval returned all 4
  resolved comments and the three-reply thread from the stored snapshot, even
  though crit had already removed the review file.
- The open prose recheck on `src/crit` was cleared with an acknowledged
  reason, and `arch_promote confirm: true` stripped 51 files, recomputed the
  prose basis for 50 units, recorded `replacement_history` from `dc8f8911` to
  `73e0ff50`, dropped `base_commit`, committed the promoted copy
  (`8b1a9722`), and left the description validating clean. `docs/report.md`
  remained modified in the working tree because the promotion commit is
  scoped to the description directory.

## Live crit behaviour the documents did not carry

- An approved finish removes crit's review file and stops its daemon; an
  unapproved finish keeps both open for the next round. Resuming with
  `crit --session <id>` increments the review round. `arch_review` therefore
  snapshots the review file's comments when the approved line appears and
  falls back to that snapshot in `collect` once the review file is gone.
- The daemon polls the review file for changes made through the `crit` CLI and
  picks them up after roughly two seconds on the measured machine. A finish
  issued before that sync sees an empty review and can report `approved: true`
  with unresolved comments still on disk; the review loop is human-paced and
  the recorded run waited for the daemon to show every seeded comment before
  finishing.
- `collect` after approval returns the resolved threads and replies from the
  snapshot in `review-state.json`; on an unapproved round the review file is
  still present and the live listing is read instead.
- These notes are summarized for users in `docs/engineering/architecture.md`
  under "What does crit do when a round finishes?".
