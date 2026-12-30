---
type: deviation report
title: Deviation report for enforce-external-package-allow-and-forbid-rules
status: stable
---

## Deviation report: enforce-external-package-allow-and-forbid-rules

Implementation: `ticket/enforce-external-package-allow-and-forbid-rules`, one
commit (`082c0b56`) on top of `effort/architecture-fitting`, diffed against it.
It adds `checkExternalRules`, `externalRulesLineFor`,
`observedExternalPackages`, `ExternalRuleCheck` and `ExternalRuleViolation` to
`src/arch/observe.ts`, threads the unit's authored rules and exceptions into
`observedLinesFor`, adds the `external-rule-violation` refusal to
`src/arch/validate.ts`, stops `src/arch/fit.ts` and `src/arch/update.ts`
authoring an allow list from the observed packages and rewords their prose
clause from "allowed" to "recorded", and re-syncs
`docs/engineering/architecture.md`, `docs/engineering/architecture-core.md`,
`skills/engineering/architecture/SKILL.md` and
`skills/engineering/architecture-core/SKILL.md`. The gate ran clean:
typecheck, typecheck:tests, test (92 files, 2976 tests) and format.

All four requirements of the ticket are met. (1) Forbid entries and allow lists
are compared with the observed packages and each unpermitted violation is
refused with `external-rule-violation` naming the unit and the package, and an
authored exception permits a violation with its reason recorded. (2) The
generated Observed line is derived from the rules and observations
(`no rules authored`, `permitted by exception: ...`, `violation: ...`,
`no external packages observed`, `all observed packages allowed`) instead of a
fixed string. (3) The fit and an update's new unit carry
`external_rules: { allow: [], forbid: [] }`, documented in the four prose files
as "the allow and forbid lists are authored intent". (4) The suite covers a
forbidden package with no exception, the same with a matching exception, an
exception naming another package, an allow-list violation and a permitted
package, plus the Observed line for each case, in `tests/arch-validate.test.ts`,
`tests/arch-update.test.ts` and `tests/arch-fit.test.ts`. No em-dashes were
added anywhere in the diff, and no skill was added, renamed or removed, so
`README.md`, the bucket README and `package.json` stay untouched.

### API surface changes

- **Planned:** the architecture's `architecture-model-validator` contract
  enumerates the validator's stable refusal rule strings as the nine
  `unmapped-files`, `multiple-owners`, `exception-without-rule`,
  `unknown-unit-reference`, `unknown-symbol-reference`, `duplicate-heading`,
  `declared-relationship-without-prose`, `missing-prose-basis` and
  `prose-basis-moved`. Its module map entry for `src/arch/observe.ts` names the
  unit derivation, `observeUnits`, the observation types, the ownership and
  evidence helpers, `proseBasisFor`, `buildProviderRecords`, `coverageSummary`
  and the provider and coverage summary types. The ticket asked for a check
  surfaced through validation and for re-syncing the docs "if the generated
  Observed section or refusal set changes", so a new refusal rule was
  anticipated without being named.
- **Actual:** `RefusalRule` gained a tenth value, `external-rule-violation`
  (`src/arch/validate.ts:22`), produced at `src/arch/validate.ts:183-199` with
  `{ rule, unit, path, detail }` where the detail names the package and either
  `violates forbid rule '<rule>'` or `is not on the allow list (<list>)`.
  `src/arch/observe.ts` exports `ExternalRuleViolation` (`:370`),
  `ExternalRuleCheck` (`:380`), `checkExternalRules(packages, rules,
  exceptions)` (`:398`), `externalRulesLineFor(packages, rules, exceptions)`
  (`:449`) and `observedExternalPackages(lines)` (`:476`), and
  `observedLinesFor` gained an optional fifth parameter
  `external: { rules?, exceptions? }` defaulting to `{}` (`:495-502`).
