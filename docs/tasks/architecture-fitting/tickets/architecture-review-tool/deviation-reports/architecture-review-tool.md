---
type: deviation report
title: Deviation report for architecture-review-tool
status: stable
---

## Deviation report: architecture-review-tool

Implementation: `ticket/architecture-review-tool`, eight commits from
`1da78279` (request_review over the whole set) to `534cb1cb` (the report
assumption landing convention in the tool description), diffed against
`effort/architecture-fitting`.

### API surface changes

- **Planned:** the tool `arch_review { action }` with `request_review {
  architecture_dir, resume?, fresh? }`, `collect { architecture_dir,
  include_resolved? }` and `reply { architecture_dir, replies[] }`, built
  against the crit module's request-object and trailing-`deps` shapes;
  `request_review` returns at once with `review_started`, the session id, the
  URL and the review file; the `architecture` registry row gains
  `arch_review` in its toolset; the stored state is
  `<architecture_dir>/review-state.json` with `{ sessionId, url, reviewFile,
  round, status, approved?, unresolvedCount?, updatedAt }`.
- **Actual:** all of that landed as written, with three differences:
  1. `archTools()` in `src/tools/arch.ts` now takes an optional `options:
     ArchToolsOptions` (carrying a `critDeps` builder) and exports the
     `ArchToolsOptions` type. The documented no-arg `archTools()` call in
     `src/pi.ts` is unchanged, so nothing that calls the factory breaks; the
     parameter exists so the test suite can inject a fake crit dependency
     bundle, which the `ctx.git` and `ctx.exec` seams cannot carry.
  2. `arch_review`'s details carry more than the planned three fields:
     `request_review` adds `stateFile`, `files`, `seededComments`, `resumed`
     and `guidance`; `collect` adds `state`, `comments` and an optional
     `commentsError`; `reply` adds `posted`.
  3. `resume: false` is treated as `fresh` (see the specification deviations
     below).
- **Impact:** `promote-candidate` and `architecture-flows-and-docs` can pass
  `critDeps` in their tests and keep calling `archTools()` for production. No
  documented call shape changed. The report convention described below is now
  an input contract on other tickets: `fit-over-codebase` and `update-to-head`
  must write a report with a `## Assumptions` numbered list whose entries name
  the landing as `path.md:line`, or `request_review` refuses or seeds nothing.

### Specification deviations

1. **The report assumption format is an invented contract.** The spec says
   only that the agent "records the assumption in a numbered list in the
   report and as a thread in the review". `parseReportAssumptions` requires a
   heading named `Assumptions`; it silently seeds no comments when that
   heading is absent, but it throws, and `request_review` fails, when an
   entry under it names no landing location in the form `path.md:line`, or
   when the named line is past the end of the landing file. The report file
   itself must exist at `dirname(architecture_dir)/report.md` or the call is
   refused. None of that format is in the architecture or the specification;
   the last commit (`534cb1cb`) documents the convention in the tool
   description only. The refusal of an otherwise reviewable candidate over a
   report phrasing is a stop the spec did not call for, though it is confined
   to the review call itself.
2. **`resume: false` opens a confirmation prompt and discards a stored
   session.** The spec ties the confirmation prompt and the discard to `fresh:
   true` and says only that `resume` defaults to true and reuses a stored
   session. The implementation computes `fresh = p.fresh === true ||
   p.resume === false`, so a caller that passes `resume: false` gets the
   discard prompt, and a declined confirmation fails the call. The reading is
   defensible (the only way not to reuse a stored session is to discard it),
   but the coupling is not stated in the documents.
3. **The prose-basis guard degrades silently.** `committedArchitecture` reads
   the committed source architecture out of `git ls-tree`/`git show HEAD`
   under the description path, and returns null, skipping the guard entirely,
   when `ctx.git` is absent, when the git call fails, or when HEAD holds no
   markdown file under that path. In those cases a candidate whose
   `prose_basis` moved is reviewed instead of refused. In production `ctx.git`
   exists, so this only bites a misconfigured or non-repository session, but
   the guard is a hard refusal in the architecture and a soft one here.
4. **The committed source is copied to the system temp directory.** The
   prose-basis check writes the HEAD copy of the architecture markdown into
   `mkdtemp(join(tmpdir(), "arch-source-"))`, runs `validateArchitecture` with
   that as `sourceDir`, and removes it in a `finally`. The specification says
   tools write only inside the chosen architecture directory and the report
   beside it (user story 59). The copy is cleaned up and is not source, skills
   or configuration, and `src/arch/workspace.ts` sets the precedent of a temp
   worktree for analysis, but the write is outside the named locations and
   the architecture does not sanction it for this tool.
