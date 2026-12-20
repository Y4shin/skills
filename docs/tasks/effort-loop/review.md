---
type: review
title: Review of effort-loop
dispositioned: true
reconcile: "done: reconciled the architecture against the coherence refactor (af004e4): the module layout names the new pure module src/core/deviation-report.ts and its DEVIATION_SECTIONS/DEVIATION_SECTION_HEADINGS/DEVIATION_PLANNED_MARKER constants that deviationLines and the deviation-procedure template both read, src/tools/support.ts gains ticketWorkDirOf and uncertaintyPathOf (used by chain.ts and tw_resolve_uncertainty), the shape bullet records that closeout.ts's CI excerpt and chain.ts's split titles now cut through cutTo and ELLIPSIS, and the Risks bullet on deviation-heading coupling is replaced by the remaining testing.md path coupling."
---

Finalize review pass over the whole effort after the four review-created tickets landed. Fixed point `main` (`2284612`), three-dot diff `git diff main...HEAD`: 134 files. Sources read: `map.md`, `spec.md`, `architecture.md`, all 23 ticket docs with their implementation notes, `docs/tasks/CHANGELOG.md`, and the advisory `end-of-effort-review.md`. Suite green at 53 files and 2170 tests, both type checks clean, architecture reconciled to the as-built tree (including the coherence refactor of `af004e4`).

## The effort's claim

The map's success test is "a typed Pi command carries a live effort from open tickets to a tree the archive gate accepts, with no human turn between tickets, and stops only before a follow-up effort, an archive, or a spent ticket budget". It holds: the command is registered, the state is derived from the tree, the chain and close-out run from code, the review and triage loop creates tickets and re-runs, and the stops are the follow-up proposal, the acceptance hand-back, and the spent budget. The two gaps the previous review found are closed: the budget stop sticks across rounds and invocations, and an above-nitpick finding waived to informational stops the run instead of accepting the effort. The non-goals hold: one working tree, no follow-up without a yes, no self-archiving, unsigned local tags. One spec promise is still not met in production (finding 1).

## Findings

1. **The operator stop cannot fire in production.** `src/loop/command.ts` wires `stop: ctx.signal`, the streaming-run signal that is undefined when a session is idle, which is when a slash command runs. Cancellation is reachable only through the injected signal in tests, so story 34's "a stop cancels the in-flight delegation" cannot be observed by an operator. The architecture records it as a risk.
2. **README steps 5 and 6 still read as the canonical route.** The paragraph above names `implement-ticket` and `finalize-effort` the deprecated fallback, while the numbered list the reader follows still shows them unmarked as the way a request moves.
3. **A false sentence in `agents/loop-tdd-worker.md`.** "Your divergence output is the envelope's `changed_paths` and `test_files` fields" is copy-paste residue from the deviation-reporter pair; the tdd worker reports a change, not a divergence.
4. **The suite timeout is raised globally.** `vitest.config.ts` sets `testTimeout` to 30s for every test to serve the loop integration tests, so the 5s default no longer signals a hang elsewhere.
5. **No docs page for `/effort-loop`.** The command is documented in `README.md` and `docs/engineering/task-workflow-overview.md`; `docs/engineering/` has no page for it. The previous review dispositioned this informational.
6. **The local loop tags are never read.** They are created, listed once at acceptance, and deleted; resume reads `workflow_state` alone, so the specification's reason for the tags (a later run sees mechanically that work happened) is not exercised.
7. **The spec's documentary informational class can never reach acceptance.** `mapTriage` marks any above-nitpick finding dispositioned informational outside `docs/tasks/` as waived and the loop stops to the operator, because that class has no code-recognisable form. Fail-closed, and recorded in the architecture.
8. **Scope creep carried by the effort:** the fixture edit in `tests/release-script.test.ts` and the Vite SSR loader note in `docs/testing.md` answer no ticket.
9. **The overview router still reads `implement-ticket` as the route in one paragraph.** `skills/engineering/task-workflow-overview/SKILL.md` `### Context hygiene` says every `/skill:implement-ticket` run starts fresh from the ticket, although the same file names `/effort-loop` the preferred path elsewhere.

## Not findings

The suite, both type checks, and CI are green. Every named writer is called in process from the loop's code, children hold no `tw_*` tools, tags carry `--no-sign` and are never pushed, the resumed branch step accepts existing refs, the deprecation guard derives its set from `package.json` `pi.skills`, the finalize-effort docs page carries exactly four H2 sections, and the coherence refactor removed the duplicated ticket-state predicates, the dead cancel path, the duplicated uncertainty path, the hardcoded deviation headings, the duplicated test fixtures, and the hand-rolled truncations.

## Triage

The operator answered the two questions: finding 1 is accepted as informational; findings 2, 3, and 9 become one implementation ticket (`loop-prose-names-effort-loop-as-the-path`); findings 4 to 8 are accepted as informational. The effort stays live and returns to the implementation frontier.

## Dispositions

- The operator stop cannot fire in production: command.ts wires ctx.signal, which is undefined when a slash command runs, so cancellation is reachable only from tests: informational (accepted)
- README steps 5 and 6 still read as the canonical route while the paragraph above names those two skills the deprecated fallback: ticket `loop-prose-names-effort-loop-as-the-path`
- agents/loop-tdd-worker.md calls changed_paths and test_files its divergence output, copy-paste residue from the deviation-reporter pair: ticket `loop-prose-names-effort-loop-as-the-path`
- vitest.config.ts raises testTimeout to 30s for the whole suite: informational (accepted)
- No docs page for /effort-loop under docs/engineering: informational (accepted)
- The local loop tags are never read on resume, only deleted at acceptance: informational (accepted)
- mapTriage waives every above-nitpick informational finding outside docs/tasks, so the spec's documentary class can never reach acceptance: informational (accepted)
- Scope creep carried by the effort: the tests/release-script.test.ts fixture edit and the docs/testing.md Vite SSR loader note: informational (accepted)
- The overview router's context-hygiene paragraph still says each /skill:implement-ticket run starts fresh, reading that skill as the route: ticket `loop-prose-names-effort-loop-as-the-path`
