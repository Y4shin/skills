/**
 * The architecture schema validator: the settled refusal rules over a
 * description read from disk.
 *
 * The refusal rule strings are stable, because dependent tooling and tests read
 * them. A description that breaks no rule validates clean.
 */

import {
  readArchitecture,
  relativeMarkdownPath,
  selectorConflicts,
  type Architecture,
  type ArchitectureUnit,
} from "./model.js";
import { checkExternalRules, observedExternalPackages } from "./observe.js";

export type RefusalRule =
  | "unmapped-files"
  | "multiple-owners"
  | "exception-without-rule"
  | "external-rule-violation"
  | "unknown-unit-reference"
  | "unknown-symbol-reference"
  | "duplicate-heading"
  | "declared-relationship-without-prose"
  | "missing-prose-basis"
  | "prose-basis-moved";

export interface Refusal {
  rule: RefusalRule;
  unit?: string;
  path?: string;
  detail: string;
}

export interface ValidationResult {
  ok: boolean;
  refusals: Refusal[];
}

function unitPath(
  arch: Architecture,
  unit: ArchitectureUnit,
): string | undefined {
  return unit.path === undefined
    ? undefined
    : relativeMarkdownPath(arch.rootDir, unit.path);
}

function extractSymbols(provides: string): string[] {
  const identifier = /^[A-Za-z_$][\w$]*$/;
  const found = new Set<string>();
  const bullet = provides.trim();
  for (const match of bullet.matchAll(/`([^`]+)`/g)) {
    const token = match[1].trim();
    if (identifier.test(token)) found.add(token);
  }
  for (const match of bullet.matchAll(/\(([^()]+)\)/g)) {
    const parts = match[1]
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part !== "");
    if (parts.length > 0 && parts.every((part) => identifier.test(part))) {
      for (const part of parts) found.add(part);
    }
  }
  if (identifier.test(bullet)) found.add(bullet);
  return [...found];
}

function gapsFromObserved(unit: ArchitectureUnit): string[] {
  const files: string[] = [];
  for (const line of unit.sections.observed) {
    const match = /gaps:\s*(.+)$/i.exec(line);
    if (!match) continue;
    const value = match[1].trim().replace(/\.$/, "");
    if (value === "" || /^none$/i.test(value)) continue;
    for (const part of value.split(",")) {
      const file = part.trim();
      if (file !== "" && !/^none$/i.test(file)) files.push(file);
    }
  }
  return files;
}

function isSubdivided(arch: Architecture, unit: ArchitectureUnit): boolean {
  return Object.keys(arch.units).some((name) =>
    name.startsWith(`${unit.name}/`),
  );
}

/** Check one architecture description directory against the settled rules. */
export function validateArchitecture(
  dir: string,
  opts: { sourceDir?: string } = {},
): ValidationResult {
  const arch = readArchitecture(dir);
  const refusals: Refusal[] = [];
  const add = (refusal: Refusal): void => {
    refusals.push(refusal);
  };

  // Duplicate section headings in any file of the description.
  if (arch.duplicateHeadings !== undefined) {
    for (const heading of arch.duplicateHeadings) {
      add({
        rule: "duplicate-heading",
        path: "index.md",
        detail: `duplicate section heading '## ${heading}' in the root index`,
      });
    }
  }
  for (const unit of Object.values(arch.units)) {
    for (const heading of unit.duplicateHeadings ?? []) {
      add({
        rule: "duplicate-heading",
        unit: unit.name,
        path: unitPath(arch, unit),
        detail: `duplicate section heading '## ${heading}'`,
      });
    }
  }

  // Selector conflicts: more than one owner for a source element.
  for (const conflict of selectorConflicts(arch)) {
    const a = conflict.a;
    const b = conflict.b;
    add({
      rule: "multiple-owners",
      unit: b.unit,
      ...(unitPath(arch, arch.units[b.unit]) !== undefined
        ? { path: unitPath(arch, arch.units[b.unit]) }
        : {}),
      detail:
        `units '${a.unit}' and '${b.unit}' both claim source elements under ` +
        `'${a.selector.value}' (${a.selector.form}) with equal specificity; one owner per source element`,
    });
  }

  for (const unit of Object.values(arch.units)) {
    const path = unitPath(arch, unit);

    if (unit.proseBasis === undefined || unit.proseBasis.trim() === "") {
      add({
        rule: "missing-prose-basis",
        unit: unit.name,
        path,
        detail: `unit '${unit.name}' carries no prose_basis`,
      });
    }

    // Strict partitioning: a subdivided unit owns nothing directly; leftover
    // files matching no child are named and refused.
    if (isSubdivided(arch, unit)) {
      const gaps = gapsFromObserved(unit);
      if (gaps.length > 0) {
        add({
          rule: "unmapped-files",
          unit: unit.name,
          path,
          detail:
            `unit '${unit.name}' is subdivided but files match no child: ${gaps.join(", ")}; ` +
            `create a sub-unit for them`,
        });
      }
    }

    // Exceptions must be supported by a forbid rule on the same unit.
    const forbid = unit.externalRules?.forbid ?? [];
    for (const exception of unit.exceptions) {
      if (exception.rule.trim() === "" || !forbid.includes(exception.rule)) {
        add({
          rule: "exception-without-rule",
          unit: unit.name,
          path,
          detail: `exception for '${exception.target}' names rule '${exception.rule}' which no forbid rule supports`,
        });
      }
    }

    // Observed external packages must satisfy the authored allow and forbid
    // rules; a matching authored exception permits a violation with its reason.
    const externalCheck = checkExternalRules(
      observedExternalPackages(unit.sections.observed),
      unit.externalRules,
      unit.exceptions,
    );
    const allow = unit.externalRules?.allow ?? [];
    for (const violation of externalCheck.violations) {
      add({
        rule: "external-rule-violation",
        unit: unit.name,
        path,
        detail:
          violation.kind === "forbidden"
            ? `observed external package '${violation.package}' violates forbid rule '${violation.rule}'; record an exception with its reason or remove the import`
            : `observed external package '${violation.package}' is not on the allow list (${allow.join(", ")}); add it to external_rules.allow or remove the import`,
      });
    }

    // Declared relationship targets and their prose sections.
    for (const relationship of unit.declaredRelationships) {
      if (
        !Object.prototype.hasOwnProperty.call(arch.units, relationship.target)
      ) {
        add({
          rule: "unknown-unit-reference",
          unit: unit.name,
          path,
          detail: `declared relationship names unknown unit '${relationship.target}'`,
        });
      }
      const hasProse = unit.sections.relationships.some(
        (section) =>
          section.target === relationship.target &&
          section.kind === relationship.kind &&
          section.body.trim() !== "",
      );
      if (!hasProse) {
        add({
          rule: "declared-relationship-without-prose",
          unit: unit.name,
          path,
          detail:
            `declared relationship to '${relationship.target}' (${relationship.kind}) has no ` +
            `'## Relationship: ${relationship.target} (${relationship.kind})' section`,
        });
      }
    }

    for (const edge of unit.undeclaredEdges) {
      if (!Object.prototype.hasOwnProperty.call(arch.units, edge.target)) {
        add({
          rule: "unknown-unit-reference",
          unit: unit.name,
          path,
          detail: `undeclared edge names unknown unit '${edge.target}'`,
        });
      }
    }

    // Does not own entries name the owning unit.
    for (const entry of unit.sections.doesNotOwn) {
      if (
        entry.unit === "" ||
        !Object.prototype.hasOwnProperty.call(arch.units, entry.unit)
      ) {
        add({
          rule: "unknown-unit-reference",
          unit: unit.name,
          path,
          detail:
            `does not own entry '${entry.what}' names unknown unit ` +
            `'${entry.unit === "" ? "(none)" : entry.unit}'`,
        });
      }
    }

    // Provides symbols exist in intended_api (or in real exports, which is the
    // provider pipeline's concern; here the authored API list is the check).
    const intended = new Set(unit.intendedApi);
    for (const bullet of unit.sections.provides) {
      for (const symbol of extractSymbols(bullet)) {
        if (!intended.has(symbol)) {
          add({
            rule: "unknown-symbol-reference",
            unit: unit.name,
            path,
            detail: `provides names symbol '${symbol}' which is not in intended_api`,
          });
        }
      }
    }
  }

  // A candidate must copy the source architecture's prose_basis verbatim.
  if (opts.sourceDir !== undefined) {
    const source = readArchitecture(opts.sourceDir);
    for (const unit of Object.values(arch.units)) {
      const sourceUnit = source.units[unit.name];
      if (sourceUnit === undefined) continue;
      if (
        unit.proseBasis !== undefined &&
        sourceUnit.proseBasis !== undefined &&
        unit.proseBasis !== sourceUnit.proseBasis
      ) {
        add({
          rule: "prose-basis-moved",
          unit: unit.name,
          path: unitPath(arch, unit),
          detail:
            `prose_basis '${unit.proseBasis}' differs from the source architecture's ` +
            `'${sourceUnit.proseBasis}' for unit '${unit.name}'`,
        });
      }
    }
  }

  return { ok: refusals.length === 0, refusals };
}
