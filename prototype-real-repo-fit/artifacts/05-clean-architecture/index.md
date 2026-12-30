---
type: "architecture"
version: 1
described_commit: "3916fcf174b0fe9342b2fa9cbc1b2fc43f892971"
providers: [{"language":"typescript","provider":"native-ts","tier":"native-semantic","provider_version":"5.9.2","grammar_version":null,"inventory":{"in_scope":63,"owned":61,"unowned":2},"dependencies":{"internal_imports":297,"cross_unit_edges":22,"unresolved_imports":0}}]
replacement_history: [{"from_commit":"b0f18df16e31983f483e0734fcb278d4b7efc56e","to_commit":"3916fcf174b0fe9342b2fa9cbc1b2fc43f892971","at":"2026-12-30T00:00:00.000Z"}]
---
# Architecture

## Overview

The plugin is still the single extension entry. Since the fit commit the loop, the tools and the operator surface became units of their own, core grew ten modules, and the plugin now reads through all of them.

## Diagram

```mermaid
%%{init: {"flowchart": {"nodeSpacing": 70, "rankSpacing": 110}}}%%
graph TD
  core["core"]
  disclosure["disclosure"]
  migration-report["migration-report"]
  plugin["plugin"]
  loop["loop"]
  tools["tools"]
  surface["surface"]
  agents["agents"]
  loop -.->|"[ND]"| core
  linkStyle 0 stroke:#c0392b
  surface -.->|"[ND]"| core
  linkStyle 1 stroke:#c0392b
  tools -.->|"[ND]"| core
  linkStyle 2 stroke:#c0392b
  tools -.->|"[ND]"| surface
  linkStyle 3 stroke:#c0392b
  surface -.->|"[ND]"| disclosure
  linkStyle 4 stroke:#c0392b
  surface -.->|"[ND]"| loop
  linkStyle 5 stroke:#c0392b
  surface -.->|"[ND]"| tools
  linkStyle 6 stroke:#c0392b
  migration-report -->|"migration-report"| core
  loop -.->|"[ND]"| tools
  linkStyle 8 stroke:#c0392b
  tools -.->|"[ND]"| loop
  linkStyle 9 stroke:#c0392b
  tools -.->|"[ND]"| disclosure
  linkStyle 10 stroke:#c0392b
  tools -.->|"[ND]"| migration-report
  linkStyle 11 stroke:#c0392b
  tools -.->|"[ND]"| plugin
  linkStyle 12 stroke:#c0392b
  loop -.->|"[ND]"| disclosure
  linkStyle 13 stroke:#c0392b
  loop -.->|"[ND]"| surface
  linkStyle 14 stroke:#c0392b
  plugin -->|"plugin"| disclosure
  plugin -->|"plugin"| core
  plugin -.->|"[ND]"| tools
  linkStyle 17 stroke:#c0392b
  plugin -.->|"[ND]"| surface
  linkStyle 18 stroke:#c0392b
  plugin -.->|"[ND]"| loop
  linkStyle 19 stroke:#c0392b
  agents -.->|"[ND]"| core
  linkStyle 20 stroke:#c0392b
  agents -.->|"[ND]"| loop
  linkStyle 21 stroke:#c0392b
```

## Units

- core
- disclosure
- migration-report
- plugin
- loop
- tools
- surface
- agents

## Diff summary

- base commit: b0f18df16e31983f483e0734fcb278d4b7efc56e
- head commit: 3916fcf174b0fe9342b2fa9cbc1b2fc43f892971
- tiers: core=structural, disclosure=structural, migration-report=fix or optimization, plugin=structural-import, loop=new, tools=new, surface=new, agents=new
- open undeclared edges: plugin->loop, plugin->surface, plugin->tools
- prose recheck flags: core, disclosure, migration-report, plugin
