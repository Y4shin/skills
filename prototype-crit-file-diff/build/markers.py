import json, re, pathlib, shutil, hashlib

PROTO = pathlib.Path.home() / ".cache/skills-prototypes/crit-diff-review"
SRC = PROTO / "import/prototype-real-repo-fit/artifacts/05-clean-architecture"
BASE_DIR = PROTO / "import/prototype-real-repo-fit/artifacts/02-fit-reviewed"
PLAIN = PROTO / "build/plain"
MARKED = PROTO / "build/marked"

TIER = {
    "new":               ("#1e7e34", "rgb(30,126,52)", "NEW", "+"),
    "structural":        ("#c0392b", "rgb(192,57,43)", "STRUCTURAL", "\u25b2"),
    "structural-import": ("#b45309", "rgb(180,83,9)", "STRUCTURAL-IMPORT", "\u25c6"),
    "fix or optimization": ("#6b7280", "rgb(107,114,128)", "FIX/OPT", "~"),
    "feature":           ("#1d4ed8", "rgb(29,78,216)", "FEATURE", "\u2605"),
    "removed":           ("#111827", "rgb(17,24,39)", "REMOVED", "-"),
}
RED_RGB = "rgb(192,57,43)"

def icon(tier, size=14):
    color, _rgb, _label, sym = TIER[tier]
    return (f'<svg width="{size}" height="{size}" viewBox="0 0 14 14">'
            f'<rect width="14" height="14" rx="3" fill="{color}"></rect>'
            f'<text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">{sym}</text>'
            f'</svg>')

def md_pic(sym, hexcolor, size=14):
    return (f'<svg width="{size}" height="{size}" viewBox="0 0 14 14">'
            f'<rect width="14" height="14" rx="3" fill="{hexcolor}"></rect>'
            f'<text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">{sym}</text>'
            f'</svg>')

def mm_pill(sym, rgb):
    return f"<span style='background:{rgb};color:white;border-radius:3px;padding:0 4px'>{sym}</span>"

def badge(tier):
    _c, _rgb, label, _sym = TIER[tier]
    return f"<span>{icon(tier)} <b>{label}</b></span>"

def prose_badge(text, color="#a16207"):
    return (f'<span><svg width="14" height="14" viewBox="0 0 14 14">'
            f'<rect width="14" height="14" rx="3" fill="{color}"></rect>'
            f'<text x="7" y="10.5" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">!</text>'
            f'</svg> <b>{text}</b></span>')

def changed(text):
    return f"<mark>{text}</mark>"

def note(html):
    return f'<div data-arch-note="true">{html}</div>'

LINE_MARK = "\u00b1 "
EDGE_NEW = f" <span><svg width=\"14\" height=\"14\" viewBox=\"0 0 14 14\"><rect width=\"14\" height=\"14\" rx=\"3\" fill=\"#1e7e34\"></rect><text x=\"7\" y=\"10.5\" text-anchor=\"middle\" font-size=\"9\" font-weight=\"700\" fill=\"#ffffff\">+</text></svg> <b>NEW EDGE</b></span>"

def changed_line(body):
    return f"\u00b1 <mark>{body}</mark>"

# ---- 1. plain head ----
if PLAIN.exists(): shutil.rmtree(PLAIN)
shutil.copytree(SRC, PLAIN)

idx = (PLAIN / "index.md").read_text()
idx = re.sub(r"\n## Diff summary\n.*\Z", "", idx, flags=re.S).rstrip() + "\n"
(PLAIN / "index.md").write_text(idx)

def fm_split(text):
    m = re.match(r"^---\n(.*?)\n---\n", text, flags=re.S)
    return m.group(1), text[m.end():]

def obs_hash(text):
    m = re.search(r"^## Observed\n\n(.*?)(?=^## |\Z)", text, flags=re.S | re.M)
    raw = re.sub(r"\s+", " ", (m.group(1) if m else "")).strip()
    return hashlib.sha256(raw.encode()).hexdigest()[:12]

