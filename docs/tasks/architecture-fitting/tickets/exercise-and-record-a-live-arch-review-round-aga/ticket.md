---
type: ticket
subtype: bug
title: Exercise and record a live arch_review round against the real crit binary
status: stable
workflow_state: done
blocked_by: []
size: m
review_created: true
---

What to build: take a candidate architecture on this repository through arch_update or arch_fit, arch_review request_review, a real reviewer resolving and approving the seeded assumption threads in the crit browser UI, collect, reply and arch_promote against the real crit 0.25.1 binary, and record the run as acceptance evidence. Every crit CLI shape the module relies on was measured against a test double only: the crit comment id regex /([cr]_[0-9a-f]{6,})/ and the --all flag for resolved comments (docs/tasks/architecture-fitting/architecture.md:234), DAEMON_LINE and its 12-hex session id (src/crit/session.ts:57), and the approved-line stderr contract in watchRound (src/crit/session.ts:218-230), all pinned only by tests/lib/crit-fakes.ts, and architecture.md:234 states arch_review has so far been exercised only against that fake. The map's success test requires that a user can generate a complete highlighted architecture from its recorded base commit to current HEAD and turn that reviewed copy into a clean authoritative update; the only recorded repository run is a fit at 3405f79e, so the update, review and promote half has never been run with the landed tools on any repository. Correct whatever the real stdout and stderr shapes expose in src/crit/session.ts and its parsers (comment ids, daemon line, session id, the approved and finished-review output, the --all readback), and pin the real output in tests/ with recorded fixtures so the fakes match the binary. Record the run, its outcome and any behaviour the live binary showed that the documents do not describe in the effort's docs and in the limits section of docs/tasks/architecture-fitting/architecture.md.

## Implementation notes

Landed the live crit 0.25.1 acceptance run on this repository (fit at dc8f8911, update, review request, reply, unapproved then approved resumed round, collect include_resolved, promote with commit), with the recorded binary output under tests/fixtures/crit/ and the run recorded in that directory's README. The binary confirmed DAEMON_LINE, the twelve-hex session id, the c_/r_ six-hex comment ids and the --all resolved listing, but an approved finish removes crit's review file and stops its daemon, so watchRound now snapshots the review file (reviewFileSnapshot, WatchOptions.onSnapshot) and arch_review stores it as finalComments in review-state.json for collect to fall back on; a finish issued before the daemon's ~2s poll sync can report approved while threads are still unresolved. docs/testing.md now states the recorded-fixtures-are-the-authority rule for any faked external binary and that the corpus em-dash sweep covers tests/fixtures, and docs/engineering/architecture.md carries the finish behaviour and the sync hazard. docs/tasks/architecture-fitting/architecture.md still carries the pre-run crit text and is owed the live-run facts in its limits section by the reconcile step.
