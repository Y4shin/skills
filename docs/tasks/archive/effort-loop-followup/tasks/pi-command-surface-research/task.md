---
type: task
subtype: research
title: What Pi offers for a command that injects file contents and for a yes/no prompt inside a tool
status: deprecated
workflow_state: done
blocked_by: []
---

## The question

What does the Pi extension API offer for (a) registering a slash command that
injects file contents into the model's context itself, and (b) asking the
operator a yes/no question from inside a tool call?

## What it unblocks

`wayfinder-command` and `deprecation-ack`.

## Trusted sources

The Pi documentation shipped with the harness: the extensions guide, the TUI
guide, the keybindings and prompt-template guides under the pi-monorepo
documentation tree (`/nix/store/wzmf1wxknnjdpcdfrhj7xa2syg7iirr5-pi-coding-agent-1.8.0/lib/node_modules/pi-monorepo/docs`),
and its examples. The repository: `src/pi.ts` and `src/loop/command.ts` (how
the `/effort-loop` command is registered and driven today), `src/tools/gates.ts`
(how `tw_open` currently chooses what to disclose), and the `pi-subagents`
package if a workflow or scripted dispatch is involved.

## Evidence required

- How a command is registered so it is a sibling of `/effort-loop`, what it
  receives, and whether it can read a file and place its contents in the
  context itself (cite the doc section).
- Whether the same command mechanism can hand work to the workflow's own state
  machine while the session stays live.
- Whether a tool can pose an interactive confirm to the operator (a tool for
  asking a question, or a UI confirm on the extension context), what it returns,
  and what happens in print or non-interactive mode.
- A recommendation with confidence for both the command shape and the yes/no
  prompt.

## Likely dependent tasks

`wayfinder-command` and `deprecation-ack`.

## Notes

## Findings

Sources: Pi 1.8.0 docs under the pi-monorepo documentation tree
(`docs/extensions.md`, `docs/rpc-commands.md`, `docs/rpc-extension-ui.md`,
`docs/prompt-templates.md`, `docs/how-pi-works.md`), the runner source
(`dist/core/extensions/runner.js`, `dist/core/agent-session.js`), examples
(`file-trigger.ts`, `question.ts`, `timed-confirm.ts`), and the repository:
`src/pi.ts`, `src/loop/command.ts`, `src/loop/drive.ts`,
`src/loop/handback.ts`, `src/tools/gates.ts`, `src/tools/support.ts`.

**A sibling command (high).** `pi.registerCommand(name, { description,
getArgumentCompletions?, handler })` registers a bare name beside
`/effort-loop` (registered from `src/loop/command.ts` and called in
`src/pi.ts`). The handler receives `(args, ctx)` with `ExtensionCommandContext`,
which adds `waitForIdle()`, session replacement methods, and `ctx.hasUI` and
`ctx.mode`. The handler's return value is unused; the handler drives the
session.

**Injecting file contents (high).** The handler runs inside the Pi process with
Node built-ins, so it reads a file and calls `pi.sendMessage({ customType,
content, display: true }, { triggerTurn: true })` to put the text in LLM
context, citing `docs/extensions.md` and the `file-trigger` example. A prompt
template cannot read files, so the command must be an extension command.
`pi.appendEntry` records data that does not enter context.

**Yes/no from a tool (high).** A tool's `execute` receives `ctx.ui` and
`ctx.hasUI`; `await ctx.ui.confirm(title, message)` returns `Promise<boolean>`,
false on deny, cancel or timeout. In print and JSON modes the runner installs a
no-op UI whose `confirm` resolves false, so the tool must check `ctx.hasUI`
first, exactly as `tw_request_tool` already does in `src/tools/gates.ts`.
`tw_request_tool`'s shape is the working precedent.

**Driving a state machine live (high).** `/effort-loop` is the proof: the
handler runs `driveEffort` in a loop over fresh tree scans and then `handBack`
activates tools, appends a timeline entry, and sends a message with
`triggerTurn`. `ctx.signal` is usually undefined while the session is idle, so
a stop path must be explicit. After session replacement the captured `pi` and
`ctx` are stale. In print mode there is no live UI and the process exits when
prompts finish.

## Recommendation

Register the new command beside `registerLoopCommand` in `src/pi.ts`, derive
state from the tree each invocation, inject the skill text and frontier with
`pi.sendMessage(..., { triggerTurn: true })`, branch on `ctx.hasUI`, and keep
non-LLM records in `appendEntry` (high confidence on the shape, medium on
whether the command drives all its states in one handler or returns to the
main thread between steps). For the yes/no prompt use `ctx.ui.confirm` behind a
`hasUI` check, following `tw_request_tool`.

## Unresolved

What print mode does with a command's `sendMessage(..., triggerTurn)`; whether
`/wayfinder` drives its whole state machine in one handler or returns to the
main thread between steps (a design choice for `wayfinder-command`); whether an
RPC confirm needs a timeout; and whether any host expects explicit
`ui_prompt_start`/`ui_prompt_end` around the confirm.