NEW_UNITS = {"loop", "tools", "surface", "agents"}
TIERS = {"core": "structural", "disclosure": "structural", "migration-report": "fix or optimization",
         "plugin": "structural-import", "loop": "new", "tools": "new", "surface": "new", "agents": "new"}
ORDER = ["core", "disclosure", "migration-report", "plugin", "loop", "tools", "surface", "agents"]

# base declared edges (fit at v5.4.0)
BASE_DECLARED = {
    ("migration-report", "core"): ("depends-on", "renders the migration report"),
    ("plugin", "core"): ("depends-on", "runs the workflow algorithms"),
    ("plugin", "disclosure"): ("depends-on", "derives the declared tool set"),
    ("plugin", "migration-report"): ("depends-on", "renders the migration report"),
}

# the 05-clean unit files carry all observed edges as declared; convert back to the draft state:
# only edges that were declared in the base stay declared, the rest are observed-only ([ND], open)
units_declared = {}
units_undeclared = {}
for u in ORDER:
    f = PLAIN / f"{u}.md"
    t = f.read_text()
    head, body = fm_split(t)
    rel = json.loads(re.search(r'^declared_relationships: (.*)$', head, flags=re.M).group(1))
    declared, undeclared = [], []
    for r in rel:
        if (u, r["target"]) in BASE_DECLARED:
            declared.append(r)
        else:
            undeclared.append({"target": r["target"], "status": "open",
                               "reason": "observed at HEAD: " + re.sub(r"^(Declared at review from )?(observed at HEAD: )?", "", r.get("note", ""))})
    units_declared[u] = declared
    units_undeclared[u] = undeclared
    # rewrite front matter
    head = re.sub(r'^declared_relationships: .*$', "declared_relationships: " + json.dumps(declared), head, flags=re.M)
    head = re.sub(r'^undeclared_edges: .*$', "undeclared_edges: " + json.dumps(undeclared), head, flags=re.M)
    t = "---\n" + head + "\n---\n" + body
    # drop the prose sections of relationships that are no longer declared
    for r in rel:
        if (u, r["target"]) not in BASE_DECLARED:
            t = re.sub(rf"^## Relationship: {re.escape(r['target'])} \(depends-on\)\n\n.*?\n\n(?=## |\Z)", "", t, flags=re.S | re.M)
    f.write_text(t)

# ---- prose basis (read-only for the model: copied from the source architecture) ----
PROSE_CLEARED = {
    "core": "prose edited at this diff: Responsibility, Owns and Observed refreshed",
    "disclosure": "prose edited at this diff: Responsibility names the loop and wayfinder skills",
    "plugin": "prose edited at this diff: Responsibility no longer claims the tool handlers, relationship sections updated",
    "migration-report": "acknowledged: prose states only the frozen report text, no numeric claim",
}
BASE_BASIS = {bf.stem: obs_hash(bf.read_text()) for bf in BASE_DIR.glob("*.md") if bf.name != "index.md"}
for u in ORDER:
    f = PLAIN / f"{u}.md"
    t = f.read_text()
    basis = BASE_BASIS.get(u) or obs_hash(t)
    extra = f'prose_basis: "{basis}"\n'
    if u in PROSE_CLEARED:
        extra += f'prose_recheck: {{"status":"cleared","how":"{PROSE_CLEARED[u]}","source_basis":"{basis}"}}\n'
    t = re.sub(r"\n---\n", "\n" + extra + "---\n", t, count=1)
    f.write_text(t)

# ---- diagram ----
def unit_shape(lines, u, tier, marked):
    sym = TIER[tier][3]
    if marked:
        rgb = TIER[tier][1]
        label = f"<span style='background:{rgb};color:white;border-radius:3px;padding:0 4px'>{sym}</span> {u}"
    else:
        label = u
    lines.append(f'  {u}["{label}"]')

def edge_pill(text, rgb):
    return f"<span style='background:{rgb};color:white;border-radius:3px;padding:0 4px'>{text}</span>"

