// THROWAWAY prototype fit for the real-repo-fit planning task.
// Fits an architecture at a commit from the authored proposal in proposal.json
// plus real TypeScript extraction. Guided fitting: the proposal is the thing
// the operator reviews and corrects; this script only grounds it in facts.

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { extract, fileEdges, TS_VERSION } from "./lib/extract.mjs";

const HERE = import.meta.dirname;
const REPO = process.env.PROTO_REPO ?? "/home/patric/Projects/skills";
const NODE_MODULES = join(REPO, "node_modules");
const WT_ROOT = "/home/patric/.cache/skills-prototypes/worktrees";

export function git(args, cwd = REPO) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

export function worktreeAt(ref, name) {
  const sha = git(["rev-parse", `${ref}^{commit}`]);
  const dir = join(WT_ROOT, `${name}-${sha.slice(0, 8)}`);
  if (existsSync(join(dir, ".git"))) return dir;
  git(["worktree", "add", "--detach", dir, sha]);
  if (existsSync(NODE_MODULES) && !existsSync(join(dir, "node_modules"))) {
    symlinkSync(NODE_MODULES, join(dir, "node_modules"));
  }
  return dir;
}

export function frontMatter(data) {
  const lines = ["---"];
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    lines.push(`${k}: ${JSON.stringify(v)}`);
  }
  lines.push("---");
  return lines.join("\n") + "\n";
}

export function parseDoc(path) {
  const text = readFileSync(path, "utf8");
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!m) throw new Error(`no front matter in ${path}`);
  const data = {};
  for (const line of m[1].split("\n")) {
    if (!line.trim()) continue;
    const i = line.indexOf(": ");
    data[line.slice(0, i)] = JSON.parse(line.slice(i + 2));
  }
  return { data, body: m[2] };
}

export const mostSpecific = (units, file) => {
  let best = null;
  for (const u of units) {
    for (const s of u.selectors) {
      if (s.form !== "path-prefix") throw new Error(`unsupported selector ${s.form}`);
      if (file === s.value || file.startsWith(s.value)) {
        if (!best || s.value.length > best.len) best = { unit: u, len: s.value.length };
      }
    }
  }
  return best?.unit ?? null;
};

export function aggregate(units, facts, edges) {
  const byFile = new Map();
  const unowned = [];
  for (const file of Object.keys(facts.files)) {
    const u = mostSpecific(units, file);
    if (!u) unowned.push(file);
    else byFile.set(file, u.id);
  }
  const unitEdges = [];
  for (const e of edges) {
    const from = byFile.get(e.from);
    const to = byFile.get(e.to);
    if (!from || !to || from === to) continue;
    let found = unitEdges.find((x) => x.from === from && x.to === to);
    if (!found) unitEdges.push((found = { from, to, count: 0, samples: [] }));
    found.count += e.count;
    for (const s of e.samples) {
      if (found.samples.length < 3) found.samples.push({ ...s, file: e.from });
    }
  }
  const external = {};
  for (const [file, d] of Object.entries(facts.files)) {
    const u = byFile.get(file);
    if (!u) continue;
    external[u] ??= {};
    for (const pkg of d.external) {
      external[u][pkg] ??= [];
      external[u][pkg].push(file);
    }
  }
  return { byFile, unowned, unitEdges, external };
}

export function observedLines(unit, ctx) {
  const lines = [];
  const out = ctx.unitEdges.filter((e) => e.from === unit.id);
  if (out.length === 0) lines.push("- no outgoing dependency on another unit");
  for (const e of out) {
    const ev = e.samples.map((s) => `${s.file}:${s.line} ${s.kind} ${s.symbol}`).join(", ");
    lines.push(`- depends on ${e.to}: ${e.count} reference sites (${ev})`);
  }
  const owned = [...ctx.byFile.entries()].filter(([, u]) => u === unit.id).map(([f]) => f);
  const ext = ctx.external[unit.id] ?? {};
  const extNames = Object.keys(ext).sort();
  const allow = unit.external?.allow ?? [];
  const forbid = unit.external?.forbid ?? [];
  const violations = [];
  for (const p of extNames) {
    if (forbid.includes(p)) violations.push(`${p} is forbidden, imported by ${ext[p].join(", ")}`);
    else if (allow.length && !allow.includes(p)) violations.push(`${p} is not on the allow list (${ext[p].join(", ")})`);
  }
  const intended = unit.intended_api ?? [];
  const realExports = new Set(owned.flatMap((f) => ctx.facts.files[f]?.exports ?? []));
  const missing = intended.filter((n) => !realExports.has(n));
  return { lines, owned, extNames, violations, missing };
}

