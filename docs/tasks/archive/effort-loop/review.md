---
type: review
title: Review of effort-loop
dispositioned: true
reconcile: "none: the architecture document was reconciled to the as-built tree twice in this session, at the end-of-effort pass (commit 9352de0) and after the coherence refactor (af004e4), and the finalize check re-read the deviation records, the ticket notes, and the full diff against it: the module layout, the nine per-ticket contracts, the documentation bullet, and the Risks section all name what the tree holds, including the loop-prose ticket's README, overview-router, and loop-tdd-worker wording and its prose pins. No section needed a correction."
---

Finalize review pass over the whole effort after the review-created ticket `loop-prose-names-effort-loop-as-the-path` landed. Fixed point `main` (`2284612`), three-dot diff `git diff main...HEAD`: 141 files. Sources read: `map.md`, `spec.md`, `architecture.md`, all 24 ticket docs with their implementation notes, `docs/tasks/CHANGELOG.md`, the advisory `end-of-effort-review.md`, and the diff. Suite green at 53 files and 2178 tests, both type checks clean.

## The effort's claim

The map's success test is "a typed Pi command carries a live effort from open tickets to a tree the archive gate accepts, with no human turn between tickets, and stops only before a follow-up effort, an archive, or a spent ticket budget". It holds. The command is registered, the state is derived from the tree, the chain and close-out run from code, the review and triage loop creates tickets and re-runs, and the stops are the follow-up proposal, the acceptance hand-back, and the spent budget. The non-goals hold: one working tree, no follow-up without a yes, no self-archiving, unsigned local tags. The last ticket closed the three prose gaps the previous pass found: README steps 5 and 6 name `/effort-loop` with the two skills marked the deprecated fallback, the overview router's context-hygiene paragraph and its read-only query rows name the loop path, and `agents/loop-tdd-worker.md` describes `changed_paths` and `test_files` as the change it reports. Four specification promises stay unmet or unexercised in production (findings 1 to 4).

## Findings

1. **The operator stop cannot fire in production.** `src/loop/command.ts` wires `stop: ctx.signal`, the streaming-run signal that is undefined when a session is idle, which is when a slash command runs. Cancellation is reachable only through the injected signal in tests, so the specification's "a stop cancels the in-flight delegation" cannot be observed by an operator. The architecture records it as a risk; the previous pass dispositioned it informational.
2. **No docs page for `/effort-loop`.** The command is documented in `README.md` and `docs/engineering/task-workflow-overview.md`; `docs/engineering/` has no page for it, although the specification asks for the README and a docs page. Recorded in the architecture; dispositioned informational in the previous pass.
3. **The local loop tags are never read.** They are created, listed once at acceptance, and deleted; resume reads `workflow_state` alone, so the specification's reason for the tags is not exercised. Dispositioned informational in the previous pass.
4. **The specification's documentary informational class cannot reach acceptance.** `mapTriage` recognises only the `docs/tasks/` class and marks every other above-nitpick informational finding as waived, so the loop stops to the operator instead of accepting the effort. Fail-closed, sanctioned by ticket `loop-triage-informational-waiver`, and recorded in the architecture.
5. **README counts seven skills above a six-skill list that includes the command.** `README.md` opens the route list with "Seven skills move a request to a closed effort, in this order", and step 5 of that list is the `/effort-loop` command; `CONTEXT.md` forbids calling it a skill, and the count is off besides.
6. **One changeset bundles four observable changes.** `.changeset/breezy-tools-carry.md` puts the finding severity, the accepted-for-archival marker, `review_created`, and the two-skill deprecation in one paragraph, while `docs/releasing.md` asks for one entry per change so the changelog reads as a list. At the operator's direction the entry was split into four in this close.
7. **The suite timeout is raised globally.** `vitest.config.ts` sets `testTimeout` to 30s for every test to serve the loop integration tests, so the 5s default no longer signals a hang elsewhere. Dispositioned informational in the previous pass.
8. **Standards smells in the loop code:** `src/loop/effort-pass.ts` types `EffortPassFinding.severity` as `string` although `src/core/review-severity.ts` is the one list of severities; `src/loop/drive.ts` repeats the stop guard eleven times, three copies in a row with no await between them, and re-spreads the same dependency bundle four times; `triageInputBody` in `src/loop/review-loop.ts` is a one-line wrapper; `src/loop/closeout.ts` (700 lines) holds CI-command detection, close-out orchestration, and level reconcile.
9. **The severity field is a provider-validated enum.** `src/tools/effort.ts` builds `severity` as a union of literals, against `docs/testing.md`'s runtime-validation rule, though it mirrors the neighbouring `disposition` and `pass` unions and the writer refuses malformed values itself.

## Not findings

The suite, both type checks, and CI are green. Every named writer is called in process from the loop's code, children hold no `tw_*` tools, tags carry `--no-sign` and are never pushed, the resumed branch step accepts existing refs, the deprecation guard derives its set from `package.json` `pi.skills`, the finalize-effort docs page carries exactly four H2 sections, the prose pins hold, and the architecture document matches the tree after the end-of-effort reconcile.

## Triage

The operator dispositioned all nine findings as informational: findings 1 to 4 (the specification gaps) accepted, findings 5, 7, 8 and 9 (wording and standards) accepted, and finding 6 resolved in this close by splitting the bundled changeset entry into four, one per observable change. No implementation ticket and no follow-up effort was created, so the effort archives on this pass.

## Dispositions

- The operator stop cannot fire in production: command.ts wires ctx.signal, which is undefined when a slash command runs, so cancellation is reachable only from tests: informational (accepted)
- No docs page for /effort-loop under docs/engineering: informational (accepted)
- The local loop tags are never read on resume, only deleted at acceptance: informational (accepted)
- mapTriage waives every above-nitpick informational finding outside docs/tasks, so the spec's documentary class can never reach acceptance: informational (accepted)
- README opens "Seven skills move a request" above a list of six skills that includes the /effort-loop command, against the CONTEXT rule that it is a command, not a skill: informational (accepted)
- One changeset bundles four observable changes in one paragraph, against docs/releasing.md's one-entry-per-change rule; split into four entries in this close at the operator's direction: informational (accepted)
- vitest.config.ts raises testTimeout to 30s for the whole suite: informational (accepted)
- Standards smells in the loop code: EffortPassFinding.severity typed as string, eleven copies of the stop guard and four re-spreads of the same deps bundle in drive.ts, a one-line triageInputBody wrapper, and closeout.ts mixing three reasons to edit: informational (accepted)
- The severity field is a provider-validated enum in src/tools/effort.ts, against docs/testing.md's runtime-validation rule: informational (accepted)