def mermaid(marked):
    lines = ['```mermaid',
             '%%{init: {"flowchart": {"nodeSpacing": 70, "rankSpacing": 110}}}%%',
             'graph TD']
    for u in ORDER:
        unit_shape(lines, u, TIERS[u], marked)
    edges = []          # (src, dst, label, declared)
    for u in ORDER:
        for r in units_declared[u]:
            edges.append((u, r["target"], r.get("label") or r["target"], True))
        for r in units_undeclared[u]:
            edges.append((u, r["target"], r["target"], False))
    # keep a stable order: declared edges of base units first, then the rest
    for i, (src, dst, label, declared) in enumerate(edges):
        if declared:
            lab = label
            lines.append(f'  {src} -->|"{lab}"| {dst}')
        else:
            lab = f"{mm_pill('?', RED_RGB)} {label}"
            if marked:
                lab = f"{mm_pill('?', RED_RGB)} {mm_pill('+', TIER['new'][1])} {label}"
            lines.append(f'  {src} -.->|"{lab}"| {dst}')
            lines.append(f'  linkStyle {i} stroke:#c0392b')
    lines.append('```')
    return "\n".join(lines)

def set_section(text, section, content):
    pat = re.compile(rf"(^## {re.escape(section)}\n\n).*?(?=^## |\Z)", flags=re.S | re.M)
    return pat.sub(lambda m: m.group(1) + content.rstrip() + "\n\n", text, count=1)

LEGEND_REGULAR = """<!-- arch-diagram-legend:start -->

> **Diagram legend.** An arrow from A to B means A depends on B.
>
> - solid arrow with a label: a declared relationship, labelled with its intent.
> - dashed red arrow with a red %(nd)s badge: an observed dependency nobody declared (see the source unit's `undeclared_edges`).
> - dashed amber arrow with an amber %(unused)s badge: a declared relationship the code does not show.
> - grey-blue arrow with a %(exception)s badge: a recorded exception, a permitted violation with its reason.
<!-- arch-diagram-legend:end -->
""" % {"nd": md_pic("?", "#c0392b"), "unused": md_pic("\u2205", "#b45309"), "exception": md_pic("\u2260", "#475569")}

LEGEND_EXTRA = """>
> Diff badges in this diagram: %(new)s new, %(structural)s structural, %(import)s structural-import, %(fix)s fix or optimization, %(feature)s feature, %(removed)s removed (the same tiers as the badges on the unit headings); `?`, `\u2205` and `\u2260` are the model's own markers, not review aids.
""" % {"new": md_pic("+", "#1e7e34"), "structural": md_pic("\u25b2", "#c0392b"),
       "import": md_pic("\u25c6", "#b45309"), "fix": md_pic("~", "#6b7280"),
       "feature": md_pic("\u2605", "#1d4ed8"), "removed": md_pic("\u2715", "#111827")}

def diagram_legend(extended):
    if not extended:
        return LEGEND_REGULAR
    return LEGEND_REGULAR.replace("<!-- arch-diagram-legend:end -->", LEGEND_EXTRA + "<!-- arch-diagram-legend:end -->")

plain_idx = (PLAIN / "index.md").read_text()
plain_idx = set_section(plain_idx, "Diagram", diagram_legend(False) + "\n" + mermaid(False))
(PLAIN / "index.md").write_text(plain_idx)

# ---- 2. marked copies ----
if MARKED.exists(): shutil.rmtree(MARKED)
shutil.copytree(PLAIN, MARKED)

LEGEND = """<!-- arch-legend:start -->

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
"""

# index.md
m = (MARKED / "index.md").read_text()
m = m.replace(
    "The plugin is still the single extension entry. Since the fit commit the loop, the tools and the operator surface became units of their own, core grew ten modules, and the plugin now reads through all of them.",
    badge("structural") + " " + changed("The plugin is still the single extension entry. Since the fit commit the loop, the tools and the operator surface became units of their own, core grew ten modules, and the plugin now reads through all of them."),
)
m = set_section(m, "Diagram", diagram_legend(True) + "\n" + mermaid(True) + "\n\n" + note(
    "<b>Diagram change</b> (base b0f18df1 to head 3916fcf1): four new units "
    + ", ".join(f"<b>{u}</b>" for u in ["loop", "tools", "surface", "agents"])
    + "; <b>plugin</b> gained edges to loop, surface and tools and lost its edge to migration-report. "
    "Changed nodes carry a coloured badge before the name; new edges carry a green <b>+</b> badge in the label "
    "and undeclared edges are drawn dashed red with a red <b>?</b> badge, still "
    "<b>open</b> until this review accepts or rejects them. Edge colours stay reserved for undeclared and unused edges. "
    "The legend above the diagram is the extended one for review; promotion swaps it back to the regular legend."
))
unit_lines = "\n".join(f"- {u} {badge(TIERS[u])}" for u in ORDER)
m = set_section(m, "Units", LEGEND + "\n" + unit_lines)
(MARKED / "index.md").write_text(m)

