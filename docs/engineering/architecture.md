# architecture

## What it does

`architecture` is the user-invoked entry point to the standalone architecture
capability. It has two modes, `fit` and `update`, and one review loop, and it
discloses five architecture tools when opened: `arch_fit`, `arch_update`,
`arch_validate`, `arch_review`, and `arch_promote` (`tw_feedback` rides along
so an open phase can always report friction). They write only inside the
chosen architecture directory and the report beside it; a clean architecture
is written only by `arch_promote`.

`fit` fits a reviewed architecture description over a codebase at clean `HEAD`.
It asks once where to write the result, suggesting
`${REPO_ROOT}/docs/architecture/` and accepting any path, and records the code
commit the description describes. `arch_fit { destination, describe_commit? }`
analyzes the committed state, derives the units and sub-units with their
ownership, relationships, and evidence from the facts, drafts the authored
intent, writes the description and its report, and validates what it wrote. It
refuses a destination that already holds an architecture or any other entry, so
the directory is empty until it writes. The agent then corrects whatever the
returned validation refusals name in the written description, re-checks it with
`arch_validate`, and hands the destination to the review.

`update` carries an existing description forward to current `HEAD`. It asks
where the source architecture is, refuses when the source records no valid base
commit, compares the facts at the base commit with those at `HEAD`, and writes
the candidate into the working tree as one ordinary description plus a thin
review-aid layer through `arch_update { source_dir, tier_raises? }`. The source
stays untouched until approval.

Review runs through `arch_review` in working-tree mode over the root index,
every unit file, and the report, and shows the working-tree diff with rendered
before-and-after views. `request_review` verifies the description and the
prose basis, starts crit, seeds each assumption as comment threads on the line
where it landed and on its report entry, and returns at once; `collect` reads
a finished round; `reply` posts replies and can never resolve a thread. The
agent revises the candidate and continues the round until the reviewer
approves. The approve click is the authoritative handoff, and `arch_promote`
then validates the closed state, strips the review aids, swaps the extended
legend back to the regular one, recomputes each unit's prose basis, sets the
new described commit, drops `base_commit`, and appends the `replacement_history`
entry. Replacing the source asks for explicit confirmation once.

An agent run completes on its own: where it would once have asked, it decides
and records the assumption in the report's numbered list and as a review
thread. It stops mid-run only for a hard blocker: a missing or unreadable
source, an unresolvable base commit, a destination holding conflicting files,
or an unavailable tool or provider.

The description schema, vocabulary, and refusal rules live in the model-invoked
`architecture-core` skill. The existing `codebase-design` and
`improve-codebase-architecture` skills stay unchanged.

## When to reach for it

Reach for `/skill:architecture fit` when a repository has no architecture
description yet and you want a reviewed, evidence-backed one. Reach for
`/skill:architecture update` when an existing description must catch up with
code that landed since its recorded commit. Reach for it as a standalone
capability; it does not run inside the planning or implementation phases and
needs no effort tree.

## Common questions

**Where does the architecture live?**
Wherever you choose. Fit asks once, suggests `${REPO_ROOT}/docs/architecture/`,
and accepts any path, including one outside the repository.

**Where does the fit report live?**
Beside the architecture directory, never inside it. Every root-level markdown
file in the description directory is read as a unit, and the writer prunes
markdown that is not part of the model, so a report placed inside would be
read as a unit and then deleted.

**How does a fit decide the units, sub-units and ownership?**
It derives the layout from the analyzed files alone. The deepest directory that
every analyzed file shares is the scope root, its sub-directories become root
units, and each directory unit carries a `path-prefix` selector for the path it
covers. A directory unit with sub-directories is subdivided and owns nothing
directly, and its Observed section shows the tiling: children, scope file
count, files owned by sub-units, and gaps. A file sitting directly under a
subdivided directory becomes its own leaf sub-unit with a `path` selector and a
slug from its file stem (`index` is reserved for the parent's index file and
becomes `index-module`). One case leaves a file unmapped: when its slug
collides with a sibling sub-unit's slug (a `model.ts` beside `model/`), the
file matches no child, appears in no unit's ownership list, and is named in
the parent's Observed line with the instruction to create a sub-unit, which
raises `unmapped-files`. Ownership is then resolved through the model's own
selector rule, so the fit checks its ownership with the same code the
validator enforces. Exported top-level declarations seed each unit's
`intended_api` and its `Provides` bullets, observed resolved imports become
declared relationships with their import sites and evidence, and observed
external packages are recorded in the unit's Observed section while
`external_rules` starts empty: the allow and forbid lists are authored intent,
so the fit does not copy every observed package into the allow list and make
the rule check vacuous.

