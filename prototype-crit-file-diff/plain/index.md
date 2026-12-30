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

<!-- arch-diagram-legend:start -->

> **Diagram legend.** An arrow from A to B means A depends on B.
>
> - solid arrow with a label: a declared relationship, labelled with its intent.
> - dashed red arrow with a red <svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#c0392b"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">?</text></svg> badge: an observed dependency nobody declared (see the source unit's `undeclared_edges`).
> - dashed amber arrow with an amber <svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#b45309"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">∅</text></svg> badge: a declared relationship the code does not show.
> - grey-blue arrow with a <svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#475569"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">≠</text></svg> badge: a recorded exception, a permitted violation with its reason.
<!-- arch-diagram-legend:end -->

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
  migration-report -->|"renders the migration report"| core
  plugin -->|"runs the workflow algorithms"| core
  plugin -->|"derives the declared tool set"| disclosure
  plugin -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> loop"| loop
  linkStyle 3 stroke:#c0392b
  plugin -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> surface"| surface
  linkStyle 4 stroke:#c0392b
  plugin -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> tools"| tools
  linkStyle 5 stroke:#c0392b
  loop -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> core"| core
  linkStyle 6 stroke:#c0392b
  loop -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> tools"| tools
  linkStyle 7 stroke:#c0392b
  loop -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> disclosure"| disclosure
  linkStyle 8 stroke:#c0392b
  loop -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> surface"| surface
  linkStyle 9 stroke:#c0392b
  tools -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> core"| core
  linkStyle 10 stroke:#c0392b
  tools -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> surface"| surface
  linkStyle 11 stroke:#c0392b
  tools -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> loop"| loop
  linkStyle 12 stroke:#c0392b
  tools -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> disclosure"| disclosure
  linkStyle 13 stroke:#c0392b
  tools -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> migration-report"| migration-report
  linkStyle 14 stroke:#c0392b
  tools -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> plugin"| plugin
  linkStyle 15 stroke:#c0392b
  surface -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> core"| core
  linkStyle 16 stroke:#c0392b
  surface -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> disclosure"| disclosure
  linkStyle 17 stroke:#c0392b
  surface -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> loop"| loop
  linkStyle 18 stroke:#c0392b
  surface -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> tools"| tools
  linkStyle 19 stroke:#c0392b
  agents -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> core"| core
  linkStyle 20 stroke:#c0392b
  agents -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> loop"| loop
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
