---
type: deviation report
title: Deviation report for architecture-model-validator
status: stable
---

## Deviation report: architecture-model-validator

Implementation: `ticket/architecture-model-validator`, eight commits from
`9c1ca05c` (round trip) to `1dfdfa3a` (gate repair), diffed against
`effort/architecture-fitting`.

### API surface changes

- **Planned:** `src/arch/model.ts` exports `readArchitecture(dir)` and
  `writeArchitecture(dir, arch)`; `src/arch/validate.ts` exports
  `validateArchitecture(dir, opts?: { sourceDir?: string })` returning
  `{ ok, refusals }` with `Refusal = { rule, unit?, path?, detail }` and the
  nine settled rule strings; the tool `arch_validate { architecture_dir,
  source_dir? }` returns text plus details `{ ok, refusals }`; the registry
  row `architecture` has `gate: "none"`, `takesTarget: false`, and a toolset
  starting at `arch_validate`.
- **Actual:** every planned export, refusal rule string and tool argument
  shape is present as written. Two differences:
  1. `src/arch/model.ts` exports additional helpers beyond the contract:
     `resolveOwner`, `selectorConflicts`, `resolveDeclaredRelationship`,
     `declaredRelationshipCovers`, `isUnitInSubtree`, `selectorRank`,
     `selectorMatches`, `relativeMarkdownPath`, `fileExists`. These are
     additive and are what the ownership and subtree-coverage criteria are
     proved against.
  2. `tw_open` changed: `effort` became `Type.Optional` in
     `buildOpenParameters`, and `validateOpenArgs` now skips the non-empty
     effort check for every registry entry whose `gate` is `"none"`. The
     architecture only asked that the `architecture` row open with no effort
     tree, so the relaxation also covers `intake`, `setup-workflow` and
     `skill-creator`: opening any of those without an effort now succeeds
     where it used to throw `requires a non-empty effort`.
- **Impact:** dependent tickets read the stable refusal strings and gain the
  ownership and coverage helpers they need (`architecture-diagrams`,
  `fit-over-codebase`, `update-to-head`). The `tw_open` schema change is
  visible to every consumer of the opener, to the gate-factory disclosure
  pins, and to the choreography prose that spells out an effort label for
  effort-free opens.

### Specification deviations

1. **`unknown-symbol-reference` checks `intended_api` only.** The
   architecture says a symbol named in `Provides` must exist "in
   `intended_api` or in real exports". With no provider in this ticket the
   validator only consults `intended_api`, so a `Provides` bullet naming a
   real export the author did not list is refused. The code comments this
   limitation; the fit and update tickets will have to widen or relax the
   rule once exports exist.
2. **`unmapped-files` trusts the parent's `Observed` prose.** The refusal
   fires on a `gaps: <files>` line in a subdivided unit's generated
   `Observed` section, because no extractor exists yet. A description whose
   `Observed` omits the gaps line validates clean even when files match no
   child. This is the only available source at this ticket level and the
   refusal text names the files and tells the model to create a sub-unit as
   required, but the rule is not yet grounded in the filesystem.
3. **The reader silently skips and the writer prunes.** `walkUnitDir` skips a
   directory with no `index.md` and ignores non-markdown files, so a broken
   subdivided unit's children vanish from the model with no refusal. It also
   reads every root-level `.md` file as a unit, so a `report.md` placed
   inside the architecture directory would be read as a unit named `report`.
   `writeArchitecture` then deletes every `.md` file in the directory that is
   not part of the model, a destructive prune the contract did not ask for.
   The architecture puts the report "beside" the description, so
   `fit-over-codebase` must keep `report.md` outside the description
   directory or this pair will clobber it.
4. **Stale counts and one garbled sentence after the manifest grew.** The
   gated manifest went from ten to eleven names and the opener relaxed its
   effort rule, but: `README.md` still says "the ten gated workflow skills"
   and "those ten"; `skills/engineering/task-workflow-overview/WORKFLOW-INTERNALS.md`
   still lists "an open needs a non-empty effort" among the argument-shape
   refusals; `skills/engineering/skill-creator/references/target-pi.md` still
   calls the manifest "a static manifest of ten workflow skill names".
   `docs/repo-gating.md` was updated to eleven, but the rewritten sentence
   reads "Every other `tw_*` tool, the `arch_*` family, and every writer stay
   the dispatcher companions `tw_next` and `tw_request_tool`, stays
   unregistered", which is ungrammatical (the substance, that the `arch_*`
   family is not registered in a gated repo, is correct against
   `GATED_REGISTERED_TOOLS`).
