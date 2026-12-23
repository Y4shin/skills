/**
 * The shape module's text helpers: what a string is, what one line is, and what
 * a line looks like when it has a limit.
 *
 * `oneLine` is the one whitespace-collapse every single-line surface calls
 * (a status note, a child row, a refusal detail), so its contract is pinned
 * here once: runs of whitespace collapse to one space, the ends are trimmed,
 * and a value that is not a string reads as empty.
 *
 * `cutTo` is the one truncation every bounded surface calls (the effort block,
 * a child goal, the status note, the close-out excerpt, the chain split
 * titles), so its contract is pinned here once too: the value is cut at the
 * limit, the marker is drawn after it, and a value at the limit is never
 * marked.
 */

import { describe, expect, test } from "vitest";
import { cutTo, ELLIPSIS, oneLine } from "../src/core/shape.js";

describe("oneLine", () => {
  test("collapses every run of whitespace to one space", () => {
    expect(oneLine("alpha   beta\t\tgamma")).toBe("alpha beta gamma");
  });

  test("folds a multi-line value into one line and trims its ends", () => {
    expect(oneLine("  first line\nsecond line\r\n  third  ")).toBe(
      "first line second line third",
    );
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

describe("cutTo", () => {
  test("draws a value under the limit as written", () => {
    expect(cutTo("implement alpha", 60)).toBe("implement alpha");
  });

  test("draws a value exactly at the limit as written and marks nothing", () => {
    const exact = "x".repeat(60);
    expect(cutTo(exact, 60)).toBe(exact);
    expect(cutTo(exact, 60)).not.toContain(ELLIPSIS);
  });

  test("cuts a value past the limit at the limit and appends the marker", () => {
    expect(cutTo("x".repeat(70), 60)).toBe(`${"x".repeat(60)}${ELLIPSIS}`);
  });

  test("counts the limit against the value, so a cut value draws the marker past it", () => {
    const cut = cutTo("x".repeat(70), 60);
    expect(cut.length).toBe(61);
  });

  test("an empty marker bounds the value without saying so", () => {
    expect(cutTo("x".repeat(130), 120, "")).toBe("x".repeat(120));
    expect(cutTo("x".repeat(130), 120, "")).not.toContain(ELLIPSIS);
  });

  test("a limit of zero keeps nothing of the value and draws the marker alone", () => {
    expect(cutTo("alpha", 0)).toBe(ELLIPSIS);
  });
});
