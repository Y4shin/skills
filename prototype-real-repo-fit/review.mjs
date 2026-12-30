// THROWAWAY prototype review + update + checks for the real-repo-fit task.
// Applies the operator's review rulings to the diff copy, runs the update step
// that strips the review layer, and runs the minimum regression cases.

import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { frontMatter, parseDoc } from "./fit.mjs";
import { diff } from "./diff.mjs";

const HERE = import.meta.dirname;
const ART = join(HERE, "artifacts");

function unitFiles(dir) {
  return readdirSync(dir).filter((f) => f !== "index.md" && f.endsWith(".md"));
}
function relSection(id, target, note) {
  return `\n## Relationship: ${target} (depends-on)\n\n${note}\n`;
}
function insertBeforeObserved(body, target, note) {
  return body.replace(/\n## Observed\n/, `${relSection("", target, note)}\n## Observed\n`);
}
function dropRelSection(body, target) {
  const re = new RegExp(`\\n## Relationship: ${target} \\(depends-on\\)\\n[\\s\\S]*?(?=\\n## )`);
  return body.replace(re, "\n");
}
function observedEdges(body) {
  const out = [];
  for (const m of body.matchAll(/^- depends on (\S+): (\d+) reference sites \((.*)\)$/gm)) {
    out.push({ target: m[1], count: +m[2], samples: m[3] });
  }
  return out;
}

function load(dir) {
  const root = parseDoc(join(dir, "index.md"));
  const units = new Map();
  for (const f of unitFiles(dir)) {
    const d = parseDoc(join(dir, f));
    units.set(d.data.id, d);
  }
  return { root, units };
}
function save(dir, root, units) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.md"), frontMatter(root.data) + root.body);
  for (const [id, d] of units) writeFileSync(join(dir, `${id}.md`), frontMatter(d.data) + d.body);
}

