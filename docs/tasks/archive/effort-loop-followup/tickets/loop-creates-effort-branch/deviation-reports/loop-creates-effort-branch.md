---
type: deviation report
title: Deviation report for loop-creates-effort-branch
status: stable
---

## Deviation report: loop-creates-effort-branch

### API surface changes

- **Planned (architecture, per-ticket contract 17):** `effortBranchFor(root,
  effort, settingsDeps, ticket?)` and `ensureEffortBranch(root, effort,
  settingsDeps, git, ticket?)` exported from `src/loop/drive.ts`, and
  `LoopGit.branchExists(branch)` in `src/loop/git.ts`. `ChainBrief` keeps its
  four fields and gains none.
  - **Actual:** exactly those three exist with those signatures, and
    `chainBriefFor` now resolves the effort branch through `effortBranchFor`,
    so the branch ensured and the branch the chain uses are one resolution.
    Two result types are exported alongside the functions:
    `EffortBranchTarget` (`{ branch, base }`) and `EnsureEffortBranchResult`
    (`{ ok, created, branch, base, reason }`). `branchExists` answers through
    `git rev-parse --verify --quiet refs/heads/<branch>`, a runner failure
    answering false.
  - **Impact:** none on dependent tickets beyond what the contract already
    promised. The two interfaces are the return shapes of the required
    exports; nothing existing changed shape. `LoopGit` has one production
    implementation (`createLoopGit`); a hand-rolled `LoopGit` fake in a later
    ticket's test must supply `branchExists`.

- **Planned (ticket doc, "What to build"):** thread the base through
  `ChainBrief`.
  - **Actual:** `ChainBrief` is unchanged, as the architecture contract
    requires. The ticket's `## Implementation notes` already records the
    supersession, because the field had no consumer inside the chain.
  - **Impact:** none. A reader of the ticket's "What to build" alone will
    expect a brief field that is not there; the notes explain why.

- **Planned:** the ensure runs once per drive run, before the first ticket
  chain, the end-of-effort pass, or the review loop.
  - **Actual:** an `effortEnsured` flag in `driveEffort` makes it run once, on
    the first round that gets past the state derivation and the
    `accepted-for-archival` early return. The ticket passed to
    `effortBranchFor` is `nextTicket(facts)?.slug` when the round's state is
    `open-tickets`, and absent otherwise, so a first round that goes straight
    to the end-of-effort pass resolves only the implement-ticket phase's
    branch.
  - **Impact:** none for the bundled profiles (the default names the effort
    branch in `implement-ticket`, flat names none). Residual gap: a custom
    profile that names the effort branch template only on a ticket-level agent
    row, in a run whose first round has no open tickets, would not have the
    branch created. The optional `ticket` parameter in the contract has the
    same shape, so this is the contract's own limit, not a departure from it.

### Abstraction usage

- Used/was specified: **yes**. Profile resolution goes through the one
  resolver (`phaseBrief` / `ticketBrief` in `src/core/git-profile.ts`), git
  calls go through `createLoopGit` (no direct shell-out), the stop goes
  through `refuseReport`, and the failure reason is a composed sentence
  naming the branch and its base, with git's stderr discarded. No second
  settings reader, no second remote reader, no new id format, no writes to
  `docs/tasks/`, no new prompt or agent files.
- Two small notes. `effortBranchFor` reconstructs the profile's effort-level
  template by reading `ticketBrief(...).base` and rejecting the prose label
  `"the effort branch"`, which mirrors the string comparison the old
  `chainBriefFor` used rather than a new helper. And in one `driveEffort`
  round the same profile is resolved up to three times (the ensure, the
  chain's `chainBriefFor`, and the end-of-effort brief): correct, mildly
  redundant.

### Out-of-scope changes

- None in the two ticket commits. The diff from `effort/effort-loop-followup`
  is `src/loop/drive.ts` (the two exports, the `ensureEffortBranch` call, the
  `chainBriefFor` reuse) and `src/loop/git.ts` (`branchExists` on the
  interface and its implementation), plus `tests/loop-drive.test.ts` and
  `tests/loop-git.test.ts`. Nothing removed.
- The working tree still carries the loop's unstaged `docs/tasks/state.yaml`
  (`task: loop-creates-effort-branch`) and a pre-existing untracked
  `prototypes/` directory; this ticket committed neither. This report file is
  also left uncommitted.
- No docs page, README, skill prose, agent preset, or CHANGELOG entry is
  touched, and the ticket asks for none.

### Ticket doc update needed?

no. `## Implementation notes` already describes the shipped code exactly:
both exports and their signatures, `branchExists`, the single `effortBranchFor`
resolution shared with `chainBriefFor`, the once-per-run ensure, the failure
reason string, and the unchanged `ChainBrief`. One optional sentence if the
next ticket reads it: the ensure resolves the effort branch with the next
ready ticket's slug when there is one and without a ticket on a round that has
no open tickets, so a profile that names the effort branch only on a
ticket-level row is covered for ticket rounds and not for a first round that
goes straight to the end-of-effort pass.

### User attention needed?

no. Scope is unchanged and all five acceptance criteria are covered: 6 new
tests in `tests/loop-drive.test.ts` (missing branch created off `main` with
the checkout left on `main`; missing branch created before the first ticket
branch in a full drive run; existing branch left untouched while the trunk
moved ahead; flat profile creating nothing and running no git command; failed
creation stopping with a reason naming `effort/demo` and `main` and no
`fatal`; a custom profile resolving the effort branch through another phase's
template), 2 new tests in `tests/loop-git.test.ts` for `branchExists`, and one
line on the `LoopGit` surface-contract list. Verified on this checkout: the
three affected test files pass 63/63, `npm run typecheck` and
`npm run typecheck:tests` are clean.

The earlier round's decision (a dead `ChainBrief.effortBase` field) is
resolved: the field is gone, and the ticket notes carry the resolution.
