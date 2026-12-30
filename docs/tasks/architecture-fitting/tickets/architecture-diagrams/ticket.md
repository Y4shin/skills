---
type: ticket
subtype: feature
title: Diagrams, pictograms, and the two legends
status: stable
workflow_state: done
blocked_by:
- architecture-model-validator
size: m
---

## What to build

Mermaid diagrams rendered from the stored model, with the pictograms and the legends that make a diagram readable on its own.

Diagrams exist for the root index and for each unit that has sub-units: an init directive that spaces the boxes out, quoted labels, the authored label on a declared relationship. The model's own states are pictogram pills in the labels, not words: a dashed red arrow with a red `?` pill for an observed dependency nobody declared, a dashed amber arrow with an amber `∅` pill for a declared relationship the code does not show, and a grey-blue arrow with a `≠` pill for a recorded exception. Edge colour is reserved for those states. In the markdown text the same pills are inline SVG that survives the review tool's sanitizer; inside mermaid labels they are inline styled spans with `rgb()` colours, because strict mode keeps those and mangles `#` hex.

A legend sits above the root diagram between fixed comment markers, in two constants: the regular legend explains the model's own symbols and is always present, and the extended legend adds one line naming the review badges. No emoji anywhere, since the machine may have no emoji font.

Every produced diagram passes a real mermaid parser check as a test gate, including the pictogram pills inside node and edge labels, and no file carries a duplicated section heading.

## Acceptance criteria

- [ ] Root and per-unit diagrams are rendered from the model, with quoted labels, the init directive, and the model pills for undeclared, unobserved and exception edges.
- [ ] The regular and extended legends are two constants written between the fixed markers; the regular legend names only the model's own symbols.
- [ ] Every produced diagram, plain and with the review pills, parses through a real mermaid parser in the test suite, not by inspection.
- [ ] A file with a duplicated section heading is refused.
- [ ] No emoji and no em-dashes in the new prose.

## Blocked by

- `architecture-model-validator`

## Implementation notes

`src/arch/diagram.ts` renders mermaid diagrams for the root index and every subdivided unit and exports `renderDiagram`, `renderLegend`, `LEGEND_MARKERS` and `pill`, with the pictogram palette split by context: inline SVG with hex fills in markdown, a styled span with `rgb()` colours in mermaid labels because strict mode keeps the span and mangles `#` hex. Edge colour is reserved for the three model states (`?` undeclared, `∅` unobserved, `≠` exception), the regular legend between the fixed markers names only the model's own symbols, and the extended legend adds one line for the diff badges. `mermaid` and `jsdom` are devDependencies for the parser gate alone: `tests/arch-diagram-parser.test.ts` installs the jsdom globals before importing `mermaid`, proves the parser rejects a broken diagram, and parses both plain and review-pill diagrams, so the aids ticket can reuse `pill(glyph, "mermaid")` and must extend that gate for any new glyph, label form or diagram shape.
