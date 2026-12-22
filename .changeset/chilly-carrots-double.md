---
"@y4shin/pi-task-workflow": minor
---

New `/wayfinder <effort> [argument]` command drives the wayfinder loop: it runs ready research and prototype tasks as parallel background children with atomic map write-back, runs at most one human-facing grilling or manual task per invocation on the main thread, and reconciles the map.