Two things to know about the names. Root unit names drop the common directory
prefix of the analyzed files, so sources that all sit under `src/` yield root
units like `core` and `loop`, while a repository whose analyzed files span
`src/` and `tests/` keeps `src/core` and so on; the selectors always carry the
full repository-relative path, so ownership and tiling stay correct either way.
And unit names are durable once fitted, because an update preserves them, so
they are worth reading in the review.

**What does `describe_commit` do?**
It records the commit the description describes. The value is resolved through
`git rev-parse --verify <ref>^{commit}`, so a short SHA or a branch name is
accepted and normalised to the full commit id, and a value that resolves to no
commit fails the call. The analysis always runs at `HEAD`; when the recorded
commit differs from the analyzed one, the fit adds a numbered assumption naming
both.

**What happens when something is already at the destination?**
The fit refuses before writing anything: a destination that exists as a file, a
destination directory that already holds an architecture (`index.md`), one that
holds any other entry (conflicting files), and an existing `report.md` beside
the destination. A relative destination resolves against the session
directory.

**How is an assumption recorded in the report?**
The report at `report.md` beside the description directory carries an
`## Assumptions` numbered list, and each entry names where the assumption
landed as `path.md:line`, relative to the repository root or the description
directory. The review seeds one comment per assumption on that landing line and
one on its entry in the report. A candidate whose report is missing, whose
entry names no landing, or whose landing line is not in the reviewed markdown
is refused before a session starts, and so is a candidate whose prose basis
differs from the committed source.

**Does the review install crit, and where?**
It uses a crit already on your `PATH` when its version is in the accepted
range, and otherwise a copy in the per-platform user cache
(`pi-task-workflow/crit` under the cache directory). When neither works it
asks in a confirmation dialog before downloading anything, verifies the asset
against the published checksums, stores it in that cache, and never adds
anything to `PATH`. A binary that is not crit (the CRIU image tool shares the
name) or is outside the accepted range is rejected. Declining the download
aborts the run with a report that it cannot continue without crit; you can
install crit yourself, or tell it to retry and approve.

**Where does the review state live, and can I resume a review?**
In the description directory as `review-state.json`, committed with the
description, so a review survives a commit, a push and a fresh session without
the original conversation. Starting a review again resumes the stored session
and does not seed an assumption thread a second time; asking for a fresh review
discards the stored session after one confirmation, and declining that
confirmation fails the call. While a round runs the agent is notified when you
finish instead of polling, and its collect and reply calls refuse until then.
Switch crit's diff scope to the Unstaged view to read the rendered
before-and-after page for each file.

**What does crit do when a round finishes?**
Crit 0.25.1 removes its review file and stops its daemon on an approved finish,
while an unapproved finish keeps both so the next round can reconnect; resuming
a stored session uses `crit --session <id>` and increments crit's round number.
Because the approved cleanup removes the review file, `collect` after approval
reads the resolved threads and their replies from the final comment snapshot
the review tool stored in `review-state.json` when the approved line appeared.
Crit's line comment ids are `c_` and review-level ids `r_` followed by six hex
digits, session ids are twelve hex digits, and the daemon URL is
`http://localhost:<port>`; `crit --version` prints the version line followed by
a second tagline line. The daemon picks up comments written through the crit
CLI after a short polling delay (about two seconds on the machine measured), so
the seeded threads appear in the browser UI just after the review opens; wait
for every seeded thread to appear before finishing, because a finish issued
before that sync reads an empty review and can approve while comments are
still unresolved.

**What does the analysis tell me when it could not cover everything?**
Every fact names its producer, its evidence tier (semantic, exact syntax, or
path-derived inference), and its version, and coverage is recorded per
language and per file. Provider selection picks a native adapter where one
supports the language and the fallback otherwise, and both are visible in the
result. Where coverage is incomplete, an empty edge list is reported as a gap,
never as "no dependency": a parse error, an unanalyzed file, or fewer files
analyzed than seen all make the language incomplete. A test double is labelled
synthetic in every fact it contributes. One detail matters when reading a fit
of a repository with dependencies: the dependency claim counts every gap kind,
so a run that records external packages (`external-source`) or a type error
(`type-error`) reports partial analysis even where every language's file
coverage is complete. Read the gap kinds in the report before reading a
partial line as missing analysis.

