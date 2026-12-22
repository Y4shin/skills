---
type: task
subtype: research
title: How sub-agent prompts are assembled today, and what a stable prefix buys
status: deprecated
workflow_state: done
blocked_by: []
---

## The question

How are the prompts the loop sends to a sub-agent assembled today, in what
order, and which providers actually reuse a cached prefix long enough for the
order to matter?

## What it unblocks

`prompt-layout`, the grilling that decides the prefix layout and where assembly
lives.

## Trusted sources

The repository: `src/loop/delegation.ts` (the request and response events),
`src/subagent-client.ts`, `src/agents/loop-agent-sources.ts` and the procedure
files under `src/agents/procedures/`, the `pi-subagents` package under
`~/.pi/agent/npm/node_modules/pi-subagents` (how a child prompt is composed: the
agent preset, the task text, any appended context), and the provider
documentation for prefix caching among the models this operator uses
(`~/.pi/agent/settings.json`'s `subagents.agentOverrides`).

## Evidence required

- The exact composition order today for one dispatch: what comes from the agent
  preset, what from the task, what from the loop, and what varies per run
  (timestamps, run ids, step keys, file paths).
- Which fields vary per dispatch inside the part that would otherwise be the
  stable prefix, since any of them kills the cache.
- Which providers and models among the operator's set cache a prefix and what
  the minimum prefix size is, with a source for each claim.
- A recommendation with confidence for the layout order and where the assembly
  should live.

## Likely dependent tasks

`prompt-layout`.

## Notes

## Findings (repository half)

Sources: `src/loop/steps.ts` (`composeTask`), `src/loop/delegation.ts`,
`src/agents/loop-agent-sources.ts`, `src/agents/procedures/*.md`, the loop
agent presets under `agents/loop-*.md`, the installed pi-subagents source
(`child-launch`, `effective-system-prompt`, `subagent-prompt-runtime`,
`foreground/execution`), Pi's `system-prompt.js`, `~/.pi/agent/settings.json`.

**Composition order today (high).** On the wire: tool declarations first (the
role allowlist plus a role-specific `structured_output` tool whose schema comes
from the agent's `outputSchema`), then the system prompt: `<active_agent
name="loop-<role>"/>`, the agent body with the rendered shared procedure,
a project-local refinement overlay if one exists, `<project_context>` with
AGENTS.md, then `Current date: YYYY-MM-DD` and `Current working directory`,
then the child boundary and structured-output instructions. Then the single
user message, exactly `Task: ` plus the `key: value` lines the loop composes:
`effort:`, then `ticket:` when ticket-scoped, then the step's allowlisted
pointers sorted alphabetically.

**What varies per dispatch (high).** In the system prompt: the date line at
midnight, the absolute cwd in `Current working directory` and the
`<project_instructions path=...>`, a refinement file's content, and the repo
revision of the agent body. In the task text: `ticket:` is the second line, so
two tickets diverge at line 2; the pointer set varies by step; `budget`,
`context`, `failing_tests`, `review`, `deviation_reports` and the artifact
paths vary per ticket and per retry. `requestId`, `ownerRunId`, `nodeId` and
`timeoutMs` never appear in the prompt today. The cacheable unit is per role,
because the `structured_output` schema differs per role.

## Findings (provider half)

Sources: provider documentation fetched and read directly, with a URL per
claim: DeepSeek Context Caching and Models and Pricing, Anthropic Prompt
caching, OpenAI Prompt caching, Z.AI Context Caching and FAQ, Kimi context
caching and API docs, MiniMax Prompt Caching, Requesty Auto Caching.

**DeepSeek, the active sub-agent model (high).** `deepseek/deepseek-flash`
against DeepSeek's own API caches automatically, on by default, with no write
charge and cache hits at about 2 percent of the miss price. The cache matches
whole persisted prefix units, so the first one or two dispatches with a new
shared prefix may not hit before the common prefix is persisted. Lifetime is
hours to days. No minimum prefix size is published.

**The other families (high on the docs, medium on fit).** Anthropic is opt-in
with `cache_control` and min 512 or 1,024 tokens depending on model; a
breakpoint placed on a varying block produces writes and no reads. OpenAI is on
by default, 1,024-token minimum for GPT-5.6 and later, 30-minute default
lifetime. Kimi and GLM and MiniMax are automatic; Kimi's docs recommend exactly
the stable-front, volatile-last layout and warn against timestamps and random
ids in the prefix. Requesty defaults to caching for Pi clients. A Requesty
documented Anthropic minimum of 1,024 tokens conflicts with Anthropic's own
table; the provider table wins.

## Recommendation

Stable prefix first, volatile last, assembled at the loop's dispatch seam
(`src/loop/steps.ts` and `src/loop/delegation.ts`); the agent presets own the
static role block, and pi-subagents owns the system prompt tail. Put the
effort-stable header before `ticket:` so repeated same-role dispatches in one
effort share a prefix, and push paths, budget numbers, failing output and retry
context last (medium confidence on the layout, high on the provider facts).
Worth doing for the sub-agent path with no downside, since DeepSeek charges no
write premium.

## Unresolved

DeepSeek's unpublished minimum and warm-up behaviour on this dispatch pattern;
GLM, MiniMax and Kimi block sizes and retention; whether Pi sends `cache_control`
for Anthropic; whether main-thread prompts share the layout; and whether the
role-specific `structured_output` schema limits sharing to same-role dispatches.
