---
type: ticket
subtype: bug
title: Guard the command gate's long-output file write so runCommandGate never throws
status: deprecated
workflow_state: done
blocked_by: []
size: s
review_created: true
---

runCommandGate's doc comment promises "Never throws" (src/loop/command-gate.ts), but shapeOutput writes long command output with an unguarded `mkdirSync(dirname(path), { recursive: true })` and `writeFileSync(path, output, "utf-8")`. A tempdir that cannot be created or written therefore throws out of the gate, out of src/loop/chain.ts's await (which has no try/catch, and neither do src/loop/command.ts nor src/loop/drive.ts), and out of the whole effort-loop run, leaving the journal's rung start row unterminated and no report written.

Make the long-output write failure-safe inside the gate. On a write failure, keep the shaped record intact: the command's name, exit status and the head lines of its output stay in the GateCommandRecord, and the missing outputFile is simply omitted (or replaced by a short note on the record) so the gate's caller still receives a GateRunResult and the rung still ends with its row. Do not let the write error propagate; the gate's contract stays "Never throws".

Cover it in tests/command-gate.test.ts: a command that produces long output while the write target cannot be created (for example a path under a read-only or non-directory parent) must leave runCommandGate resolving with `ok` reflecting the command's exit status, the head lines present in the record, and no rejection.

## Implementation notes

Landed the long-output write guard in src/loop/command-gate.ts: shapeOutput writes the temp file inside a try/catch, so a mkdir/write failure returns the head lines with no outputFile instead of throwing. The decision that mattered: the record keeps its name, exit status and head, so gateDetailLines renders `output: <head>` and runCommandGate keeps its "Never throws" contract; nothing between the gate and the run (chain.ts, command.ts, drive.ts) has a try/catch, so any new file write the gate adds needs the same guard. tests/command-gate.test.ts pins both a failing and a passing command through blockGateTempDir, which makes the write fail by pointing the temp env var at a scratch dir holding a regular file named task-workflow-gate. A later ticket should note blockGateTempDir sets only TMPDIR: os.tmpdir() reads TEMP then TMP on Windows, so those two tests are POSIX-only and need all three variables (or a platform gate) to pass on the Windows CI job. Harvested the failure fallback into docs/workflow-settings.md and the tempdir-blocking test pattern into docs/testing.md.
