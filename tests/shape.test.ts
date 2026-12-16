/**
 * The shape module's text helpers: what a string is, and what one line is.
 *
 * `oneLine` is the one whitespace-collapse every single-line surface calls
 * (a status note, a child row, a refusal detail), so its contract is pinned
 * here once: runs of whitespace collapse to one space, the ends are trimmed,
 * and a value that is not a string reads as empty.
 */

import { describe, expect, test } from "vitest";
import { oneLine } from "../src/core/shape.js";

describe("oneLine", () => {
  test("collapses every run of whitespace to one space", () => {
    expect(oneLine("alpha   beta\t\tgamma")).toBe("alpha beta gamma");
  });

  test("folds a multi-line value into one line and trims its ends", () => {
    expect(oneLine("  first line\nsecond line\r\n  third  ")).toBe("first line second line third");
  });

  test("leaves an already single-line value unchanged", () => {
    expect(oneLine("write the spec")).toBe("write the spec");
  });

  test("reads whitespace-only and empty values as empty", () => {
    expect(oneLine("")).toBe("");
    expect(oneLine(" \n\t ")).toBe("");
  });

  test("reads a non-string value as empty", () => {
    expect(oneLine(undefined)).toBe("");
    expect(oneLine(42)).toBe("");
  });
});
