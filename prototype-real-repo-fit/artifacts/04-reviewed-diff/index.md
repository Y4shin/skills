---
type: "architecture"
version: 1
described_commit: "3916fcf174b0fe9342b2fa9cbc1b2fc43f892971"
base_commit: "b0f18df16e31983f483e0734fcb278d4b7efc56e"
providers: [{"language":"typescript","provider":"native-ts","tier":"native-semantic","provider_version":"5.9.2","grammar_version":null,"inventory":{"in_scope":63,"owned":61,"unowned":2},"dependencies":{"internal_imports":297,"cross_unit_edges":22,"unresolved_imports":0}}]
replacement_history: []
proposals: [{"id":"promote-loop","unit":"","note":"new unit loop covering src/loop (23 files)","status":"accepted"},{"id":"promote-tools","unit":"","note":"new unit tools covering src/tools (10 files)","status":"accepted"},{"id":"promote-surface","unit":"","note":"new unit surface covering src/live-line.ts, src/status-note.ts, src/status.ts, src/subagent-client.ts, src/warning.ts (5 files)","status":"accepted"},{"id":"promote-agents","unit":"","note":"new unit agents covering src/agents (7 files)","status":"accepted"},{"id":"own-unowned","unit":"","note":"no unit owns src/profiles/default.json, src/profiles/flat.json; review assigned src/profiles to core by selector","status":"accepted"}]
---
# Architecture

## Overview

The plugin is still the single extension entry. Since the fit commit the loop, the tools and the operator surface became units of their own, core grew ten modules, and the plugin now reads through all of them.

## Diagram

```mermaid
%%{init: {"flowchart": {"nodeSpacing": 70, "rankSpacing": 110}}}%%
graph TD
  core["core<br/>structural"]
  class core tier-structural
  disclosure["disclosure<br/>structural"]
  class disclosure tier-structural
  migration-report["migration-report<br/>fix or optimization"]
  class migration-report tier-fix-or-optimization
  plugin["plugin<br/>structural-import"]
  class plugin tier-structural-import
  loop["loop<br/>new"]
  class loop tier-new
  tools["tools<br/>new"]
  class tools tier-new
  surface["surface<br/>new"]
  class surface tier-new
  agents["agents<br/>new"]
  class agents tier-new
  loop -.->|"[ND] imports ../core/shape.js"| core
  linkStyle 0 stroke:#c0392b
  surface -.->|"[ND] imports ./core/shape.js"| core
  linkStyle 1 stroke:#c0392b
  tools -.->|"[ND] imports ../core/frontmatter.js"| core
  linkStyle 2 stroke:#c0392b
  tools -.->|"[ND] imports ../warning.js"| surface
  linkStyle 3 stroke:#c0392b
  surface -.->|"[ND] imports ./disclosure.js"| disclosure
  linkStyle 4 stroke:#c0392b
  surface -.->|"[ND] imports ./loop/journal.js"| loop
  linkStyle 5 stroke:#c0392b
  surface -.->|"[ND] imports ./tools/support.js"| tools
  linkStyle 6 stroke:#c0392b
  migration-report -->|"declared"| core
  loop -.->|"[ND] imports ../tools/support.js"| tools
  linkStyle 8 stroke:#c0392b
  tools -.->|"[ND] imports ../loop/provider.js"| loop
  linkStyle 9 stroke:#c0392b
  tools -.->|"[ND] imports ../disclosure.js"| disclosure
  linkStyle 10 stroke:#c0392b
  tools -.->|"[ND] imports ../migrate-report.js"| migration-report
  linkStyle 11 stroke:#c0392b
  tools -.->|"[ND] imports ../pi.js"| plugin
  linkStyle 12 stroke:#c0392b
  loop -.->|"[ND] imports ../disclosure.js"| disclosure
  linkStyle 13 stroke:#c0392b
  loop -.->|"[ND] imports ../warning.js"| surface
  linkStyle 14 stroke:#c0392b
  plugin -->|"declared"| disclosure
  plugin -->|"declared"| core
  plugin -.->|"[ND] imports ./tools/artifacts.js"| tools
  linkStyle 17 stroke:#c0392b
  plugin -.->|"[ND] imports ./status.js"| surface
  linkStyle 18 stroke:#c0392b
  plugin -.->|"[ND] imports ./loop/command.js"| loop
  linkStyle 19 stroke:#c0392b
  agents -.->|"[ND] imports ../core/deviation-report.js"| core
  linkStyle 20 stroke:#c0392b
  agents -.->|"[ND] imports ../loop/delegation.js"| loop
  linkStyle 21 stroke:#c0392b
  classDef tier-structural fill:#f8d7da
  classDef tier-fix-or-optimization fill:#e2e3e5
  classDef tier-structural-import fill:#ffe5b4
  classDef tier-new fill:#d1e7dd
```

## Units

- core [structural]
- disclosure [structural]
- migration-report [fix or optimization]
- plugin [structural-import]
- loop [new]
- tools [new]
- surface [new]
- agents [new]

## Diff summary

- base commit: b0f18df16e31983f483e0734fcb278d4b7efc56e
- head commit: 3916fcf174b0fe9342b2fa9cbc1b2fc43f892971
- tiers: core=structural, disclosure=structural, migration-report=fix or optimization, plugin=structural-import, loop=new, tools=new, surface=new, agents=new
- open undeclared edges: plugin->loop, plugin->surface, plugin->tools
- prose recheck flags: core, disclosure, migration-report, plugin
