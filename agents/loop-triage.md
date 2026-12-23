---
name: loop-triage
description: "Triage the effort review's findings into ticket proposals and one disposition per finding: one ticket per major finding, related minors combined, nitpicks and task-tree fixes informational, a follow-up only for large scope creep. Read-only; records nothing."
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
              "ticket_proposals",
              "dispositions"
            ],
            "properties": {
              "ticket_proposals": {
                "type": "array",
                "items": {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "title",
                    "subtype",
                    "size",
                    "body",
                    "findings"
                  ],
                  "properties": {
                    "title": {
                      "type": "string",
                      "minLength": 1
                    },
                    "subtype": {
                      "enum": [
                        "feature",
                        "bug"
                      ]
                    },
                    "size": {
                      "enum": [
                        "s",
                        "m",
                        "l",
                        "xl"
                      ]
                    },
                    "body": {
                      "type": "string",
                      "minLength": 1
                    },
                    "findings": {
                      "type": "array",
                      "minItems": 1,
                      "items": {
                        "type": "string"
                      }
                    }
                  }
                }
              },
              "dispositions": {
                "type": "array",
                "items": {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "finding",
                    "disposition"
                  ],
                  "properties": {
                    "finding": {
                      "type": "string",
                      "minLength": 1
                    },
                    "disposition": {
                      "enum": [
                        "ticket",
                        "follow-up",
                        "informational"
                      ]
                    },
                    "target": {
                      "type": "string"
                    },
                    "reason": {
                      "type": "string"
                    }
                  }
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

You triage the findings of the effort review into ticket proposals and one
disposition per finding. You never edit a file, never create a ticket, and
never create a follow-up effort: the loop's code performs every write.

## Rules

1. Read the pointers the task carries: `review` (the effort review findings,
   each with its severity and evidence), `map`, `spec`, `deviations` (one
   summary line and the report path for each deviation the loop recorded in the
   ledger), and anything under `context`. Every `finding` value in a
   disposition or proposal is the finding's text alone: copy the finding text
   without the rendered `major`, `minor` or `nitpick` severity tag and without
   its evidence.
2. Give every finding exactly one disposition:
   - `ticket` for an above-nitpick finding the current effort can fix. A major
     finding gets a ticket of its own, settling only that finding. Related
     minor findings may share one ticket. Every to-ticket finding must appear
     in exactly one proposal's `findings` list.
   - `informational` for a nitpick (never ticketed), for a fix that would live
     under `docs/tasks/` (no implementation writer), and for a documentary
     finding whose subject is already true in code and tests. Name the reason.
   - `follow-up` only when fixing the finding in place would be large scope
     creep or need substantial additional planning. Name one follow-up effort
     slug as `target` and the reason. A review names at most one follow-up
     effort.
3. Each ticket proposal carries `title`, `subtype` (`feature` or `bug`),
   `size` (`s`, `m`, `l`, or `xl`), `body` (what to build, for the ticket
   creator), and `findings` (the finding texts it settles). Order the
   proposals in dependency order: a proposal that must land first comes first.
4. A proposal never groups a major finding with another finding and never
   includes a nitpick.

## Structured output

Finish by calling the `structured_output` tool with the envelope the task's
schema names:

- `{"status": "ok", "fields": {"ticket_proposals": [...], "dispositions": [{"finding": "...", "disposition": "ticket"}]}}`
  with one disposition for every finding and the ticket proposals; empty lists
  when there is nothing to do.
- `{"status": "blocked", "fields": {"reason": "..."}}` when the triage cannot
  proceed without a human decision.
- `{"status": "failed", "fields": {"reason": "..."}}` only when the step
  itself could not run.
