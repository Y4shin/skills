// THROWAWAY prototype diff for the real-repo-fit planning task.
// Reads the reviewed fit, extracts facts at the fit's commit and at HEAD,
// and produces the complete diff copy under the amended schema.

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { extract, fileEdges, TS_VERSION } from "./lib/extract.mjs";
import { git, worktreeAt, frontMatter, parseDoc, mostSpecific, aggregate, mermaidRoot } from "./fit.mjs";

const HERE = import.meta.dirname;
const ORDER = ["fix or optimization", "feature", "structural-import", "structural", "new", "removed"];

// Authored proposals for the units HEAD adds. Open for the operator's review.
export const NEW_UNITS = [
  {
    id: "loop",
    selectors: [{ form: "path-prefix", value: "src/loop" }],
    prose: {
      responsibility: "The effort loop: the ticket chain, the command gate, the review loop, the recovery ladder and the run journal.",
      boundary: "Drives the chain and keeps the journal; artifacts, graph and state stay in core.",
      rationale: "The loop is its own package so an effort can be driven, repaired and resumed without the extension entry.",
    },
  },
  {
    id: "tools",
    selectors: [{ form: "path-prefix", value: "src/tools" }],
    prose: {
      responsibility: "The tw_* tool implementations split out of the plugin: artifacts, deprecation, effort, feedback, gates, release, skill-creator, status and tickets.",
      boundary: "Tool handlers only; shared algorithms stay in core.",
      rationale: "One module per tool keeps the plugin small without moving algorithms out of core.",
    },
  },
  {
    id: "surface",
    selectors: [
      { form: "path-prefix", value: "src/live-line.ts" },
      { form: "path-prefix", value: "src/status-note.ts" },
      { form: "path-prefix", value: "src/status.ts" },
      { form: "path-prefix", value: "src/subagent-client.ts" },
      { form: "path-prefix", value: "src/warning.ts" },
    ],
    prose: {
      responsibility: "The operator-facing surface: the live status line, the memory-only status note, the /effort-status command, the subagent child client and the one warning seam.",
      boundary: "Renders state and forwards notifications; it computes no workflow state and writes no artifact.",
      rationale: "The operator's view is one concern with one refresh path, kept apart from the tools that change state.",
    },
  },
  {
    id: "agents",
    selectors: [{ form: "path-prefix", value: "src/agents" }],
    prose: {
      responsibility: "The packaged agent sources the loop dispatches, with their per-procedure prompts.",
      boundary: "Prompt and procedure sources only; the dispatch itself belongs to loop.",
      rationale: "Agent text is edited by writers, so it lives in its own unit rather than inside the loop code.",
    },
  },
];

// Agent-raised tiers above the fact-implied floor, with the reason recorded.
const RAISES = {
  core: { tier: "structural", why: "gained 10 modules inside the unit (changesets, git-profile, loop-state, phase-state, shape, spawn-guard, status-line, review-severity, effort-view, deviation-report)" },
  disclosure: { tier: "structural", why: "the registry gained the loop and wayfinder skills and their toolsets" },
  plugin: { tier: "structural-import", why: "gained outgoing edges to loop, tools and surface" },
};