// ─── The operator's review rulings ─────────────────────────────────────────
function review(inDir, outDir) {
  const { root, units } = load(inDir);

  // Rulings recorded on the diff copy.
  const acceptText = "accepted at review: fit the architecture as it is now";
  for (const p of root.data.proposals ?? []) {
    if (p.id === "own-unowned") p.note = `${p.note}; review assigned src/profiles to core by selector`;
    p.status = "accepted";
  }

  for (const [id, d] of units) {
    const data = d.data;
    if (data.change?.op === "added-unit") {
      // New unit accepted with its observed outgoing edges declared as intent.
      for (const e of observedEdges(d.body)) {
        const note = `Declared at review from ${e.count} observed reference sites (${e.samples}).`;
        const label = id === "tools" && e.target === "plugin" ? "reads the registered tool names" : `uses ${e.target}`;
        data.declared_relationships = [...(data.declared_relationships ?? []), { target: e.target, kind: "depends-on", label, note }];
        d.body = insertBeforeObserved(d.body, e.target, note);
        if (id === "tools" && e.target === "plugin") {
          // The cycle has a stated reason in src/tools/gates.ts: it reads the
          // entry factory's own record, and the binding is read only at tool
          // run time. Accepted as an exception rather than as intent alone.
          data.exceptions = [
            {
              target: "plugin",
              rule: "no dependency cycle between units",
              reason:
                "tw_request_tool refuses a tool this package does not register, so the gate family reads createTools() from the entry; the binding is a function declaration read only when a tool runs, so the cycle is bound by then (src/tools/gates.ts:76-79).",
            },
          ];
        }
      }
    }
    if (id === "plugin") {
      // Accept the three open undeclared edges as declared relationships.
      for (const rec of data.undeclared_edges ?? []) {
        if (rec.status !== "open") continue;
        rec.status = "accepted";
        rec.decided = acceptText;
        const note = `Declared at review from ${rec.reason}.`;
        data.declared_relationships.push({ target: rec.target, kind: "depends-on", label: `uses ${rec.target}`, note });
        d.body = insertBeforeObserved(d.body, rec.target, note);
      }
      // Retire the declaration whose edge no longer exists.
      data.declared_relationships = data.declared_relationships.filter((r) => r.target !== "migration-report");
      d.body = dropRelSection(d.body, "migration-report");
      data.retired_declarations = [{ target: "migration-report", reason: "no longer observed at HEAD; retired at review" }];
      // Prose recheck: plugin no longer owns every file write.
      d.body = d.body.replace(
        /The single extension entry: registers the tw_\* tools, the lifecycle hooks and the commands, and owns every file write and process spawn\./,
        "The single extension entry: registers the tw_* tools, the lifecycle hooks and the commands, and owns the extension wiring. The tool handlers live in tools; the status surface lives in surface.",
      );
    }
    if (id === "core") {
      data.selectors = [...data.selectors, { form: "path-prefix", value: "src/profiles" }];
      const extAdd = (data.change?.records ?? []).filter((r) => r.scope === "external" && r.op === "add").flatMap((r) => r.names);
      data.external.allow = [...new Set([...data.external.allow, ...extAdd])];
      d.body = d.body.replace(
        /\n## Responsibility\n\n(.+)\n/,
        "\n## Responsibility\n\n$1 Since the fit commit it also carries the changeset reading, the repository profile handling and the loop's state and phase modules.\n",
      );
      d.body = d.body.replace(
        /\n## Owns\n\n/,
        "\n## Owns\n\n- the changeset entries, the git profile and the loop state and phase documents\n",
      );
    }
    if (id === "disclosure") {
      d.body = d.body.replace(/\n## Responsibility\n\n(.+)\n/, "\n## Responsibility\n\n$1 The registry now also carries the loop and wayfinder skills and their toolsets.\n");
    }
    delete data.prose_recheck;
  }
  save(outDir, root, units);
}

// ─── Update: validate and strip the review layer ───────────────────────────
function update(reviewedDir, outDir, when = new Date().toISOString()) {
  const { root, units } = load(reviewedDir);
  const open = (root.data.proposals ?? []).filter((p) => p.status === "open");
  if (open.length) throw new Error(`update refuses: open proposals remain: ${open.map((p) => p.id).join(", ")}`);
  for (const [id, d] of units) {
    const openNd = (d.data.undeclared_edges ?? []).filter((e) => e.status === "open");
    if (openNd.length) throw new Error(`update refuses: ${id} has unanswered undeclared edges: ${openNd.map((e) => e.target).join(", ")}`);
    if ((d.data.prose_recheck ?? []).length) throw new Error(`update refuses: ${id} has an uncleared prose recheck flag`);
    for (const r of d.data.declared_relationships ?? []) {
      const heading = `Relationship: ${r.target} (${r.kind})`;
      const esc = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (!new RegExp(`^## ${esc}$`, "m").test(d.body)) throw new Error(`update refuses: ${id} declares ${r.target} without prose section`);
    }
  }
  const base = root.data.base_commit;
  const head = root.data.described_commit;
  const cleanRoot = { ...root.data };
  delete cleanRoot.proposals;
  delete cleanRoot.base_commit;
  cleanRoot.replacement_history = [...(cleanRoot.replacement_history ?? []), { from_commit: base, to_commit: head, at: when }];
  let rootBody = root.body
    .replace(/^\s*class \S+ tier-.*\n/gm, "")
    .replace(/^\s*classDef tier-.*\n/gm, "")
    .replace(/<br\/>[^"]*/g, "")
    .replace(/^(  (\S+) -->\|")declared("\|)/gm, "$1$2$3")
    .replace(/^(  (\S+) -.->\|")\[ND\] [^"]*/gm, "$1[ND]")
    .replace(/^- (\S+) \[[^\]]+\]$/gm, "- $1");
  const cleanUnits = new Map();
  for (const [id, d] of units) {
    const data = { ...d.data };
    delete data.change;
    delete data.prose_recheck;
    cleanUnits.set(id, { data, body: d.body });
  }
  save(outDir, { data: cleanRoot, body: rootBody }, cleanUnits);
}

// ─── Run review, update, and the minimum regression cases ──────────────────
const report = [];
const check = (name, ok, detail = "") => report.push(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ": " + detail : ""}`);

review(join(ART, "03-diff"), join(ART, "04-reviewed-diff"));

let refused = false;
try {
  update(join(ART, "03-diff"), join(ART, "tmp-should-not-exist"));
} catch (e) {
  refused = /update refuses/.test(e.message);
  report.push(`  (refusal message: ${e.message.slice(0, 110)})`);
}
check("update refuses the unreviewed diff (open proposals, open undeclared edges, uncleared flags)", refused);
rmSync(join(ART, "tmp-should-not-exist"), { recursive: true, force: true });

const cleanDir = join(ART, "05-clean-architecture");
update(join(ART, "04-reviewed-diff"), cleanDir, "2026-12-30T00:00:00.000Z");

const cleanFiles = ["index.md", ...unitFiles(cleanDir)].map((f) => readFileSync(join(cleanDir, f), "utf8")).join("\n");
const leftovers = ["prose_recheck", "proposals:", "tier-", "<br/>", "[structural", "[new]", "[feature", "[fix or optimization]", "undeclared-edge reason"].filter((m) => cleanFiles.includes(m));
const hasChange = /^change: /m.test(cleanFiles);
check("clean architecture carries no review layer", leftovers.length === 0 && !hasChange, leftovers.join(", ") || "no tier, no change block, no proposals, no recheck flags");

// Second diff with no code changes is empty.
const secondDir = join(ART, "tmp-second-diff");
const second = diff(cleanDir, secondDir, join(ART, "tmp-second-report.txt"));
const dirty = second.unitsOut.filter((x) => x.tier || x.records.length || x.undeclared.length);
const secondRoot = parseDoc(join(secondDir, "index.md")).data;
check("a second diff with no code changes is empty", dirty.length === 0 && (secondRoot.proposals ?? []).length === 0 && (secondRoot.base_commit === secondRoot.described_commit), `${dirty.length} changed units, ${(secondRoot.proposals ?? []).length} proposals`);

// A rejected undeclared edge stays rejected while its evidence is unchanged.
const rejectedScratch = join(ART, "tmp-rejected-clean");
rmSync(rejectedScratch, { recursive: true, force: true });
cpSync(cleanDir, rejectedScratch, { recursive: true });
const agentsDoc = parseDoc(join(rejectedScratch, "agents.md"));
agentsDoc.data.declared_relationships = (agentsDoc.data.declared_relationships ?? []).filter((r) => r.target !== "loop");
agentsDoc.body = dropRelSection(agentsDoc.body, "loop");
writeFileSync(join(rejectedScratch, "agents.md"), frontMatter(agentsDoc.data) + agentsDoc.body);
const firstOpen = diff(rejectedScratch, join(ART, "tmp-rejected-diff1"), join(ART, "tmp-rejected-report1.txt"));
const openRec = firstOpen.unitsOut.find((x) => x.id === "agents")?.undeclared.find((e) => e.target === "loop");
check("a newly undeclared edge appears open", openRec?.status === "open", openRec?.reason?.slice(0, 80));
const rejectedScratch2 = join(ART, "tmp-rejected-clean2");
rmSync(rejectedScratch2, { recursive: true, force: true });
cpSync(rejectedScratch, rejectedScratch2, { recursive: true });
const agentsDoc2 = parseDoc(join(rejectedScratch2, "agents.md"));
agentsDoc2.data.undeclared_edges = [{ target: "loop", status: "rejected", reason: openRec.reason }];
writeFileSync(join(rejectedScratch2, "agents.md"), frontMatter(agentsDoc2.data) + agentsDoc2.body);
const secondRejected = diff(rejectedScratch2, join(ART, "tmp-rejected-diff2"), join(ART, "tmp-rejected-report2.txt"));
const keptRec = secondRejected.unitsOut.find((x) => x.id === "agents")?.undeclared.find((e) => e.target === "loop");
check("a rejected edge stays rejected in the next diff", keptRec?.status === "rejected");

// Removed unit: not exercised on this repository (no unit was removed between v5.4.0 and HEAD).
report.push("SKIP  removed unit absent from the clean copy: no unit was removed between v5.4.0 and HEAD, so this repository has no data for it");

for (const d of ["tmp-second-diff", "tmp-rejected-clean", "tmp-rejected-clean2", "tmp-rejected-diff1", "tmp-rejected-diff2"]) rmSync(join(ART, d), { recursive: true, force: true });
for (const f of ["tmp-second-report.txt", "tmp-rejected-report1.txt", "tmp-rejected-report2.txt"]) rmSync(join(ART, f), { force: true });

writeFileSync(join(ART, "06-regression-report.txt"), report.join("\n") + "\n");
console.log(report.join("\n"));