5. **`package.json` description escaped.** The literal `→` in the description
   field was rewritten as `\u2192`. The JSON is semantically identical and
   still prettier-clean, but it is an unrelated byte change.

### Abstraction usage

- Used/was specified: **yes**.
  - Tool plumbing goes through `defStructured` and `outcome` from
    `src/tools/support.ts`; the family is spread into `createTools` in
    `src/pi.ts` as `archTools()`, the ninth spread.
  - Front matter reads and writes through `src/core/frontmatter.ts` `parse`
    and `dump`; no second parser or emitter exists.
  - Disclosure goes through `SKILL_REGISTRY` and `GATED_SKILL_NAMES` only;
    `arch_validate` is registered always and disclosed by the `architecture`
    row's toolset, so it is unavailable until the skill opens.
  - Tests drive the tool in-process with a fake context, matching the
    existing tool-suite pattern, and the skill-surface pins extend
    `tests/skills.test.ts`, `tests/disclosure.test.ts`,
    `tests/gate-factory.test.ts`, `tests/opener-gate.test.ts` and
    `tests/plugin.test.ts` rather than adding a parallel suite.
  - No `tw_*` reimplementation, no second tool-activation path, and no write
    outside the source tree, the skills, the docs and the tests.
  - Two additions outside the named abstractions: a local
    `resolveInputPath` helper in `src/tools/arch.ts` (path resolution against
    `ctx.directory`, not `findRoot`), and the corpus skip described below.

### Out-of-scope changes

- `tests/skills.test.ts`: a new `CORPUS_SKIP_PATHS` set skipping `.pi/skills`
  in the prose and docs corpus walk, added in the gate-repair commit. It
  accommodates a local `crit install pi` skill install on the developer's
  machine, which belongs to `crit-integration-module`, not this ticket. It
  is a test-corpus change with no product effect and the comment explains
  why only that subdirectory is skipped.
- `src/disclosure.ts`: the `tw_open` effort relaxation for every `gate:
  "none"` entry as described above, which changes three pre-existing skills'
  open behaviour.
- `docs/repo-gating.md`: manual rewrapping of the registration bullet,
  leaving one line long and the sentence garbled.
- `package.json`: the `→` to `\u2192` escape in an unrelated field.
- `docs/tasks/state.yaml` is modified in the working tree (`task:
  architecture-model-validator`); that is the loop's own bookkeeping, not the
  implementation's.

### Deviation categories

- spec: `unknown-symbol-reference` checks `intended_api` only, not real
  exports as the architecture states.
- spec: `unmapped-files` is inferred from the parent's `Observed` `gaps`
  line rather than verified against the source tree.
- spec: stale "ten" counts in `README.md`, `WORKFLOW-INTERNALS.md` and
  `skill-creator/references/target-pi.md`, and the garbled
  `docs/repo-gating.md` registration sentence.
- scope: the `tw_open` effort relaxation applied to every gate-none skill
  rather than only the `architecture` row.
- scope: the `.pi/skills` corpus skip in `tests/skills.test.ts` and the
  `package.json` unicode escape.
- product: `writeArchitecture` deletes non-model markdown files in the
  architecture directory, and `readArchitecture` treats any root-level
  markdown file as a unit, so a report placed inside the description
  directory would be read as a unit and then deleted.

### Ticket doc update needed?

Yes. Append to `## Implementation notes`: the planned model, validator,
refusal rule strings, `arch_validate` tool and skill surface landed as the
per-ticket contract states; `src/arch/model.ts` additionally exports the
ownership and subtree-coverage helpers (`resolveOwner`,
`selectorConflicts`, `resolveDeclaredRelationship`,
`declaredRelationshipCovers`, `isUnitInSubtree`, `selectorRank`,
`selectorMatches`); `tw_open`'s `effort` argument is now optional and the
non-empty effort requirement applies only to entries whose gate is not
`none`, so the `architecture`, `intake`, `setup-workflow` and
`skill-creator` opens need no effort label; a `crit install pi` local skill
directory (`.pi/skills`) is skipped by the docs corpus walk in
`tests/skills.test.ts`; the `README.md`, `WORKFLOW-INTERNALS.md` and
`skill-creator` reference counts still say ten gated skills.

### User attention needed?

Yes. The `tw_open` parameter schema and its effort requirement changed for
pre-existing gate-none skills, which is an API surface difference the
architecture did not spell out; the corpus skip and the `package.json`
escape are scope additions; and the stale doc counts plus the garbled
`docs/repo-gating.md` sentence should be corrected by whoever next touches
the gated manifest.
