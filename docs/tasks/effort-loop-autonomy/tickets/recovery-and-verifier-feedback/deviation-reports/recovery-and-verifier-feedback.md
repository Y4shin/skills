---
type: deviation report
title: Deviation report for recovery-and-verifier-feedback
status: stable
---

## Deviation report: recovery-and-verifier-feedback

### API surface changes
- **Planned:** `src/loop/recovery.ts` exports `RECOVERY_CAP` (2),
  `RecoveryAction` (`"verifier-feedback" | "deviation-send-back" | "repair"`),
  `RecoveryAllowance` (`cap`, `used`, `remaining`, `take(action): boolean`),
  and `createRecoveryAllowance(cap = RECOVERY_CAP)`.
  `StepPointers` gains `findings?: readonly string[]` and `tddRequest`
  allowlists `findings` in the volatile task layer.
- **Actual:** Built exactly that, with no other export added, removed, or
  renamed. `createRecoveryAllowance` additionally normalises the cap: a
  non-finite value falls back to `RECOVERY_CAP` and a negative or fractional
  one clamps to a truncated zero or non-negative integer. `take` ignores its
  action label (the pool is shared by design), so no per-action bookkeeping is
  recorded. `findings` is absent from `EFFORT_STABLE_POINTERS`, so it stays in
  the task layer behind `ticket:`, and `tests/loop-steps.test.ts` pins it in
  the tdd pointer order.
- **Impact:** None on dependent tickets. Tickets 3 and 7 consume the same
  allowance and action names as stated; ticket 4 adds `deviations` beside
  `findings` without reordering it.

### Abstraction usage
- Used/was specified: yes. The allowance is the in-memory per-rung object the
  architecture describes (`runAttempt` creates one, a climb drops it and the
  next rung creates a fresh one); no journal row kind, timer, or second retry
  counter was added. Findings reach the implementation worker through the
  existing `StepPointers` and request-composer allowlist seam, not a new
  channel, and the existing `remainingMs` check and deduction still bound every
  dispatch. The verify retry loop, the blocked/cancelled refused stop, the
  missing-verdict retry, the deviation step, and the escalation ladder are
  unchanged.

### Out-of-scope changes
- Documentation of verifier refusal behaviour was updated with the behaviour:
  `README.md` (the hand-back paragraph), `docs/workflow-settings.md` (the
  ladder bullets), `docs/testing.md` (the escalation-ladder test caveats), and
  the loop-ladder paragraph in `skills/engineering/implement-ticket/SKILL.md`.
  `docs/engineering/implement-ticket.md` needs no change; it does not describe
  refusal behaviour.
- One comment-only change in `src/loop/journal.ts` renamed a verifier refusal
  out of the `ADVANCING_RUNG_OUTCOMES` note ("a blocked or cancelled
  verification" now stands where "a verifier refusal" stood), because a
  refusal now climbs rather than stopping. No logic changed.
- Scope-stop prose and the scope-stop tests were deliberately left in place
  (ticket 3 removes the hard scope stop and rewrites them); `docs/testing.md`
  and `docs/workflow-settings.md` still say a scope stop does not climb, which
  is still true on this branch.
- `docs/tasks/state.yaml` carries an uncommitted working-tree change setting
  `task: recovery-and-verifier-feedback`. That is the loop's own run state, not
  part of the ticket's diff.

### Divergences from the architecture
- `agents/loop-slice-verifier.md` still says "A stated refusal is final: the
  loop never retries it automatically" (Loop differences) and "A stated refusal
  is final; the loop never retries it" (Structured output). Both statements
  became false with this ticket. The ticket-2 contract in the architecture does
  not list an agent-file change (ticket 3 edits that file for the optional
  feasibility fields), so the preset was left untouched; the one-line wording
  is a feasible in-scope follow-up.
- `ChainResult.findings` in `src/loop/chain.ts` is now never populated: a
  verify refusal climbs with the findings in the rung end row's `detail`
  instead of returning a refused stop carrying `findings`, and the only refused
  verify stop left (blocked or cancelled) passes the dispatch detail as
  `reason`. The field and its `src/loop/report.ts` rendering were kept as the
  existing stop-feedback contract the architecture says remains in place, so
  the "verifier findings" block in the report is now unreachable prose.

### Ticket doc update needed?
yes. Append to `## Implementation notes` that `src/loop/recovery.ts` carries
`RECOVERY_CAP = 2` and the shared pool, that `runAttempt` creates one allowance
per rung attempt and consumes it for verifier feedback, that the rung budget
is checked before the allowance is, and that a refusal hands its findings to
the implementation worker through the volatile `findings` pointer and repeats
implementation, command gate, and verification, and that the exhaustion detail
is `verification refused: <findings> (<why>)` or the budget or gate detail
suffixed with `; verifier findings: <findings>`. Record that
`ChainResult.findings` and its report rendering are now unused for the verify
path, that `agents/loop-slice-verifier.md` still describes a stated refusal as
final (ticket 3's file), and that typecheck, `typecheck:tests`,
`npm run format:check`, and the full suite (71 files, 2546 tests) pass.

### User attention needed?
no. No scope change and no API surface difference: the exports and pointer
names match the architecture exactly. The two recorded divergences are a stale
prose line in the verifier preset and a now-unreachable report block, neither
of which changes any later ticket's contract.
