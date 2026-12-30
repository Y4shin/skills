---
type: task
subtype: grilling
title: Settle the user-facing modes, reusable core, and tool boundary
status: stable
workflow_state: done
blocked_by:
- diff-update-roundtrip
---

## Decision to settle

How fit, diff, and update are exposed to the operator, how other skills invoke the reusable architecture capability, and which operations require dedicated tools rather than instructions alone.

## Parent decisions it depends on

`non-negotiables` requires one coherent standalone capability, independently reusable core instructions and logic, user-selected source and destination paths, guided fitting, and explicit authority handoff. `architecture-schema` fixes the artifacts the tools must read and write. `diff-update-roundtrip` establishes which transformations and validations are mechanical.

## Choices already known

- One user-invoked skill can expose three modes, or separate user-invoked skills can expose fitting and the diff/update pair. A user-invoked skill may invoke a model-invoked core skill, but never another user-invoked skill.
- A model-invoked core skill could carry the architecture procedure and prose while an extension provides extraction, validation, diff, clean-update, and worktree operations.
- A shared resource without a model-invoked skill is possible, but another skill would need explicit file access rather than an operative invocation, so the reuse requirement must be tested against the repository's dependency conventions.
- The existing `codebase-design` and `improve-codebase-architecture` skills remain unchanged in this effort, so naming and routing must not imply their retirement or create ambiguous orchestration.

## What this session must pin down

- The skill count, names, invocation model, and mode names presented to the operator.
- The independently reusable core's public contract: inputs, outputs, review interactions, evidence and failure reporting, and how another skill invokes it.
- The dedicated tool surface and its precision-write boundaries for architecture files, review artifacts, validation, diff cleanup, and detached worktrees.
- When the operator is asked for source, destination, fitting corrections, broader redesign, and authoritative replacement, without repeating settled questions during mechanical update.
- The package registration, README, documentation, and router changes required for the chosen promoted skills.

## Recommended starting answer

Use one user-invoked architecture skill with fit, diff, and update modes, and one model-invoked core skill that owns the reusable procedure and contracts. Put deterministic extraction, validation, round-trip checks, Git isolation, and architecture writes behind a narrow tool surface. Keep human review and authority decisions in the orchestrating skill rather than hiding them in tools.

## Downstream work this may create

The specification's public interface and packaging sections, and implementation tickets for the skills, tools, documentation, registration, routing, and end-to-end acceptance in TypeScript and Go.


## Notes

### Settled, 2026-12-30

#### Skills and usage

One user-invoked `architecture` skill with modes `fit`, `diff`, `update`, and one model-invoked `architecture-core` skill. The core owns the architecture description: the procedure, schema rules and vocabulary for fitting and for producing the diff and the clean update, and it owns no review responsibilities, so another workflow can put a different review on top of it. The user-invoked `architecture` skill owns the review and the human-facing modes. Another skill reuses the capability by invoking `architecture-core` by instruction.

#### Tool surface

Five extension tools, disclosed by `tw_open` on `architecture` and unavailable otherwise: `arch_fit` (fills and checks a new description), `arch_diff` (compares and proposes the complete updated copy), `arch_validate` (checks a directory against the schema), `arch_update` (strips the review layer and writes the clean architecture), `arch_review` (runs the crit review round).

`arch_review` takes an action:
- `request_review { architecture_dir, resume?, fresh? }`: verifies the directory is an actual architecture description, then starts a crit session over its whole reviewable set (every markdown file plus the report; no file list is accepted, so the model cannot hide files from review), seeds one comment per assumption, runs the crit process in the background, and returns at once with `state: "review_started"`, session id, URL and review file. When the reviewer finishes the round, the extension posts an asynchronous message into the session carrying the approved flag, the round number and the unresolved count. `resume` defaults to true (reuse a stored session). `fresh: true` discards a stored session only after an explicit user confirmation prompt ("discard your old review session?"); if the user answers no, the tool call fails explaining the user rejected discarding the stored session.
- `collect { architecture_dir, include_resolved? }`: returns the stored review state when a round has finished. While a review is in progress it refuses, returning nothing, with the guidance that a review is going on, the agent will be notified when it is done, and it should not call again until then.
- `reply { architecture_dir, replies[] }`: refused with the same in-progress guidance while a review is running; otherwise posts the agent's replies to comment ids and can never resolve a thread (resolving is the reviewer's act). No wait parameter exists: the operator rejected a millisecond or second timeout because an agent that waits is stuck in the call and loses the time the async notification saves.

