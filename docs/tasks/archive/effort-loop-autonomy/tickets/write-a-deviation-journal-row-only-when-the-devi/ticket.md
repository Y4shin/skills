---
type: ticket
subtype: bug
title: Write a deviation journal row only when the deviation judgment names a divergence
status: deprecated
workflow_state: done
blocked_by: []
size: m
review_created: true
---

A clean deviation report currently lands in the ledger as a `recorded` row, so every ticket the loop lands shows up as a deviation.

What to build:

- In `src/loop/chain.ts`, `applyDeviationPolicy`'s `continue` branch must not append a `deviation` journal row when the judgment names no divergence (no spirit divergence, no named divergences, no out-of-scope or API-surface flag). Keep the per-ticket deviation report and the `chain.deviation` field exactly as they are; only the ledger row is conditional.
- Alternatively or in addition, filter empty rows in the consumers so a legacy empty row cannot poison a drive: `deviationBrief` and `deviationSummaryLines` in `src/loop/deviations.ts` (the `no divergence named` rendering), and the `reconcileLevel` gate in `src/loop/closeout.ts` (the `recordedDeviation` check that decides the documented `skipped` path). Prefer the writer fix with the consumer filtering for the gate, so existing journals stay readable.
- After the fix, a drive with no real divergence reaches `deviations: none` in the hand-back text (`src/loop/handback.ts`) and renders no deviations section in the report (`src/loop/report.ts`), the `deviations` pointer carries no line for clean tickets into later tdd, verification, reconcile, review, and triage steps, and the level-close reconcile can actually skip.

Tests:

- Flip the clean-report assertion at `tests/loop-chain.test.ts:2167`, which currently pins the empty row, to assert no deviation row is written for a clean report while the report path is still recorded in the chain result.
- Add coverage that the level-close reconcile reports `skipped` for a level whose tickets all reported clean deviations, and that a level with one real divergence still reconciles.
- Cover the summary readers: a ledger with only a real row renders one line; a seeded empty row renders no `no divergence named` line and does not open the reconcile gate.

No em-dashes in prose.

## Implementation notes

A clean deviation judgment now writes no ledger row: `applyDeviationPolicy`'s continue branch checks `cleanDeviationJudgment` (no spirit divergence, no named divergence, both boundary flags false) and skips `appendDeviationRow`, while the per-ticket report and `ChainResult.deviation` keep the full judgment with `disposition: "recorded"`. `isEmptyDeviationRow` marks the legacy empty `recorded` shape, and the readers filter it: `deviationBrief` and `deviationSummaryLines` drop empty rows, and `reconcileLevel`'s `recordedDeviation` gate ignores them, so a level whose tickets all reported clean renders `deviations: none`, carries no `deviations` pointer line, and reaches `skipped`. Later tickets should know that fixtures needing an open reconcile gate, or a ledger row, must have the deviation reporter answer a named divergence, not the clean judgment.