**How is TypeScript analyzed?**
TypeScript gets the native semantic adapter, which runs in-process on its own
pinned TypeScript 5.x, never the target repository's compiler and never the
compiler this package builds with. It reads the target's `tsconfig.json`
options when they are readable and otherwise walks the `.ts` and `.tsx` files,
and resolves imports, exports, bindings and usages through the real type
checker, so a usage names its containing function or method and a cross-file
binding is claimed only where the checker proves it. Built-in modules are
normalized to `node:` and never counted unresolved, a non-literal dynamic
import stays unresolved, and external package sources are skipped and reported
as coverage gaps rather than extracted as the target's declarations. Usage
evidence is aggregated and sampled per file (1000 records by default). The
facts are semantic evidence (`E1`), and they are used for TypeScript whenever a
native adapter is offered.

**Which languages use the fallback, and what does it claim?**
Any language without a native adapter is read by the bundled Tree-sitter
fallback, whose three pinned grammars (TypeScript, Go and Python) ship in the
package, so nothing needs a compiler or a native build toolchain on your
machine. It gives exact declarations and ranges, raw imports and their aliases,
containing scopes, and visibility with the rule behind it or an explicit
unknown. A cross-file binding is never
invented from a matching name: a usage stays unresolved unless a path rule
proves the target. Package paths and Go `internal/` reachability are
path-derived inference at the lowest tier, and a resolution proved only by a
path rule is labelled path-derived beside its tier rather than presented as
exact syntax. A parse failure is reported as a coverage gap with its file and
grammar version, never as an empty result, and usage evidence is aggregated
and sampled rather than kept in full.

**How are external package allow and forbid rules checked?**
Every unit's Observed section records the full set of external packages it
imports, and the generated `external rules` line is derived from the unit's
authored rules, its exceptions, and those observations. A forbid entry naming
an observed package is a violation, and so is an observed package outside a
non-empty allow list; an empty allow list restricts nothing. Validation refuses
each unpermitted violation with `external-rule-violation`, naming the unit and
the package. A matching authored exception, carrying the package as its target,
the forbid rule it breaks, and a reason, permits the violation and the Observed
line records the reason. A unit with no authored rules reports `no rules
authored` rather than claiming its packages are allowed. A fit and an update of
a newly added unit both leave the allow and forbid lists empty for the review to
author. The check reads the packages from the unit's generated Observed section,
so a leaf unit whose Observed section omits the `external packages:` line, and a
subdivided unit, which has none, are not checked; a fit or update always writes
the line, so only a hand edit drops it.

**What do the symbols in a diagram mean?**
An arrow from A to B means A depends on B. A solid arrow with a short label is
a declared relationship. A dashed red arrow with a red `?` badge is an observed
dependency nobody declared. A dashed amber arrow with an amber `∅` badge is a
declared relationship the code does not show. A grey-blue arrow with a `≠`
badge is a recorded exception, a permitted violation with its reason. The legend
above the root diagram says the same, sits between fixed comment markers, and
stays in the promoted description; while you review it carries one extra line
naming the diff badges, and promotion swaps it back to the model's own
symbols. The badges are drawn shapes rather than emoji, so a machine with no
emoji font renders them.

**What does an update change in the description?**
It writes the candidate over the source path in the working tree, so the review
diff is against the committed source, and its report sits beside the source
directory at `dirname(source_dir)/report.md`. Surviving units keep their names,
selectors, authored prose and assignments, and each unit's `prose_basis` is
copied verbatim. Observed lines, providers and coverage are refreshed, the
described commit becomes `HEAD`, and the source's described commit is recorded
as `base_commit`. A declared relationship whose observed edge no longer appears
in the unit's subtree is retired: the declaration and its `Relationship` prose
section are removed, and the removal is reported in the change summary, the
report and the diagram change note. Retirement is the only path `update` takes
for a vanished edge, so the `∅` unobserved declaration is still rendered but is
reachable only by hand editing: `fit` declares every observed edge and `update`
retires one whose edge disappeared.