The review state is a JSON file inside the repository in the output directory of the new or updated architecture description, committable and not gitignored, so a review can be suspended, committed or pushed and resumed later without the original conversation.

#### Reusable crit module

The crit integration lives in a reusable module in this codebase, not in tool-specific code, so later features can use it too: the binary resolver with its consent dialog, session lifecycle (start or reconnect a session in the background, detect the finish and the approved line), and comment seeding, reading and replying. `arch_review` is a thin layer over it.

Crit binary management, as settled in `review-process`: one central resolver behind every crit-backed tool, verifying an available binary is really crit and within the accepted version range, otherwise downloading the matching release asset into a canonical per-platform user directory with checksum verification, never on PATH, updating when a newer version is required, asking the user before every download and failing the call with a clear abort message on refusal.

#### Write boundaries

Tools write only inside the chosen architecture description directory (clean architecture, diff copy, review JSON) and the report beside it; never source files, skills or config. `arch_update` refuses while any proposal, undeclared edge, prose recheck flag or unresolved review comment is open, and a clean architecture is only ever overwritten through `arch_update`, never by `arch_fit` or `arch_diff`. Destination outside the repository is allowed only when the operator chose it.

#### Packaging and registration

Both skills are promoted: `package.json` `pi.skills` entries, top-level README and `skills/engineering/README.md` entries grouped under User-invoked (`architecture`) and Model-invoked (`architecture-core`), a `docs/engineering/*.md` page for each, `architecture` added to `GATED_SKILL_NAMES` and to the skill registry in `src/disclosure.ts` with the `none` gate (available in any repository, no effort tree needed), and `task-workflow-overview` updated to name the two skills and their relation to `codebase-design` and `improve-codebase-architecture`, which stay unchanged.

#### Rejected

`files` on `request_review` (the model must not be able to choose a subset of the artifact to review); a wait or timeout field on `collect`; `wait_s` polling; a review that lives only in crit's user-level state directory; a separate programmatic module contract for the reusable core (the skill is the reuse surface, the crit module is the shared code).

#### Consequence

The planning frontier is now empty; the map is ready for its reconcile pass.

## Grilling round 1, 2026-12-30

Settled: one user-invoked skill named `architecture` with modes `fit`, `diff` and `update`, typed as `/skill:architecture fit` and so on, plus one model-invoked skill `architecture-core` that carries the procedure, the schema rules and the review vocabulary. One entry point matches the three-operation story; the separate core is what lets a later skill reuse the procedure without going through the operator-facing skill. The names stay clear of `codebase-design` and `improve-codebase-architecture`, which this effort leaves unchanged. Rejected: two user-invoked skills split by operation, and one skill with no reusable core.

Answered in part: when the operator is asked. The recommended answer (ask only what the running operation cannot derive, with a suggested default; fit asks destination and recorded commit, diff asks for the source and refuses an invalid base commit, review asks for rulings on the open items, replacement asked once at update, update asks nothing when the source is known) was accepted as correct but not as the whole story. The operator's addition: push the number of ask points down as far as possible, because an agent that keeps asking does not earn its keep compared with the operator doing the work with AI assistance. That is large enough to warrant its own grilling task, `interaction-budget`, created in the same pass.

Remaining open in this task: the reusable core's contract (inputs, outputs, review interactions, evidence and failure reporting), the dedicated tool surface and its precision-write boundaries, and the registration, README, documentation and router changes. These wait for `interaction-budget`, since the review interactions and the tools that present them depend on how the capability limits operator attention.

Blocked: Waits on `review-process` (which itself waits on `crit-review-tool`). Q1 is settled (one user-invoked `architecture` skill with fit, diff and update modes plus a model-invoked `architecture-core`), and `interaction-budget` is done. The remaining items (the core contract's review interactions, the tool surface, packaging) wait on how the review loop runs through `crit`.