for u in ORDER:
    p = MARKED / f"{u}.md"
    t = p.read_text()
    extra = (" " + prose_badge("PROSE RECHECK")) if u in PROSE_CLEARED else ""
    t = t.replace(f"# {u}\n", f"# {u} {badge(TIERS[u])}{extra}\n", 1)
    p.write_text(t)

# prose + observed line markers
core = (MARKED / "core.md").read_text()
core = core.replace(
    "Since the fit commit it also carries the changeset reading, the repository profile handling and the loop's state and phase modules.",
    changed("Since the fit commit it also carries the changeset reading, the repository profile handling and the loop's state and phase modules."))
core = core.replace("- the changeset entries, the git profile and the loop state and phase documents\n",
                    "- " + changed("the changeset entries, the git profile and the loop state and phase documents") + "\n")
for line in ["owned files: 21", "coverage: 63 in-scope files parsed, 0 unresolved internal imports"]:
    core = core.replace(f"- {line}\n", f"- {changed_line(line)}\n")
core = re.sub(r"^- external packages: (.*)$", lambda mo: f"- {changed_line('external packages: ' + mo.group(1))}", core, flags=re.M)
(MARKED / "core.md").write_text(core)

disc = (MARKED / "disclosure.md").read_text()
disc = disc.replace("The registry now also carries the loop and wayfinder skills and their toolsets.",
                    changed("The registry now also carries the loop and wayfinder skills and their toolsets."))
disc = disc.replace("- coverage: 63 in-scope files parsed, 0 unresolved internal imports\n",
                    f"- {changed_line('coverage: 63 in-scope files parsed, 0 unresolved internal imports')}\n")
(MARKED / "disclosure.md").write_text(disc)

mig = (MARKED / "migration-report.md").read_text()
mig = re.sub(r"^- depends on core: (.*)$", lambda mo: f"- {changed_line('depends on core: ' + mo.group(1))}", mig, flags=re.M)
mig = mig.replace("- coverage: 63 in-scope files parsed, 0 unresolved internal imports\n",
                  f"- {changed_line('coverage: 63 in-scope files parsed, 0 unresolved internal imports')}\n")
(MARKED / "migration-report.md").write_text(mig)

plug = (MARKED / "plugin.md").read_text()
plug = plug.replace("owns the extension wiring. The tool handlers live in tools; the status surface lives in surface.",
                    "owns the extension wiring. " + changed("The tool handlers live in tools; the status surface lives in surface."))
plug = plug.replace("## Observed\n", "## Observed\n\n" + note(
    "<b>Edge removed</b>: plugin no longer depends on <b>migration-report</b>; the declaration was retired at HEAD. "
    "Three observed edges are new and undeclared: <b>loop</b>, <b>surface</b>, <b>tools</b>."), 1)
for key in ["depends on tools:", "depends on surface:", "depends on loop:", "coverage:"]:
    plug = re.sub(rf"^- ({re.escape(key)}.*)$", lambda mo: "- " + LINE_MARK + f"<mark>{mo.group(1)}</mark>", plug, flags=re.M)
(MARKED / "plugin.md").write_text(plug)

for tree in (PLAIN, MARKED):
    for f in sorted(tree.glob("*.md")):
        t = re.sub(r"\n{3,}", "\n\n", f.read_text()).rstrip() + "\n"
        f.write_text(t)

print("plain and marked trees written")