export function mermaidRoot(units, unitEdges) {
  const lines = ['%%{init: {"flowchart": {"nodeSpacing": 70, "rankSpacing": 110}}}%%', "graph TD"];
  for (const u of units) lines.push(`  ${u.id.replace(/[^a-z0-9]+/gi, "-")}["${u.id}"]`);
  const declared = new Set();
  for (const u of units)
    for (const r of u.declared_relationships ?? []) declared.add(`${u.id}->${r.target}`);
  let link = 0;
  for (const e of unitEdges) {
    if (declared.has(`${e.from}->${e.to}`)) {
      const rel = units.find((u) => u.id === e.from).declared_relationships.find((r) => r.target === e.to);
      lines.push(`  ${e.from} -->|"${rel.label}"| ${e.to}`);
    } else {
      lines.push(`  ${e.from} -.->|"[ND] ${e.samples[0].kind} ${e.samples[0].symbol}"| ${e.to}`);
      lines.push(`  linkStyle ${link} stroke:#c0392b`);
    }
    link += 1;
  }
  for (const u of units)
    for (const r of u.declared_relationships ?? []) {
      if (!unitEdges.some((e) => e.from === u.id && e.to === r.target)) {
        lines.push(`  ${u.id} -.->|"[U] ${r.label}"| ${r.target}`);
        lines.push(`  linkStyle ${link} stroke:#e67e22`);
        link += 1;
      }
    }
  return lines.join("\n");
}

export function fit(outDir) {
  const proposal = JSON.parse(readFileSync(join(HERE, "proposal.json"), "utf8"));
  const sha = git(["rev-parse", `${proposal.base_ref}^{commit}`]);
  const wt = worktreeAt(proposal.base_ref, "fit");
  const facts = extract(wt);
  const edges = fileEdges(facts);
  const units = proposal.units;
  const ctx = { ...aggregate(units, facts, edges), facts };

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const internalImports = Object.values(facts.files).flatMap((f) => f.imports).filter((i) => i.target).length;
  const rootData = {
    type: "architecture",
    version: 1,
    described_commit: sha,
    providers: [
      {
        language: "typescript",
        provider: "native-ts",
        tier: "native-semantic",
        provider_version: TS_VERSION,
        grammar_version: null,
        inventory: { in_scope: facts.fileCount, owned: facts.fileCount - ctx.unowned.length, unowned: ctx.unowned.length },
        dependencies: { internal_imports: internalImports, cross_unit_edges: ctx.unitEdges.length, unresolved_imports: facts.unresolved.length },
      },
    ],
    replacement_history: [],
  };
  const rootBody = `# Architecture

## Overview

${proposal.overview}

## Diagram

\`\`\`mermaid
${mermaidRoot(units, ctx.unitEdges)}
\`\`\`

## Units

${units.map((u) => `- ${u.id}`).join("\n")}
`;
  writeFileSync(join(outDir, "index.md"), frontMatter(rootData) + rootBody);

  for (const u of units) {
    const data = {
      type: "unit",
      id: u.id,
      parent: u.parent,
      selectors: u.selectors,
      declared_relationships: u.declared_relationships ?? [],
      intended_api: u.intended_api ?? [],
      external: u.external ?? { allow: [], forbid: [] },
      undeclared_edges: [],
      exceptions: [],
    };
    const o = observedLines(u, ctx);
    let body = `# ${u.id}

## Responsibility

${u.prose.responsibility}

## Boundary

${u.prose.boundary}

## Rationale

${u.prose.rationale}

## Owns

${u.prose.owns.map((x) => `- ${x}`).join("\n")}

## Does not own

${u.prose.does_not_own.map((x) => `- ${x.what} (${x.unit})`).join("\n")}

## Provides

${u.prose.provides.map((x) => `- ${x}`).join("\n")}
`;
    for (const r of u.declared_relationships ?? []) {
      body += `\n## Relationship: ${r.target} (${r.kind})\n\n${r.note ?? `Depends on ${r.target}.`}\n`;
    }
    const observed = [...o.lines];
    observed.splice(observed.length - 0, 0);
    const tail = [
      `- owned files: ${o.owned.length}`,
      o.extNames.length === 0
        ? "- external packages: none"
        : `- external packages: ${o.extNames.map((p) => `${p} (${(ctx.external[u.id] ?? {})[p].length})`).join(", ")}`,
      ...(o.violations.length ? o.violations.map((v) => `- rule violation: ${v}`) : ["- external rules: all observed packages allowed"]),
      ...(o.missing.length ? [`- intended_api names with no export: ${o.missing.join(", ")}`] : []),
      `- coverage: ${facts.fileCount} in-scope files parsed, ${facts.unresolved.length} unresolved internal imports`,
    ];
    body += `\n## Observed\n\n${[...observed, ...tail].join("\n")}\n`;
    writeFileSync(join(outDir, `${u.id}.md`), frontMatter(data) + body);
  }
  return { sha, files: facts.fileCount, unitEdges: ctx.unitEdges.length, unowned: ctx.unowned };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = process.argv[2] ?? join(HERE, "artifacts", "01-fit-proposed");
  const r = fit(out);
  console.log(`fit at ${r.sha.slice(0, 9)}: ${r.files} files, ${r.unitEdges} unit edges, ${r.unowned.length} unowned`);
  console.log(`wrote ${out}`);
}
