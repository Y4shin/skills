---
type: deviation report
title: Deviation report for loop-structured-dispatch
status: stable
---

## Deviation report: loop-structured-dispatch

### API surface changes

- **Planned:** `delegationNodeId(step, ticketSlug?)` is `${step}.${ticketSlug}` for a
  ticket step and `${step}` for an effort-level step, kept unique per handler run by
  "appending an attempt suffix (`-2`, `-3`)".
  - **Actual:** the base shape is as specified, but the suffix goes on the step
    segment rather than at the end of the whole id: `tdd.one`, `tdd-2.one`,
    `tdd-3.one`; effort-level `reconcile`, `reconcile-2`, `reconcile-3`. A literal
    appended suffix would give `tdd.one-2`, which `ticketFromKey`
    (`src/core/spawn-guard.ts:54`, reads the text after the last `KEY_SEPARATOR`)
    would read back as the ticket slug `one-2`. Each segment is normalized to
    `[A-Za-z0-9_-]` and empty segments dropped (`tdd:worker` becomes
    `tdd-worker`), so every id matches `^[A-Za-z0-9][A-Za-z0-9._-]*$` and the slug
    stays the last dot segment.
  - **Impact:** tickets 4, 7 and 8 must build every node id through
    `delegationNodeId` and must not hand-write or parse `tdd.one-2`; a slug read
    back from a node id comes from `ticketFromKey`, which answers correctly for
    both the plain and the suffixed form.

- **Planned:** the attempt suffix spans one handler run (arch "Risks", third
  bullet); no reset entry point named.
  - **Actual:** the counts live in a module-level map in `src/loop/delegation.ts`,
    exported as `resetDelegationNodeIds()`.
  - **Impact:** ticket 8 (`src/loop/command.ts`) has to call
    `resetDelegationNodeIds()` at the top of each `/effort-loop` handler
    invocation. Without it a second run in the same process continues the
    sequence (`tdd.one` then `tdd-2.one`): still collision-free, but not the
    per-run reset the architecture describes. Ticket 7's loopback rounds inside
    one run keep counting, which is the intent.

- **Planned:** `cancelDelegation(deps, nodeId)` emits the delegation cancel event;
  `delegate` resolves `{ ok: true, value }` or a named failure (`timeout`,
  `cancelled`, `error`).
  - **Actual:** as specified, plus a boolean return and a local settle of the
    awaiting delegation. For a node that is in flight the emitted payload is
    `{ requestId, ownerRunId, nodeId }` and the pending `delegate` resolves
    `{ ok: false, reason: "cancelled" }`; for a node with nothing in flight the
    payload is `{ ownerRunId, nodeId }` with no `requestId`.
  - **Impact:** the peer ignores a cancel whose `requestId` is not a valid id
    (`node_modules/pi-subagents/src/slash/prompt-template-bridge.js:117` returns
    early on `!validId(requestId)`), so the no-flight path is a silent no-op
    against a real peer even though the event is emitted. The in-flight registry
    is per-process module state, so ticket 4's stop path and ticket 8's operator
    stop must cancel while the delegation is still awaited: a cancel after a
    restart, or for a node this process never dispatched, reaches nobody. Callers
    should read the boolean rather than assume the peer aborted.

- **Planned:** `src/loop/delegation.ts` exports `delegationNodeId`, `delegate`,
  `checkEnvelope`, `cancelDelegation`; `src/loop/steps.ts` exports one schema and
  one request composer per agent step.
  - **Actual:** those four functions, plus `envelopeSchema(fieldsSchema)`,
    `resetDelegationNodeIds()`, `DEFAULT_OWNER_RUN_ID = "effort-loop"`,
    `DEFAULT_DELEGATION_TIMEOUT_MS = 300_000`, the three event-name constants, and
    the types `JsonSchema`, `DelegationEventBus`, `DelegateDeps`, `DelegateRequest`,
    `DelegationResult`, `DelegationFailureReason`, `EnvelopeStatus`,
    `EnvelopeCheck`. `steps.ts` exports 12 `*_FIELDS_SCHEMA` consts and 12 composers
    (`tddRequest`, `verifyRequest`, `deviationRequest`, `landRequest`,
    `ciFixRequest`, `harvestRequest`, `reconcileRequest`, `advisoryReviewRequest`,
    `coherenceRequest`, `suiteGateRequest`, `effortReviewRequest`, `triageRequest`)
    plus `StepPointers`, `StepRequestInput`, `StepRequest`.
  - **Impact:** tickets 5 to 7 take the wire schema from a composer (already
    wrapped by `envelopeSchema`) rather than hand-rolling one. `delegate`'s failure
    union is exactly `timeout | cancelled | error`: every peer status other than
    `completed`, `timed_out` and `cancelled` (`failed`, `interrupted`,
    `structured_output_failed`, `acceptance_failed`, `unavailable_context`,
    `duplicate_node`, `invalid_request`) collapses into `error` with the peer's
    status spelled into `detail`.

