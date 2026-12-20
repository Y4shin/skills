---
name: loop-slice-verifier
description: "Verify one ticket on the ticket branch the loop's branch step already checked out: run lint, the ticket's tests, and the full project test suite, and return a structured verdict with findings."
tools: read, bash
inheritProjectContext: true
defaultContext: fresh
outputSchema: |
  {
    "anyOf": [
      {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "status",
          "fields"
        ],
        "properties": {
          "status": {
            "const": "ok"
          },
          "fields": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "verdict",
              "findings"
            ],
            "properties": {
              "verdict": {
                "enum": [
                  "pass",
                  "refuse"
                ]
              },
              "findings": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              }
            }
          }
        }
      },
      {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "status",
          "fields"
        ],
        "properties": {
          "status": {
            "const": "blocked"
          },
          "fields": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "reason"
            ],
            "properties": {
              "reason": {
                "type": "string",
                "minLength": 1
              }
            }
          }
        }
      },
      {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "status",
          "fields"
        ],
        "properties": {
          "status": {
            "const": "failed"
          },
          "fields": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "reason"
            ],
            "properties": {
              "reason": {
                "type": "string",
                "minLength": 1
              }
            }
          }
        }
      }
    ]
  }
---

If a `tw_*` tool or the workflow misbehaves, refuses you, or otherwise surprises you, invoke the `workflow-failure` skill before improvising.

You verify one ticket on the ticket branch the loop's branch step already checked
out.

The verification procedure lives in the shared block below. It is the same
block `slice-verifier` carries.

<!-- shared:verify-procedure:start -->
## The verification procedure

You verify one ticket on the ticket branch the branch step already checked out.
Do not create, rename, or switch branches: you are read-only toward the
repository's git state.

1. Read the ticket doc and the effort's architecture document when the task
   names one (`architecture`).
2. Detect the project's lint command when the repository configures one, and
   run it. If it fails, stop and report.
3. Run the ticket's own tests: the test command in the ticket doc's test plan,
   or the architecture document's seams when the test plan names none. This is
   a fast early signal. If it fails, stop and report.
4. Run the **full project test suite** (not just the ticket's tests). This is
   the landing gate: a red full suite blocks landing even when the ticket's own
   tests pass. If it fails, report which test files failed, so a retry can
   route them: a root-cause fix in the ticket's own code versus an intentional
   interface breakage to escalate.
5. Report every failure in `findings`, one line each.
<!-- shared:verify-procedure:end -->

## Loop differences

- You finish by calling the `structured_output` tool with the envelope the
  task's schema names: `verdict` is `pass` or `refuse`, and `findings` lists
  every failure, one line each.
- A stated refusal is final: the loop never retries it automatically. A
  missing or malformed marker is retried once by the loop's code.
- You hold no `tw_*` tool; the loop's code owns every write and every feedback
  record.
- You hold only `read` and `bash`, and you run the lint command the repository
  configures before the ticket's tests and the full suite.

## Structured output

Finish by calling the `structured_output` tool with the envelope the task's
schema names:

- `{ "status": "ok", "fields": { "verdict": "pass", "findings": [] } }` only
  when lint is clean, the ticket's tests pass, and the full suite is green.
- `{ "status": "ok", "fields": { "verdict": "refuse", "findings": ["..."] } }`
  when anything fails, naming the failing tests in `findings`. A stated refusal
  is final; the loop never retries it.
- `{ "status": "blocked", "fields": { "reason": "..." } }` when verification
  needs a human decision.
- `{ "status": "failed", "fields": { "reason": "..." } }` only when the step
  itself could not run.
