---
type: "architecture"
version: 1
described_commit: "3916fcf174b0fe9342b2fa9cbc1b2fc43f892971"
providers: [{"language":"typescript","provider":"native-ts","tier":"native-semantic","provider_version":"5.9.2","grammar_version":null,"inventory":{"in_scope":63,"owned":61,"unowned":2},"dependencies":{"internal_imports":297,"cross_unit_edges":22,"unresolved_imports":0}}]
replacement_history: [{"from_commit":"b0f18df16e31983f483e0734fcb278d4b7efc56e","to_commit":"3916fcf174b0fe9342b2fa9cbc1b2fc43f892971","at":"2026-12-30T00:00:00.000Z"}]
---
# Architecture

## Overview

<span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#c0392b"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">▲</text></svg> <b>STRUCTURAL</b></span> <mark>The plugin is still the single extension entry. Since the fit commit the loop, the tools and the operator surface became units of their own, core grew ten modules, and the plugin now reads through all of them.</mark>

## Diagram

<!-- arch-diagram-legend:start -->

> **Diagram legend.** An arrow from A to B means A depends on B.
>
> - solid arrow with a label: a declared relationship, labelled with its intent.
> - dashed red arrow with a red <svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#c0392b"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">?</text></svg> badge: an observed dependency nobody declared (see the source unit's `undeclared_edges`).
> - dashed amber arrow with an amber <svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#b45309"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">∅</text></svg> badge: a declared relationship the code does not show.
> - grey-blue arrow with a <svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#475569"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">≠</text></svg> badge: a recorded exception, a permitted violation with its reason.
>
> Diff badges in this diagram: <svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#1e7e34"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">+</text></svg> new, <svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#c0392b"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">▲</text></svg> structural, <svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#b45309"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">◆</text></svg> structural-import, <svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#6b7280"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">~</text></svg> fix or optimization, <svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#1d4ed8"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">★</text></svg> feature, <svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#111827"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">✕</text></svg> removed (the same tiers as the badges on the unit headings); `?`, `∅` and `≠` are the model's own markers, not review aids.
<!-- arch-diagram-legend:end -->

```mermaid
%%{init: {"flowchart": {"nodeSpacing": 70, "rankSpacing": 110}}}%%
graph TD
  core["<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>▲</span> core"]
  disclosure["<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>▲</span> disclosure"]
  migration-report["<span style='background:rgb(107,114,128);color:white;border-radius:3px;padding:0 4px'>~</span> migration-report"]
  plugin["<span style='background:rgb(180,83,9);color:white;border-radius:3px;padding:0 4px'>◆</span> plugin"]
  loop["<span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> loop"]
  tools["<span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> tools"]
  surface["<span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> surface"]
  agents["<span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> agents"]
  migration-report -->|"renders the migration report"| core
  plugin -->|"runs the workflow algorithms"| core
  plugin -->|"derives the declared tool set"| disclosure
  plugin -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> loop"| loop
  linkStyle 3 stroke:#c0392b
  plugin -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> surface"| surface
  linkStyle 4 stroke:#c0392b
  plugin -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> tools"| tools
  linkStyle 5 stroke:#c0392b
  loop -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> core"| core
  linkStyle 6 stroke:#c0392b
  loop -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> tools"| tools
  linkStyle 7 stroke:#c0392b
  loop -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> disclosure"| disclosure
  linkStyle 8 stroke:#c0392b
  loop -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> surface"| surface
  linkStyle 9 stroke:#c0392b
  tools -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> core"| core
  linkStyle 10 stroke:#c0392b
  tools -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> surface"| surface
  linkStyle 11 stroke:#c0392b
  tools -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> loop"| loop
  linkStyle 12 stroke:#c0392b
  tools -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> disclosure"| disclosure
  linkStyle 13 stroke:#c0392b
  tools -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> migration-report"| migration-report
  linkStyle 14 stroke:#c0392b
  tools -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> plugin"| plugin
  linkStyle 15 stroke:#c0392b
  surface -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> core"| core
  linkStyle 16 stroke:#c0392b
  surface -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> disclosure"| disclosure
  linkStyle 17 stroke:#c0392b
  surface -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> loop"| loop
  linkStyle 18 stroke:#c0392b
  surface -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> tools"| tools
  linkStyle 19 stroke:#c0392b
  agents -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> core"| core
  linkStyle 20 stroke:#c0392b
  agents -.->|"<span style='background:rgb(192,57,43);color:white;border-radius:3px;padding:0 4px'>?</span> <span style='background:rgb(30,126,52);color:white;border-radius:3px;padding:0 4px'>+</span> loop"| loop
  linkStyle 21 stroke:#c0392b
```

<div data-arch-note="true"><b>Diagram change</b> (base b0f18df1 to head 3916fcf1): four new units <b>loop</b>, <b>tools</b>, <b>surface</b>, <b>agents</b>; <b>plugin</b> gained edges to loop, surface and tools and lost its edge to migration-report. Changed nodes carry a coloured badge before the name; new edges carry a green <b>+</b> badge in the label and undeclared edges are drawn dashed red with a red <b>?</b> badge, still <b>open</b> until this review accepts or rejects them. Edge colours stay reserved for undeclared and unused edges. The legend above the diagram is the extended one for review; promotion swaps it back to the regular legend.</div>

## Units

<!-- arch-legend:start -->

> **Review-aid legend (strip before promotion).**
>
> - **+ NEW**: the unit is new in this diff.
> - **▲ STRUCTURAL**: the unit's own architecture changed.
> - **◆ STRUCTURAL-IMPORT**: the unit only adapted to a neighbour's change (a new dependency, or changed exports it had to follow).
> - **~ FIX/OPT**: no structural impact on the architecture; a fix or an optimization.
> - **± and highlighted text**: changed in this diff; `±` in front of a changed line.
> - **+ on a diagram node or edge label**: new in this diff (a new unit, or a new dependency).
> - **! PROSE RECHECK**: the unit's observed facts changed since its prose was last reviewed; clearing it is recorded in the unit's front matter (`prose_recheck`), and promotion refuses while one is open.
<!-- arch-legend:end -->

- core <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#c0392b"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">▲</text></svg> <b>STRUCTURAL</b></span>
- disclosure <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#c0392b"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">▲</text></svg> <b>STRUCTURAL</b></span>
- migration-report <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#6b7280"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">~</text></svg> <b>FIX/OPT</b></span>
- plugin <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#b45309"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">◆</text></svg> <b>STRUCTURAL-IMPORT</b></span>
- loop <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#1e7e34"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">+</text></svg> <b>NEW</b></span>
- tools <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#1e7e34"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">+</text></svg> <b>NEW</b></span>
- surface <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#1e7e34"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">+</text></svg> <b>NEW</b></span>
- agents <span><svg width="14" height="14" viewBox="0 0 14 14"><rect width="14" height="14" rx="3" fill="#1e7e34"></rect><text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">+</text></svg> <b>NEW</b></span>