- **Planned:** the per-step fields were given in prose only; the architecture fixed
  no key names.
  - **Actual:** `src/loop/steps.ts` fixes the keys and marks every step schema
    `additionalProperties: false`: tdd `{changed_paths, test_files,
    uncertainty_stop}`; verify `{verdict: pass|refuse, findings}`; deviation
    `{divergences, out_of_scope, api_surface_changed}`; land `{merged,
    branch_deleted}`; ci-fix `{fixed, changed_paths}` (not in the settled list);
    harvest `{documentation_updates, ticket_note}`; reconcile
    `{sections[{section, body}], whole_body?}`; advisory-review
    `{findings[{finding, severity, evidence}]}` (not in the settled list);
    coherence `{verdict: refactored|scope-stop, reason?}` (`scope-stop` requires a
    reason); suite-gate `{verdict: green|red, failing_tests}` (red requires at
    least one); effort-review `{findings[], effort_claim{verdict: holds|drifted,
    evidence}}`; triage `{ticket_proposals[{title, subtype: feature|bug, size:
    s|m|l|xl, body, findings[]}], dispositions[{finding, disposition:
    ticket|follow-up|informational, target?, reason?}]}`.
  - **Impact:** the agent definitions in tickets 4 to 6 (`agents/loop-*.md`) must
    declare structured outputs matching these keys exactly; a mismatch is refused
    at schema validation as a named `error` failure, not a read of garbage.
    `severity` uses ticket 2's writer values (`major|minor|nitpick`). Note for
    ticket 7: the step schemas carry `{finding, severity, evidence}` while the
    review writer's finding entry takes `{finding, severity, disposition, target}`,
    so the triage dispositions must be joined onto the reviewer's findings before
    the `tw_write_review` call.

- **Planned:** nothing said about whether a composed request carries its node id.
  - **Actual:** a composer returns `{ step, agent, ticketSlug?, task, schema }`
    with no `nodeId`; the caller pairs it with `delegationNodeId(step,
    ticketSlug)` before calling `delegate`. `delegate` has no default node id.
  - **Impact:** the call pattern for tickets 4 to 7 is `delegate(deps, { ...composed,
    nodeId: delegationNodeId(composed.step, composed.ticketSlug), timeoutMs })`.

- **Planned:** "the request composers ... carrying identity and pointers only".
  - **Actual:** the task is `effort: <slug>` plus `ticket: <slug>` when
    ticket-scoped, then the step's allowlisted pointer lines sorted by key, each
    `key: value`; a closed `StepPointers` interface of 15 keys (`architecture`,
    `base`, `branch`, `budget`, `context`, `deviation_reports`, `effort_branch`,
    `failing_tests`, `inconsistencies`, `map`, `merge_flag`, `review`, `spec`,
    `testing_guide`, `ticket_doc`) with a per-step allowlist. Unknown keys and
    empty values are dropped; string values pass through `oneLine`; arrays join
    with `, `. `context` is `string | readonly string[]`, `budget` is
    `number | string`, `inconsistencies` is one string (ticket 6 must join its
    list).
  - **Impact:** ticket 4 must pass `ticket_doc`, `architecture`, `branch`,
    `budget`, `base`, `merge_flag`, `effort_branch` and `context` under those
    exact names. A later ticket that needs a pointer outside the interface, or a
    pointer the step's allowlist excludes, must widen both the interface and the
    allowlist and re-pin `tests/loop-steps.test.ts`.

### Abstraction usage