5. **crit's data directory is placed inside the description directory.**
   `request_review` passes `dataDir: join(architecture_dir, ".crit")` to
   `startOrResumeSession`, so crit's whole stored state sits inside the
   architecture output directory, not just the `review-state.json` the
   contract names. `readArchitecture` skips dot-prefixed entries so the
   directory is never read as a unit, but `writeArchitecture`'s prune walk
   (`listMarkdown`, `src/arch/model.ts:771`) does **not** skip dot
   directories, and the contract for the model module says "nothing else may
   live inside a description directory". Any markdown crit stores under
   `.crit` would be deleted by the next `arch_fit`, `arch_update` or
   `arch_promote` write, and `removeEmptyDirs` would remove `.crit` itself if
   the prune emptied it, leaving `review-state.json` pointing at a missing
   session. Today the fake and the crit module treat the review file as JSON,
   so nothing is lost yet; the invariant conflict is real.

### Abstraction usage

- Used/was specified: **yes**, with one addition.
  - Tool plumbing goes through `defStructured`, `outcome`, `findRoot`,
    `relPosix` and `isInside` from `src/tools/support.ts`; the family stays
    spread into `createTools` in `src/pi.ts` through the existing
    `...archTools()` call.
  - The description is read through `readArchitecture` and the prose-basis
    drift through `validateArchitecture(dir, { sourceDir })`; there is no
    second reader or validator.
  - Every crit call goes through `src/crit/index.ts`: `resolveCrit`,
    `startOrResumeSession`, `seedComments`, `readComments`,
    `replyToComments` and `watchRound`, each with the trailing `deps`, built
    from `nodeCritDeps(hostSeams(ctx))`. There is no direct crit spawn, no
    `crit install pi` and no path lookup outside the resolver.
  - Consent goes through `ctx.confirm`; the finished-round message and the
    live-session gate go through `ctx.sendMessage` and `ctx.hasUI`, both
    handed to the crit module as `CritHostSeams`; git reads go through
    `ctx.git`.
  - Disclosure is the registry row only: `arch_review` joined the
    `architecture` toolset in `src/disclosure.ts`, and the pins in
    `tests/gate-factory.test.ts`, `tests/opener-gate.test.ts`,
    `tests/plugin.test.ts` and `tests/skills.test.ts` were updated to match.
    No second activation path exists.
  - The addition is the `critDeps` builder on `archTools(options)`, which is
    the only way to hand the tool a fake crit dependency bundle for tests; it
    defaults to `nodeCritDeps`, so production behaviour is untouched.

### Out-of-scope changes

- None. The diff touches `src/tools/arch.ts`, the planned `src/disclosure.ts`
  registry row, the four tool-surface pin tests, and the new
  `tests/arch-review-tool.test.ts`. `src/pi.ts` needed no change.
- `docs/tasks/state.yaml` is modified in the working tree; that is the loop's
  own bookkeeping, not the implementation's.

### Deviation categories

- product: the report assumption format (`## Assumptions` numbered list with
  `path.md:line` landings), the mandatory `report.md` beside the description
  directory, and the hard refusals when an assumption names no landing or a
  landing past the end of the file.
- product: resume-time de-duplication of seeded assumption comments by
  reading the existing comments with `--all` and skipping any assumption
  number already present, a behaviour the documents do not mention.
- architecture: crit's data directory is placed inside the description
  directory as `.crit`, against the model module's "nothing else may live
  inside a description directory" invariant; the prune walk in
  `writeArchitecture` does not skip dot directories.
- spec: `resume: false` is equated with `fresh` and so opens a discard
  confirmation the documents attach only to `fresh: true`.
- spec: the prose-basis guard is skipped silently when `ctx.git` is absent,
  when the git call fails, or when HEAD holds no markdown under the
  description path.
- spec: the committed source architecture is copied into the system temp
  directory, a write outside the architecture directory and the report the
  specification allows.
- architecture: `archTools()` gained an optional `options` parameter and the
  exported `ArchToolsOptions` type, an additive extension of the factory's
  contracted no-arg shape.

### Ticket doc update needed?

Yes. Append to `## Implementation notes`: the review tool landed as planned,
thin over `src/crit/index.ts`, with `arch_review` registered in the
`architecture` toolset and `src/pi.ts` unchanged; `archTools()` now accepts
an optional `ArchToolsOptions { critDeps? }` so tests can inject a fake crit
bundle; the review state is `<architecture_dir>/review-state.json` with
`status` of `in_progress` or `finished`; crit's own data directory is
`<architecture_dir>/.crit`; the report sits at
`dirname(architecture_dir)/report.md` and must carry a `## Assumptions`
numbered list whose entries name the landing as `path.md:line`, which the
tool description documents; `resume: false` is treated as `fresh`.

### User attention needed?

Yes, for two reasons. The report assumption convention is a new input
contract that `fit-over-codebase`, `update-to-head` and
`architecture-flows-and-docs` have to honour and document, and it is
currently only in the tool description. And crit's `.crit` data directory
inside the description directory conflicts with the model writer's pruning
walk; either `listMarkdown` should skip dot-prefixed entries the way
`readArchitecture` does, or crit's data directory should move beside the
description directory while `review-state.json` stays inside it. The
`resume: false` coupling and the silent skip of the prose-basis guard are
smaller and could be settled at the same time.
