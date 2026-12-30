---
type: "architecture"
version: 1
described_commit: "b0f18df16e31983f483e0734fcb278d4b7efc56e"
providers: [{"language":"typescript","provider":"native-ts","tier":"native-semantic","provider_version":"5.9.2","grammar_version":null,"inventory":{"in_scope":14,"owned":14,"unowned":0},"dependencies":{"internal_imports":24,"cross_unit_edges":4,"unresolved_imports":0}}]
replacement_history: []
---
# Architecture

## Overview

Three root units and one report unit. The plugin is the single extension entry and owns every tool registration, hook and file write; it reads through disclosure for the open and close rules, through migration-report for the frozen report text, and through core for every workflow algorithm. Core holds the shared workflow domain: artifacts, workflow state, the dependency graph, the migration engine, the repository gate and the file-system port.

## Diagram

```mermaid
%%{init: {"flowchart": {"nodeSpacing": 70, "rankSpacing": 110}}}%%
graph TD
  core["core"]
  disclosure["disclosure"]
  migration-report["migration-report"]
  plugin["plugin"]
  migration-report -->|"renders the migration report"| core
  plugin -->|"runs the workflow algorithms"| core
  plugin -->|"derives the declared tool set"| disclosure
  plugin -->|"renders the migration report"| migration-report
```

## Units

- core
- disclosure
- migration-report
- plugin
