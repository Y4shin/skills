---
type: deviation report
title: Deviation report for loop-gate-refusal-rebuild
status: stable
---

## Deviation report: loop-gate-refusal-rebuild

### API surface changes
- **Planned:** the architecture's ticket 4 contract said the gate runs
  `preflightHolds` over a fresh scan and fresh state read, at most twice,
  recording `attempts`, and then stated "There is no request to rebuild". The
  spec (line 249) and finding 6 of `review.md` say a gate refusal re-resolves
  the ticket and rebuilds the request once.
- **Actual:** `src/loop/chain.ts` composes an explicit, module-private
  `PreflightRequest` (`{ effort, ticket, root: LoopRoot }`) through
  `buildPreflightRequest` (one `loadState`, one fresh `scanMemo(root)` scan,
  then `loopRoot`) and resolves it through `resolvePreflight`, which calls
  `preflightHolds`. `runTicketChain` builds one request, resolves it, and on
  any hold builds and resolves a second request before stopping as
  `gate-refusal` with `holds` and `attempts: 2`. Nothing is exported and no
  `ChainResult` field changed: `attempts`, `holds`, `outcome`, and the rule
  that a gate refusal never enters the failure toolbelt are as specified. The
  gate comment now describes the build-then-rebuild.
- **Impact:** no dependent ticket breaks. The change is internal to
  `runTicketChain` and is behaviour-preserving, as the operator's resolution
  asked: the replaced loop called `preflightAt` per iteration, and that helper
  also read `loadState` and a fresh `scanMemo(root)()` each time, so the second
  read differed from the first only in carrying an explicit request value. The
  spec's re-resolve and rebuild is therefore met structurally, not by repairing
  a stale read.
- **Contract still stale in the architecture:** `architecture.md:710-714`
  still carries the sentence "There is no request to rebuild". The worker
  carried no `tw_*` tool and did not write under `docs/tasks/`; the corrected
  `## Per-ticket contracts` section body, including the rewritten step 2
  paragraph, is in the worker result for the parent to apply through
  `tw_write_architecture` with `section: "Per-ticket contracts"`.

### Abstraction usage
- Used/was specified: yes. `preflightHolds` and `loopRoot` from
  `src/core/loop-state.ts` remain the only preconditions machinery, and the
  gate stays a plain code step with no child dispatch and no model turn, per
  the architecture's mechanical-steps decision. `loadState` and `scanMemo` come
  from `src/tools/support.ts`, as the rest of the chain uses them. Note on
  naming only: the request's `root` field holds a `LoopRoot` in a module where
  `root` is the repo-root path string, so `request.root` reads ambiguously at
  the call sites.

### Out-of-scope changes
- No production file other than `src/loop/chain.ts`; no exported symbol added,
  renamed, or removed.
- `tests/loop-chain.test.ts`: added `describe("the preconditions gate")` with
  one test, `a tree repaired before the gate lets the chain continue`. It
  removes the architecture document, restores it at the end of the branch step
  (when the start tag is created), and asserts the chain lands with the normal
  four dispatches. It pins that the gate reads the tree as it stands when the
  gate runs, and nothing more: the repair lands before the first attempt, so
  the test cannot distinguish the one-retry rebuild from a single read, and it
  was green against the pre-change code. The retry is still pinned only by the
  existing `attempts: 2` assertion in `a gate refusal`, and no test exercises a
  first attempt that refuses and a second that succeeds.
- No removals.

### Ticket doc update needed?
yes: append to `## Implementation notes` that the gate composes a
module-private `PreflightRequest` through `buildPreflightRequest` (fresh
`loadState`, fresh `scanMemo(root)` scan, `loopRoot`) and resolves it through
`resolvePreflight`; that `runTicketChain` builds one request, resolves it, and
builds and resolves a second on any hold before stopping as `gate-refusal` with
`holds` and `attempts: 2`; that the change is behaviour-preserving because the
previous loop already re-read state and tree per iteration, so the spec's
re-resolve and rebuild is met structurally; that the new pinning test covers a
tree repaired before the gate and does not distinguish the retry; and that
`architecture.md:710-714` stays stale until the parent applies the supplied
`## Per-ticket contracts` section through `tw_write_architecture`.

### User attention needed?
no: scope and exported API surface are unchanged and the gate's outcomes are as
specified. The one open item is the parent's: apply the corrected
`## Per-ticket contracts` section so the architecture's ticket 4 contract stops
claiming "There is no request to rebuild".
