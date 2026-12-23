---
type: task
subtype: research
title: Map and design the deviation ledger, propagation, and end-of-effort reconciliation
status: deprecated
workflow_state: done
blocked_by: []
---

Decision to settle: how architecture, specification, scope, and product deviations are represented, carried to later tickets and the rest of the chain, and presented to the operator for one end-of-effort reconciliation decision.

Known constraints from `non-negotiables`: benign deviations never interrupt the loop; the loop escalates only when a deviation is fundamental (a divergence from the spirit or mission of the task or effort) and the model cannot act on it with certainty; a clear contradiction with a certain in-scope fix is sent back to the implementation agent without operator involvement. The record must cover architecture and specification/scope deviations.

Work: inspect the current deviation reporter, architecture writer, journal, chain briefs, ticket notes, effort review, handback, and report seams. Identify where a deviation record can live, how later tickets and the chain read it, how a fundamental-without-certain-remedy decision is reached, and how the end-of-effort reconciliation view is rendered. Record findings in `## Notes` through `tw_write_task_note` and write the recommended design into the map before marking done.

Recommended answer: a recorded deviation ledger carried in the existing local journal and rendered into ticket and effort briefs, with one end-of-effort deviations section in the handback and review artifact.

## Notes

## Findings

Question: how architecture, specification, scope, and product deviations should be represented, carried to later tickets and the chain, and presented to the operator for one end-of-effort reconciliation decision.

Sources (read directly, high confidence): `src/loop/chain.ts:881-935` (feature-only deviation step and hard scope stop), `src/loop/chain.ts:576-581` (base pointers), `src/loop/steps.ts:69-77` (deviation envelope), `src/loop/journal.ts:37-100,397-484` (row kinds and append), `src/loop/chain.ts:230-233` (`TicketChainInput.extraContext`), `src/loop/drive.ts:388-552` (`workTickets` overwrites `report.chain` per ticket and never passes `extraContext`), `src/loop/closeout.ts:602-755` (level reconcile), `src/loop/effort-pass.ts:240-283,412-478` (deviation lines, reconciler pointers, coherence), `src/loop/review-loop.ts:510-586` (reconcile and review pointers), `src/loop/report.ts:148-286`, `src/loop/handback.ts:36-140`, `src/loop/prompt-layers.ts:155-174`, `agents/loop-deviation-reporter.md`, `src/agents/procedures/deviation-procedure.md`, `agents/loop-architecture-reconciler.md`, `agents/loop-effort-reviewer.md`, `docs/tasks/effort-loop-autonomy/tasks/non-negotiables/task.md`.

Current facts:
- The deviation step runs only for feature tickets (`chain.ts:881-882`); bug tickets skip it.
- The reporter agent writes the report prose directly to `docs/tasks/<effort>/tickets/<slug>/deviation-reports/<slug>.md` (the write-lock exemption at `src/pi.ts:256`). The structured envelope has only `divergences: string[]`, `out_of_scope: boolean`, and `api_surface_changed: boolean` (`steps.ts:69-77`, `chain.ts:280-284`). There is no category for architecture/spec/scope/product, no severity or fundamental field, no remedy/confidence field, and no status.
- The hard scope stop is code: `out_of_scope || api_surface_changed` returns `stop("scope-stop", "deviation", ...)` before landing (`chain.ts:925-935`); the ticket stays ready and the land step never runs. It does not climb (`tests/escalation-ladder.test.ts:464-491`) and restarts the same rung on resume (`journal.ts:528,555-566`).
- Architecture is written only through `tw_write_architecture` (`src/tools/effort.ts:543-633`). The read-only reconciler returns sections and loop code writes them (`closeout.ts:631-656`) at level close, end-of-effort pass, and before the review loop (`effort-pass.ts:412-470`, `review-loop.ts:510-570`). Spec has no equivalence: nothing rewrites spec content during the loop (`tw_write_spec` at `effort.ts:518-541` is unused by the loop).
- The tdd worker structurally cannot write `docs/tasks/` (write lockdown and no `tw_*` tools); tests pin that no loop agent holds a `tw_*` tool.
- Later tickets receive no deviation information. `TicketChainInput.extraContext` exists and is appended to dispatch context, but `runChainForTicket` in `drive.ts:508-552` never populates it. Reviewers (`advisoryReviewRequest`, `effortReviewRequest`, `triageRequest`) have no deviation pointer; only the reconciler and coherence read deviation reports.
- The journal allows only `dispatch`, `rung`, and `note` rows (`journal.ts:37-40,401-431`). `.work/journal.jsonl` is local and gitignored (`.gitignore:4`, `docs/repo-gating.md:118-127`). The global out-of-scope KB writer (`tw_record_out_of_scope`) is not an effort ledger.
- Nothing renders deviations at the end. `renderReport` only prints a scope-stop line; `handBackData`/`needsOperator` mentions only changesets, archive, and land; the finalize review has no deviation section.

Recommendation (medium confidence where a trade-off is listed):
- Keep the per-ticket deviation report as committed evidence and add a structured `deviation` journal row ledger in `.work/journal.jsonl`, appended by loop code after the deviation step. Suggested row fields: effort, ticket, level, rung, report path, category, divergences, out-of-scope/API flags, disposition (`recorded`, `sent-back`, `escalated`), optional decision/reason. Add a `deviationsOf(effort, root)` reader and extend `JOURNAL_KINDS`, the row union, and tests. Trade-off: the journal is local and gitignored, so the committed end-of-effort record must still be a tree artifact, not the journal alone.
- Propagate prior deviations to later tickets and the chain: `drive` reads the ledger and passes it through `extraContext` (existing seam, cheapest) or a dedicated `deviations` pointer allowlisted for tdd and verify, then to the reconciler, effort reviewer, and triage. Keep one line per deviation plus report paths.
- Replace the hard scope stop with record-and-continue. Extend the deviation envelope with a fundamental judgment and remedy field (for example `fundamental` and `remedy`/`send_back`), or add a classifier step. Chain code enforces: tolerable deviation records and lands; fundamental with a certain in-scope fix records and sends the work back to tdd once or boundedly (sharing the repair-flow retry seam); fundamental with no certain in-scope remedy escalates and records. Code owns the branch so the policy is testable.
- Per-ticket architecture updates without worker ownership: keep the level-close reconciler as the automatic writer, gated to run when the level has a deviation, seeded by the ledger. Optionally extend its schema with spec sections written through `tw_write_spec`. A per-ticket reconcile before land is possible but costs one dispatch per deviating ticket and races the land step; not recommended as the first choice.
- End-of-effort view: one deviations section rendered from the ledger in `renderReport`, the hand-back text/timeline/`needsOperator`, and the finalize review body (or a validated review field). The operator's reconciliation decision joins the final yes beside changesets, archive, and landing.

Open questions for `autonomy-decisions`: journal vs committed ledger as primary; send-back cap and budget share; whether bug tickets get the deviation step; reconciler extension for spec vs a separate spec reconciler; whether the report stays agent-written or becomes code-owned; where the operator's reconciliation decision is recorded.

Confidence: high on facts cited directly; medium on design recommendations.