- Used/was specified: yes. The two modules reuse `isObject` and `oneLine` from
  `src/core/shape.ts` and `KEY_SEPARATOR` from `src/core/spawn-guard.ts`; the
  event channel names are literal constants mirroring the peer's public protocol
  with no import of `pi-subagents` internals, as the architecture requires; the
  event bus is the structural `on`/`emit` seam `pi.events` exposes, so tests drive
  a stub bus; schemas are plain JSON Schema objects matching the peer's
  `SubagentDelegationJsonSchemaObject`.
- One abstraction question worth naming: the response validator is a hand-rolled
  JSON Schema subset (`type`, `properties`, `required`, `additionalProperties`,
  `items`, length and item bounds, `enum`, `const`, `anyOf`/`oneOf`/`allOf`)
  rather than a reuse of `typebox`. The repo does carry `typebox`, but only for
  declaring tool parameter schemas (`Type.*`); nothing in `src/` validates a value
  with it (`Value.Check` and `TypeCompiler` appear nowhere), so there was no
  in-repo value validator to reuse. The peer remains the real gate, since the
  request carries `result: { kind: "structured", schema }` and the loop's check is
  the second read before code touches the fields.

### Out-of-scope changes

- `src/core/shape.ts` docstring and the pinned importer list in
  `tests/skills.test.ts` were touched outside the ticket's module scope. The
  existing `shape-docstring-truth` pin failed once the new modules imported
  `isObject` and `oneLine`; the implementer rewrote the docstring's account of its
  consumers and extended the pin rather than dropping the shared helpers. Necessary
  and correct, but it is a diff outside `src/loop/`.
- Cosmetic: the rewrapped docstring paragraph left one over-long line
  (`src/core/shape.ts:22`, 115 characters).
- Not enforced in code: the architecture's "observed caps" (64 KiB schema, 1 MiB
  value). An oversized schema comes back from the peer as `invalid_request`,
  which surfaces as the named `error` failure, so the stop rule still holds.
- Correctly absent: no `src/loop/command.ts` wiring, no `agents/loop-*.md`, no
  README or docs page changes. Those belong to tickets 4, 6, 8 and 9.
- The working tree still carries the pre-existing unstaged `docs/tasks/state.yaml`
  change and the untracked `prototypes/` directory; this ticket neither staged nor
  committed them, and this report file is likewise left unstaged.

### Ticket doc update needed?

yes, append to `## Implementation notes` (the section does not exist yet; create
it after `## Blocked by`):

- Node ids: `<step>.<slug>` with the attempt suffix on the step segment
  (`tdd.one`, `tdd-2.one`); effort-level steps are `<step>` and `<step>-2`.
  `ticketFromKey` reads the slug from every form. Call `resetDelegationNodeIds()`
  at the top of each handler run.
- `cancelDelegation` returns true only when a matching in-flight delegation was
  settled; a payload without `requestId` is ignored by `pi-subagents`, so cancel
  while the delegation is awaited.
- Per-step field names and required lists are fixed in `src/loop/steps.ts` (list
  above); every step schema is `additionalProperties: false`, so the agent
  definitions in tickets 4 to 6 must match them key for key.
- Composed requests carry no `nodeId`: `delegate(deps, { ...composed, nodeId:
  delegationNodeId(composed.step, composed.ticketSlug) })`.
- `delegate` maps every non-`completed` peer status except `timed_out` and
  `cancelled` to `error`, with the peer's status in `detail`.
- `envelopeSchema(fieldsSchema)` is the wire schema a request carries; a composer
  already returns it, so callers never wrap a schema twice.

### User attention needed?

yes, small: scope is unchanged and all five acceptance criteria are covered by
passing tests (83 new tests in `tests/loop-delegation.test.ts` and
`tests/loop-steps.test.ts`; full suite 1923 passing; both typechecks clean as
reported and the suite re-run green during this review), but two surfaces differ
from the written contract in ways later tickets depend on. First, the node id
suffix placement differs from a literal reading of `${step}.${ticketSlug}` plus an
appended suffix, deliberately, so the spawn guard can still read the slug. Second,
the cancellation event only aborts a real peer when this process holds the
in-flight `requestId`. Both are recorded above and in the ticket note so tickets 4,
7 and 8 build against the shipped shape.