**How does an update choose a unit's change tier?**
From the strict ladder `fix or optimization`, `feature`, `structural-import`,
`structural`, `new`, `removed`, lowest to highest, the unit takes the highest
tier among its changes. The tool sets the fact-implied floor from the change
categories (a removed unit is `removed`, an added one `new`, new or removed
children `structural`, added or removed edges, declarations or undeclared
entries `structural-import`, ownership, export and external changes `feature`,
a content-only change or a newly opened recheck `fix or optimization`), and the
agent may raise a unit above it by passing the unit, the tier and a `why` (the
tool refuses an unknown tier or unit and a blank `why`, and records the text
verbatim in the report and a review assumption). A unit with no change carries
no tier and no badge.

**When does an update flag a prose recheck?**
When the unit's observed facts differ between the source's base commit and
`HEAD`, or when the unit's prose still names a unit, path or symbol that no
longer exists. The flag is `prose_recheck: {status: open}`, shown with its
badge while under review, and it clears only by editing the prose or by
recording an acknowledged reason against the source basis. A newly added unit
gets none, because all of its prose is new.

**Can an update overwrite my description without asking?**
No. Update writes the candidate into the working tree beside the committed
source. Promotion, through `arch_promote { source_dir, confirm? }`, replaces
the source only after your explicit confirmation. Leave `confirm` omitted and
the tool asks once through the confirmation dialog; `confirm: true` answers yes
and `confirm: false` declines without a dialog, so the agent passes
`confirm: true` only after you confirm in conversation. Declining leaves the
description files and `HEAD` untouched. A session with no dialog and no
`confirm` argument refuses the replacement rather than replacing the source
silently. The promoted copy is committed with a pathspec scoped to the
description directory and excluding its `.crit` data directory, so unrelated
staged work is left alone.

**What does promotion write into the root index?**
It resolves the candidate's described commit through
`git rev-parse --verify <ref>^{commit}`, writes that commit as
`described_commit`, drops the candidate's `base_commit` (the promoted copy is an
authoritative description in the fit shape, and nothing reads `base_commit`
after promotion), and appends one entry to `replacement_history` with
`old_described_commit`, `new_described_commit` and `when` in ISO-8601 form. Any
earlier history entries are kept, and a description promoted for the first time
from nothing gains no entry.

**What happens when a unit gained or lost children?**
The unit form follows the tree. A subdivided unit whose every child was removed
collapses into a leaf file with its stale diagram dropped, and a leaf that
gained children becomes a directory with a rendered diagram. The root unit list
is regenerated from the normalized tree, so a collapsed or removed unit is no
longer listed.

**Who applies a corrected review thread?**
The agent does, after collecting the finished round and before calling
promotion: a resolved thread keeps the candidate, a reply that corrects an
assumption is edited into the candidate, and promotion then promotes whatever
the candidate holds. Promotion itself never persists reply text into the
artifact. Promotion also refuses while any undeclared edge is open, any prose
recheck is open, or the stored review state at `<architecture_dir>/review-state.json`
shows a round in progress, unresolved comments, or a finished round that was
not approved.

**What if my working tree is dirty?**
Fit and update both analyze a clean tree: a clean checkout in place, a dirty
one through a temporary detached worktree at `HEAD`, and update runs the base
commit through a detached worktree too whenever it is not `HEAD` on a clean
tree, so uncommitted work is neither analyzed nor touched. An update still
writes its candidate over the source path in your working tree, so an
uncommitted edit inside the description directory is replaced by the
candidate.

**Can the model change a prose basis to clear a recheck?**
No. The candidate copies `prose_basis` verbatim from the source, validation
refuses a moved basis, and promotion is the only writer of a new basis. An open
recheck clears by editing the prose or by recording an acknowledged reason.

**Does this replace codebase-design or improve-codebase-architecture?**
No. Both stay as they are; this capability adds a recorded, reviewable model on
top of the same repository.

## It's working if

- `/skill:architecture fit` asks once for the destination, states the described
  commit, and produces a description that validates clean.
- `/skill:architecture update` asks for the source, drafts newly observed edges
  as open, and shows every change as a reviewable working-tree diff.
- Every assumption appears in the report's numbered list and as a review
  thread on the line where it landed.
- Approval promotes the reviewed copy mechanically and leaves the source
  untouched until you confirm the replacement.
- Nothing is promoted while an undeclared edge, a prose recheck, or a review
  comment is open.
