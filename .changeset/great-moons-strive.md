---
"@y4shin/pi-task-workflow": minor
---

Workflow prompts are assembled in three stable layers (phase and role, effort-stable pointers, then volatile task pointers); the main-thread prompt builder skips layers a session already received, and wayfinder children use the same ordered task pointers, so provider caches stay warm.