export function diff(fitDir, outDir, reportPath = join(outDir, "..", "04-diff-report.txt")) {
  const fitRoot = parseDoc(join(fitDir, "index.md"));
  const baseSha = fitRoot.data.described_commit;
  const headSha = git(["rev-parse", "HEAD"]);
  const baseUnits = readdirSync(fitDir)
    .filter((f) => f !== "index.md" && f.endsWith(".md"))
    .map((f) => parseDoc(join(fitDir, f)));

  const fitDefs = baseUnits.map((b) => ({ ...b.data }));
  const freshNew = NEW_UNITS.filter((n) => !baseUnits.some((b) => b.data.id === n.id));
  const allDefs = [...fitDefs, ...freshNew.map((n) => ({ id: n.id, selectors: n.selectors }))];
  const baseWt = worktreeAt(baseSha, "fit");
  const headWt = worktreeAt(headSha, "headdiff");
  const baseFacts = extract(baseWt);
  const headFacts = extract(headWt);
  const baseEdges = aggregate(fitDefs, baseFacts, fileEdges(baseFacts));
  const freshNewUnits = NEW_UNITS.filter((n) => !baseUnits.some((b) => b.data.id === n.id));
  const allUnits = [...baseUnits, ...freshNewUnits.map((n) => ({ data: { id: n.id, selectors: n.selectors }, body: "", new: true, prose: n.prose }))];
  const headEdges = aggregate(allDefs, headFacts, fileEdges(headFacts));

  const filesAt = (sha) => git(["ls-tree", "-r", "--name-only", sha, "--", "src"]).split("\n").filter(Boolean);
  const baseFiles = filesAt(baseSha);
  const headFiles = filesAt(headSha);
  const changed = new Map(
    git(["diff", "--numstat", baseSha, headSha, "--", "src"])
      .split("\n")
      .filter(Boolean)
      .map((l) => {
        const [a, d, p] = l.split("\t");
        return [p, { add: +a, del: +d }];
      }),
  );
  const ownedBy = (units, files) => {
    const m = new Map();
    for (const f of files) {
      const u = mostSpecific(units, f);
      if (!u) continue;
      if (!m.has(u.id)) m.set(u.id, []);
      m.get(u.id).push(f);
    }
    return m;
  };
  const baseOwned = ownedBy(fitDefs, baseFiles);
  const headOwned = ownedBy(allDefs, headFiles);
  const unownedAtHead = headFiles.filter((f) => !mostSpecific(allDefs, f));

  const unitsOut = [];
  for (const u of allUnits) {
    const id = u.data.id;
    const isNew = !!u.new;
    const before = new Set(baseOwned.get(id) ?? []);
    const after = new Set(headOwned.get(id) ?? []);
    const added = [...after].filter((f) => !before.has(f));
    const removed = [...before].filter((f) => !after.has(f));
    const modified = [...after].filter((f) => changed.has(f) && before.has(f));
    const records = [];
    if (added.length) records.push({ scope: "ownership", op: "add", note: `new files: ${added.join(", ")}` });
    if (removed.length) records.push({ scope: "ownership", op: "remove", note: `removed files: ${removed.join(", ")}` });
    if (modified.length)
      records.push({ scope: "content", note: `changed files: ${modified.map((f) => `${f} (+${changed.get(f).add}/-${changed.get(f).del})`).join(", ")}` });

    const exportsBefore = new Set([...before].flatMap((f) => baseFacts.files[f]?.exports ?? []));
    const exportsAfter = new Set([...after].flatMap((f) => headFacts.files[f]?.exports ?? []));
    const expAdd = [...exportsAfter].filter((x) => !exportsBefore.has(x)).sort();
    const expDel = [...exportsBefore].filter((x) => !exportsAfter.has(x)).sort();
    if (expAdd.length) records.push({ scope: "exports", op: "add", names: expAdd });
    if (expDel.length) records.push({ scope: "exports", op: "remove", names: expDel });

    const extBefore = new Set(Object.keys(baseEdges.external[id] ?? {}));
    const extAfter = new Set(Object.keys(headEdges.external[id] ?? {}));
    const extAdd = [...extAfter].filter((x) => !extBefore.has(x)).sort();
    const extDel = [...extBefore].filter((x) => !extAfter.has(x)).sort();
    if (extAdd.length) records.push({ scope: "external", op: "add", names: extAdd });
    if (extDel.length) records.push({ scope: "external", op: "remove", names: extDel });

    const declared = new Set((u.data.declared_relationships ?? []).map((r) => r.target));
    const edgesBefore = new Set(baseEdges.unitEdges.filter((e) => e.from === id).map((e) => e.to));
    const edgesAfter = new Set(headEdges.unitEdges.filter((e) => e.from === id).map((e) => e.to));
    const edgeAdd = [...edgesAfter].filter((x) => !edgesBefore.has(x)).sort();
    const edgeDel = [...edgesBefore].filter((x) => !edgesAfter.has(x)).sort();
    for (const t of edgeAdd) records.push({ scope: "edges", op: "add", target: t });
    for (const t of edgeDel) records.push({ scope: "edges", op: "remove", target: t });

    // Undeclared observed edges at HEAD, under the amended schema: an
    // undeclared edge is never declared automatically; it carries a status.
    const priorDecisions = new Map((u.data.undeclared_edges ?? []).map((d) => [d.target, d]));
    // Every observed cross-unit edge at HEAD that no declaration covers carries
    // a status, not only the edges this diff added. A rejected edge keeps its
    // status while its evidence is unchanged; new evidence asks again.
    const undeclared = isNew
      ? []
      : [...edgesAfter]
          .filter((t) => !declared.has(t))
          .sort()
          .map((t) => {
            const e = headEdges.unitEdges.find((x) => x.from === id && x.to === t);
            const reason = `observed at HEAD: ${e.count} reference sites (${e.samples.map((s) => `${s.file}:${s.line} ${s.symbol}`).join(", ")})`;
            const prior = priorDecisions.get(t);
            if (prior && prior.status === "rejected" && prior.reason === reason) return prior;
            if (prior && prior.status === "open") return { target: t, status: "open", reason };
            return { target: t, status: "open", reason };
          });

    const kinds = [];
    if (isNew) kinds.push("new");
    if (edgeAdd.length || edgeDel.length) kinds.push("structural-import");
    if (expAdd.length || expDel.length || added.length) kinds.push("feature");
    if (modified.length || removed.length) kinds.push("fix or optimization");
    let floor = kinds.length ? ORDER[Math.max(...kinds.map((k) => ORDER.indexOf(k)))] : null;
    const raised = RAISES[id] && floor && ORDER.indexOf(RAISES[id].tier) > ORDER.indexOf(floor) ? RAISES[id] : null;
    const tier = raised ? raised.tier : floor;

    const proseRecheck = [];
    if (!isNew && records.length) proseRecheck.push("facts changed in this diff");
    for (const unit of allUnits) {
      const name = unit.data.id;
      if (name !== id && u.body.includes(` (${name})`) && isNew) proseRecheck.push(`prose may name ${name}`);
    }
    unitsOut.push({ u, id, isNew, records, undeclared, tier, raised, proseRecheck, headObserved: observedFor(id, headEdges, headFacts, allDefs) });
  }

  // ---------- write the diff copy ----------
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const crossUnit = headEdges.unitEdges.length;
  const rootData = {
    type: "architecture",
    version: 1,
    described_commit: headSha,
    base_commit: baseSha,
    providers: [
      {
        language: "typescript",
        provider: "native-ts",
        tier: "native-semantic",
        provider_version: TS_VERSION,
        grammar_version: null,
        inventory: { in_scope: headFacts.fileCount, owned: headFacts.fileCount - unownedAtHead.length, unowned: unownedAtHead.length },
        dependencies: {
          internal_imports: Object.values(headFacts.files).flatMap((f) => f.imports).filter((i) => i.target).length,
          cross_unit_edges: crossUnit,
          unresolved_imports: headFacts.unresolved.length,
        },
      },
    ],
    replacement_history: fitRoot.data.replacement_history ?? [],
    proposals: [
      ...freshNew.map((n) => ({
        id: `promote-${n.id}`,
        unit: "",
        note: `new unit ${n.id} covering ${n.selectors.map((x) => x.value).join(", ")} (${(headOwned.get(n.id) ?? []).length} files)`,
        status: "open",
      })),
      ...(unownedAtHead.length ? [{ id: "own-unowned", unit: "", note: `no unit owns ${unownedAtHead.join(", ")}`, status: "open" }] : []),
    ],
  };
  const tierOf = (id) => unitsOut.find((x) => x.id === id)?.tier ?? null;
  const diagram = tieredMermaid(allUnits, headEdges.unitEdges, tierOf);
  const rootBody = `# Architecture

## Overview

The plugin is still the single extension entry. Since the fit commit the loop, the tools and the operator surface became units of their own, core grew ten modules, and the plugin now reads through all of them.

## Diagram

\`\`\`mermaid
${diagram}
\`\`\`

## Units

${unitsOut.map((x) => `- ${x.id}${x.tier ? ` [${x.tier}]` : ""}`).join("\n")}

## Diff summary

- base commit: ${baseSha}
- head commit: ${headSha}
- tiers: ${unitsOut.map((x) => `${x.id}=${x.tier ?? "unchanged"}`).join(", ")}
- open undeclared edges: ${unitsOut.flatMap((x) => x.undeclared.map((e) => `${x.id}->${e.target}`)).join(", ") || "none"}
- prose recheck flags: ${unitsOut.filter((x) => x.proseRecheck.length).map((x) => x.id).join(", ") || "none"}
`;
  writeFileSync(join(outDir, "index.md"), frontMatter(rootData) + rootBody);

  for (const x of unitsOut) {
    const base = x.u.data;
    const data = {
      type: "unit",
      id: x.id,
      parent: base.parent ?? "",
      selectors: base.selectors,
      declared_relationships: base.declared_relationships ?? [],
      intended_api: base.intended_api ?? [],
      external: base.external ?? { allow: [], forbid: [] },
      undeclared_edges: x.undeclared,
      exceptions: base.exceptions ?? [],
      ...(x.isNew ? { change: { category: "new", op: "added-unit" } } : x.tier ? { change: { category: x.tier, raised: x.raised ? x.raised.why : undefined, records: x.records } } : {}),
      ...(x.proseRecheck.length ? { prose_recheck: x.proseRecheck } : {}),
    };
    const prose = x.isNew ? x.u.prose : null;
    // Drop the fit's generated Observed section: the diff copy renders a fresh
    // one from the HEAD facts.
    let body = prose
      ? `# ${x.id}\n\n## Responsibility\n\n${prose.responsibility}\n\n## Boundary\n\n${prose.boundary}\n\n## Rationale\n\n${prose.rationale}\n`
      : x.u.body.replace(/\n## Observed\n[\s\S]*$/, "\n");
    body += `\n## Observed\n\n${x.headObserved}\n`;
    writeFileSync(join(outDir, `${x.id}.md`), frontMatter(data) + body);
  }

  const report = [];
  report.push(`base ${baseSha.slice(0, 9)} -> head ${headSha.slice(0, 9)}`);
  for (const x of unitsOut)
    report.push(`${x.id}: tier=${x.tier ?? "unchanged"}${x.raised ? " (raised)" : ""} records=${x.records.length} openND=${x.undeclared.length} proseFlags=${x.proseRecheck.length}`);
  report.push(`unowned at HEAD: ${unownedAtHead.join(", ") || "none"}`);
  report.push(`unresolved internal imports at HEAD: ${headFacts.unresolved.length}; diagnostics: ${headFacts.parseErrors.length}`);
  const dupes = [];
  for (const f of readdirSync(outDir).filter((n) => n.endsWith(".md"))) {
    const seen = new Set();
    for (const m of readFileSync(join(outDir, f), "utf8").matchAll(/^## (.+)$/gm)) {
      if (seen.has(m[1])) dupes.push(`${f}: ## ${m[1]}`);
      seen.add(m[1]);
    }
  }
  report.push(`duplicate section headings: ${dupes.length ? dupes.join("; ") : "none"}`);
  writeFileSync(reportPath, report.join("\n") + "\n");
  return { report, unitsOut, unownedAtHead };
}

function observedFor(id, headEdges, headFacts, units) {
  const lines = [];
  const out = headEdges.unitEdges.filter((e) => e.from === id);
  if (!out.length) lines.push("- no outgoing dependency on another unit");
  for (const e of out) {
    const ev = e.samples.map((s) => `${s.file}:${s.line} ${s.kind} ${s.symbol}`).join(", ");
    lines.push(`- depends on ${e.to}: ${e.count} reference sites (${ev})`);
  }
  const owned = [...headEdges.byFile.entries()].filter(([, u]) => u === id).map(([f]) => f);
  lines.push(`- owned files: ${owned.length}`);
  const ext = headEdges.external[id] ?? {};
  const names = Object.keys(ext).sort();
  lines.push(names.length ? `- external packages: ${names.map((p) => `${p} (${ext[p].length})`).join(", ")}` : "- external packages: none");
  lines.push(`- coverage: ${headFacts.fileCount} in-scope files parsed, ${headFacts.unresolved.length} unresolved internal imports`);
  return lines.join("\n");
}

function tieredMermaid(units, unitEdges, tierOf) {
  const lines = ['%%{init: {"flowchart": {"nodeSpacing": 70, "rankSpacing": 110}}}%%', "graph TD"];
  const tiers = new Set();
  for (const u of units) {
    const id = u.data.id;
    const t = tierOf(id);
    const slug = id.replace(/[^a-z0-9]+/gi, "-");
    if (t) {
      lines.push(`  ${slug}["${id}<br/>${t}"]`);
      lines.push(`  class ${slug} tier-${t.replace(/[^a-z0-9]+/gi, "-")}`);
      tiers.add(t);
    } else lines.push(`  ${slug}["${id}"]`);
  }
  const declared = new Set();
  for (const u of units) for (const r of u.data.declared_relationships ?? []) declared.add(`${u.data.id}->${r.target}`);
  let link = 0;
  for (const e of unitEdges) {
    if (declared.has(`${e.from}->${e.to}`)) {
      lines.push(`  ${e.from.replace(/[^a-z0-9]+/gi, "-")} -->|"declared"| ${e.to.replace(/[^a-z0-9]+/gi, "-")}`);
      link += 1;
    } else {
      lines.push(`  ${e.from.replace(/[^a-z0-9]+/gi, "-")} -.->|"[ND] ${e.samples[0].kind} ${e.samples[0].symbol}"| ${e.to.replace(/[^a-z0-9]+/gi, "-")}`);
      lines.push(`  linkStyle ${link} stroke:#c0392b`);
      link += 1;
    }
  }
  const colours = { "fix or optimization": "#e2e3e5", feature: "#fff3cd", "structural-import": "#ffe5b4", structural: "#f8d7da", new: "#d1e7dd", removed: "#ced4da" };
  for (const t of tiers) lines.push(`  classDef tier-${t.replace(/[^a-z0-9]+/gi, "-")} fill:${colours[t]}`);
  return lines.join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const fitDir = process.argv[2] ?? join(HERE, "artifacts", "02-fit-reviewed");
  const outDir = process.argv[3] ?? join(HERE, "artifacts", "03-diff");
  const r = diff(fitDir, outDir);
  console.log(r.report.join("\n"));
}
