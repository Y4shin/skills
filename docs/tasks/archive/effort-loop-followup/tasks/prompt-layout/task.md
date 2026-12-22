---
type: task
subtype: grilling
title: Settle the stable prefix layout for sub-agent prompts and where assembly lives
status: deprecated
workflow_state: done
blocked_by:
- prompt-assembly-research
---

## The decision to settle

The order the parts of a sub-agent prompt are assembled in so the provider's
cache stays warm, which prompts share the layout, and how the gain is measured.

## Parent decisions

Settled by `non-negotiables`: every piece is opt-in and nothing here may break
a repository that configures nothing.

## What the answer rests on

`prompt-assembly-research` reports the composition order today, which parts vary
per dispatch, and which of the operator's providers cache a prefix.

## Choices to put to the operator

- The fixed order: role preset, effort text, a short transition line, the task
  text, the concrete instructions last.
- What is allowed inside the stable part and what must be pushed past it: run
  ids, timestamps, step keys, file paths, budget numbers.
- Which prompts share the layout: only the loop's sub-agent dispatches, or also
  the main-thread prompts (grilling, ticket close-out).
- Where the assembly lives: the workflow's dispatch seam, the agent presets, or
  the subagent client.
- How the gain is measured, and whether it is measured at all before shipping.

## Recommended starting answer

The order above, assembled at the workflow's dispatch seam (`src/loop/delegation.ts`
and the agent presets), with everything run-specific pushed into the last part.
Only the loop's sub-agent dispatches share it first. Measure by comparing the
provider's reported cached tokens on repeated dispatches of the same role in the
same effort.

## What the answer may create

The fog line about whether the main-thread prompts share the layout, and a
tie-in with the model config seam if both live at the dispatch point.

## Notes

## Round 1, the answers in the operator's terms

**The order inside the task text (Q1).** `effort:` first, then the pointers that
are stable across the effort for that step, then `ticket:`, then everything
volatile (budget, branch, base, ticket doc, failing tests, retry context) last.
Today `ticket:` sits at line two, so two tickets of one effort diverge
immediately and the effort-stable part is never shared.

**Where the layout lives (Q4).** The workflow's dispatch seam (`composeTask` in
`src/loop/steps.ts`) owns the task text order; the agent presets keep owning the
static role block; nothing in pi-subagents changes.

**Measuring (Q5).** Not important. Ship something that works; the spend record's
cache read and write columns are there if a look is wanted later. No gate.

## Round 2, the layering and the two prompt builders

**The layers (Q6).** Three layers named by what varies:

1. the effort layer: everything that relates to the effort and nothing about the
   phase (destination, constraints, map path, non-negotiables);
2. the phase-and-role layer: which phase, which role, and the instruction for
   that role's task type, including the state-specific instruction text (the
   reconcile instructions, or the grilling or manual instructions), so that text
   lives in the stable part rather than being appended per dispatch;
3. the task layer: the concrete task at hand and every per-ticket, per-retry and
   per-step value.

The same three-layer shape applies to the implementation chain's sub-agent
prompts, so the cache is preheated for the subsequent steps of the chain too. An
edit inside a layer only invalidates that layer and the ones after it.

**Preheating (a fact, Q6 follow-up).** Pi has no extension API to preheat one
prefix for a later, different request. Its cache warming (`cacheWarming`, default
`idle`, plus the `cache_warming_decision` hook) refreshes only the active
session's own prompt cache, and only for models that declare a `promptCache`
lifetime in the model registry; the DeepSeek model the roles use declares none.
So no explicit preheat: the layering's own first dispatch of a role warms the
prefix for that role's later dispatches.

**Two prompt builders, one block library (Q7).** The main-thread path gets its
own prompt builder, not the sub-agent one. Both builders compose from the same
layered block library (the same text for each layer block); the difference is
assembly. The sub-agent builder is stateless and always emits all three layers.
The main-thread builder is context aware: it tracks in memory for the session
which layer blocks it has already sent to the main thread (the effort layer, and
the phase-and-role layer for each phase), skips a block already sent in this
session, and in a fresh session sends everything. The task layer is always sent.
The main-thread builder also injects the concrete effort into the markdown
instruction files it loads (the grilling or reconcile resource), which today are
plain prose.