- **Impact:** additive and backward compatible. `observedLinesFor`'s new
  parameter is optional, so existing callers compile unchanged, and the three
  existing call sites in `src/arch/fit.ts:325`, `src/arch/update.ts:1200` and
  `src/arch/update.ts:1240` all pass explicit rules. `validateArchitecture` is
  the one validator, so `arch_validate`, `arch_fit`, `arch_update` and
  `arch_promote` (through promotion's closed-state gate) now all refuse a
  candidate whose Observed packages break a preserved rule; a dependent that
  switches exhaustively on `RefusalRule` needs the tenth value. No tool surface
  changed: `src/tools/arch.ts` and `src/disclosure.ts` are untouched and the
  tool count stays at 48.

### Specification deviations

1. **An allow-list violation can only be knowingly permitted by naming an
   unrelated forbid rule.** Planned: the architecture says "a knowingly
   permitted violation is a separate authored exception list naming the target,
   the rule it breaks, and the reason; validation refuses an exception that no
   forbid rule supports", and the ticket asks the check to honour the authored
   exception list "so a knowingly permitted violation passes with its recorded
   reason". Actual: `checkExternalRules` permits a `not-on-allow-list` violation
   when an exception carries the package as `target`, a non-blank `reason` and
   any non-blank `rule` (`src/arch/observe.ts:421-428`), while the unchanged
   `exception-without-rule` rule still requires that `rule` to appear in the
   unit's `forbid` list (`src/arch/validate.ts:167-178`). A unit with an allow
   list and no forbid list therefore cannot knowingly permit an allow-list
   violation: the exception is counted as permitting the violation and is
   refused anyway as `exception-without-rule`. A unit that happens to carry an
   unrelated forbid rule can silence an allow-list violation by naming that
   forbid rule on an exception for the non-allowed package, so the recorded
   rule does not describe what the exception permits. Impact: no test exercises
   this path; nothing else in the effort depends on it. A coherent fix needs a
   vocabulary decision (a literal rule name for allow-list exceptions, or
   dropping exception support for allow violations) rather than a mechanical
   repair.

2. **The check reads the generated Observed line, not provider facts.** Planned:
   the ticket says the observed packages are "the tool-derived external package
   records from provider facts", and user story 26 asks that a violation "cannot
   hide behind an omitted dependency". Actual: `validateArchitecture` has no
   fact source and reads the packages back out of the unit's generated
   `Observed` section with `observedExternalPackages`
   (`src/arch/validate.ts:184-185`, `src/arch/observe.ts:476-488`), the single
   grammar the one Observed writer emits as `external packages: name (count)`,
   `none`, or an empty value. A unit whose Observed section omits that line is
   exempt from the check, and a subdivided unit, which owns nothing directly and
   has no such line, is never checked. Impact: this mirrors the precedent the
   architecture records for `unmapped-files`, which reads a `gaps:` line out of
   the generated Observed section "because no extractor exists at this level".
   Every fit and update run regenerates the section through `observedLinesFor`,
   so a tool-produced architecture always carries the line; only a hand-edited
   one can drop it.

3. **One consequence of correcting the line, not a divergence.** A source
   architecture fitted before this change carries the fixed line
   `external rules: all observed packages allowed` with empty rules, so the
   first update after this change rewrites that line in every unit to
   `external rules: no rules authored` and marks it as a changed Observed line
   in the `±` review aids. That is the correction showing up in the diff, as
   intended, and it happens on the review surface rather than silently.

### Abstraction usage

- Used/was specified: **yes**.
  - The comparison lives once, in `checkExternalRules` in the shared
    observation seam `src/arch/observe.ts`, and is read by both the validator
    (`src/arch/validate.ts:184`) and the single Observed writer
    (`externalRulesLineFor` at `src/arch/observe.ts:545`), so the generated line
    and the refusal can never disagree about what the check established.
  - One Observed writer stays: `observedLinesFor` in `src/arch/observe.ts` is
    called by the fit (`src/arch/fit.ts:325`) and by both branches of the
    update, the preserved unit (`src/arch/update.ts:1200`) and the new unit
    (`src/arch/update.ts:1238`), with no second emitter.
  - No second validator, no second fact model, no new tool and no new file.
  - `src/arch/fit.ts` and `src/arch/update.ts` now both leave `external_rules`
    empty (`src/arch/fit.ts:384`, `src/arch/update.ts:1225`), which is the same
    value the observation seam's own `stubUnit` already carried
    (`src/arch/observe.ts:683`), and their assumption prose changed only in the
    one word "allowed" to "recorded" (`src/arch/fit.ts:239`,
    `src/arch/update.ts:481`).
  - The docs re-sync follows the repository's rules: the two docs pages keep
    their four sections and gain a Common questions entry, the two skills keep
    their split (`architecture-core` owns the schema and refusal rules,
    `architecture` owns the operator flow), and the registration, READMEs and
    router needed no change because no skill changed.
  - Package names are matched exactly against the `allow` and `forbid` entries,
    with no selector, glob or prefix semantics invented; the architecture
    describes the lists as authored rule lists without a matching grammar, and
    an exact name is the narrowest reading.

### Out-of-scope changes

- None. The two files the ticket did not name are
  `docs/engineering/architecture-core.md` and
  `skills/engineering/architecture-core/SKILL.md`, both touched only to keep the
  refusal rule list and the external-rules paragraph truthful after the refusal
  set gained `external-rule-violation`; the ticket's instruction to re-sync the
  architecture skill prose when the refusal set changes covers them, since
  `architecture-core` is the skill that carries the refusal rule list.
- `docs/tasks/architecture-fitting/architecture.md` itself was not touched. It
  still records, at lines 127, 248 and 401, that the Observed external-rules
  line is hard-coded and that the rules are checked nowhere, and its
  `architecture-model-validator` contract still enumerates nine refusal rules.
  Every earlier ticket's reconciliation of that file landed as a separate docs
  commit, so leaving it for the loop's reconcile step matches the effort's
  practice, but the document now understates what the code does.
- `docs/tasks/state.yaml` is modified in the working tree; that is the loop's
  own bookkeeping, not the implementation's.

### Deviation categories

- architecture: `RefusalRule` gained `external-rule-violation`, a tenth refusal
  rule the architecture's `architecture-model-validator` contract does not
  enumerate, and the refusal vocabulary is a contract the architecture calls
  stable.
- architecture: `src/arch/observe.ts` exports `ExternalRuleViolation`,
  `ExternalRuleCheck`, `checkExternalRules`, `externalRulesLineFor` and
  `observedExternalPackages`, and `observedLinesFor` gained an optional
  `external: { rules?, exceptions? }` parameter, none of them in the
  architecture's export list for that module.
- spec: the check compares the observed packages read back out of the generated
  `Observed` section rather than the provider facts the ticket names, so a unit
  whose Observed section omits the `external packages:` line is exempt.
- product: an allow-list violation is permitted by any exception naming the
  package with a non-blank rule, while `exception-without-rule` still requires
  that rule to be a forbid rule on the unit, so an allow-list violation can only
  be permitted by naming an unrelated forbid rule.

### Ticket doc update needed?

Yes. Append to the ticket a `## Implementation notes` section recording: the
comparison landed as `checkExternalRules` in `src/arch/observe.ts`, read by
`validateArchitecture` through the new `external-rule-violation` refusal and by
`externalRulesLineFor` through the single `observedLinesFor` writer; the check
reads the packages from the generated `external packages:` Observed line via
`observedExternalPackages`; an empty allow list restricts nothing and a
non-empty one admits only the packages it names; a forbid entry naming an
observed package wins over the allow list; a forbid violation is permitted by an
exception whose `target` is the package and whose `rule` is that forbid rule,
with a non-blank reason; the Observed line reads `no rules authored`,
`no external packages observed`, `all observed packages allowed`,
`permitted by exception: ...` or `violation: ...`; `fit` and an update's new
unit carry empty `external_rules` and their assumption prose says "recorded"
rather than "allowed"; and the docs pages and both skills were re-synced. Note
also the open allow-list exception inconsistency above.

### User attention needed?

Yes, for one small decision, and no for anything blocking.

The API surface grew additively: one new refusal rule string, five new exports
from the observation seam and one optional parameter on `observedLinesFor`. All
of it was anticipated by the ticket's "if the refusal set changes" clause, none
of it changes a tool contract, and the docs and both skills already name the new
rule.

The decision is the allow-list exception path. Today an exception can permit a
package outside a non-empty allow list only by naming a rule that must also
exist in the unit's `forbid` list, which cannot be what the exception means. The
narrow options are: treat the exception's `rule` for an allow-list violation as
unconstrained by `exception-without-rule` (for example accept a reserved rule
name such as `allow-list`), or refuse exceptions on allow-list violations and
require the allow list itself to be edited. Either is a few lines in
`src/arch/validate.ts` and `src/arch/observe.ts` plus one test; neither was
decided by the documents, so it is left as it landed rather than guessed at.

Nothing here contradicts the spirit of the ticket: a forbid rule now bites, an
allow list now bites, a violation is refused by name instead of hidden behind a
hard-coded compliance line, a fitted unit no longer authors a vacuous allow
list, and the generated Observed line never claims more than the check
established.