**Measuring (Q8).** No measurement gate; ship the layering on its own.

## The settled decision

- Three layers: effort-stable, phase-and-role-stable, task-at-hand. Volatile
  values last; nothing run-specific in the first two. Same shape for the loop's
  sub-agent dispatches and for the main-thread prompts.
- The sub-agent prompt builder (dispatch seam plus agent presets) is stateless
  and emits all three layers; the main-thread prompt builder is context aware
  and emits only the layer blocks not yet sent in the session.
- Both builders read one shared block library, and the main-thread builder
  injects the effort into the markdown instruction files it loads.
- Main-thread prompts share the layered layout through their own context-aware
  builder, not through the sub-agent builder's code path. That settles the fog
  line asking whether the main-thread prompts share the warm-cache layout.
- No preheat API exists; no measurement gate.

## Round 1, the answers in the operator's terms

**The order inside the task text (Q1).** `effort:` first, then the pointers that
are stable across the effort for that step, then `ticket:`, then everything
volatile (budget, branch, base, ticket doc, failing tests, retry context) last.
Today `ticket:` sits at line two, so two tickets of one effort diverge
immediately and the effort-stable part is never shared.

**Where the layout lives (Q4).** The workflow's dispatch seam (`composeTask` in
`src/loop/steps.ts`) owns the task text order; the agent presets keep owning the
static role block; nothing in pi-subagents changes.

**Measuring (Q5).** Not important. Ship something that works; the spend record's
cache read and write columns are there if a look is wanted later. No gate.

## Round 2, the layering and the two prompt builders

**The layers (Q6).** Three layers named by what varies:

1. the effort layer: everything that relates to the effort and nothing about the
   phase (destination, constraints, map path, non-negotiables);
2. the phase-and-role layer: which phase, which role, and the instruction for
   that role's task type, including the state-specific instruction text (the
   reconcile instructions, or the grilling or manual instructions), so that text
   lives in the stable part rather than being appended per dispatch;
3. the task layer: the concrete task at hand and every per-ticket, per-retry and
   per-step value.

The same three-layer shape applies to the implementation chain's sub-agent
prompts, so the cache is preheated for the subsequent steps of the chain too. An
edit inside a layer only invalidates that layer and the ones after it.

**Preheating (a fact, Q6 follow-up).** Pi has no extension API to preheat one
prefix for a later, different request. Its cache warming (`cacheWarming`, default
`idle`, plus the `cache_warming_decision` hook) refreshes only the active
session's own prompt cache, and only for models that declare a `promptCache`
lifetime in the model registry; the DeepSeek model the roles use declares none.
So no explicit preheat: the layering's own first dispatch of a role warms the
prefix for that role's later dispatches.

**Two prompt builders, one block library (Q7).** The main-thread path gets its
own prompt builder, not the sub-agent one. Both builders compose from the same
layered block library (the same text for each layer block); the difference is
assembly. The sub-agent builder is stateless and always emits all three layers.
The main-thread builder is context aware: it tracks in memory for the session
which layer blocks it has already sent to the main thread (the effort layer, and
the phase-and-role layer for each phase), skips a block already sent in this
session, and in a fresh session sends everything. The task layer is always sent.
The main-thread builder also injects the concrete effort into the markdown
instruction files it loads (the grilling or reconcile resource), which today are
plain prose.

**Measuring (Q8).** No measurement gate; ship the layering on its own.

## The settled decision

- Three layers: effort-stable, phase-and-role-stable, task-at-hand. Volatile
  values last; nothing run-specific in the first two. Same shape for the loop's
  sub-agent dispatches and the main-thread prompts.
- The sub-agent prompt builder (dispatch seam plus agent presets) is stateless
  and emits all three layers; the main-thread prompt builder is context aware
  and emits only the layer blocks not yet sent in the session.
- Both builders read one shared block library, and the main-thread builder
  injects the effort into the markdown instruction files it loads.
- Only the loop's sub-agent dispatches and the main-thread command prompts are
  in scope; the skill-path main-thread prompts (grilling by the model, the
  ticket close-out the model runs) are model-composed prose and out of reach,
  which settles the fog line asking whether main-thread prompts share the
  layout.
- No preheat API exists; no measurement gate.
