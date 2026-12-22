/**
 * The per-rung recovery allowance: one shared, bounded pool of automated
 * recovery actions for an attempt, drained by verifier feedback, deviation
 * send-back, and repair, and created fresh when the rung climbs.
 */

import { describe, expect, test } from "vitest";

import { RECOVERY_CAP, createRecoveryAllowance } from "../src/loop/recovery.js";

describe("the recovery allowance", () => {
  test("defaults to a cap of 2 and starts unused", () => {
    const allowance = createRecoveryAllowance();
    expect(RECOVERY_CAP).toBe(2);
    expect(allowance.cap).toBe(2);
    expect(allowance.used).toBe(0);
    expect(allowance.remaining).toBe(2);
  });

  test("take consumes one unit per allowed action and refuses once spent", () => {
    const allowance = createRecoveryAllowance();
    expect(allowance.take("verifier-feedback")).toBe(true);
    expect(allowance.used).toBe(1);
    expect(allowance.remaining).toBe(1);
    expect(allowance.take("repair")).toBe(true);
    expect(allowance.used).toBe(2);
    expect(allowance.remaining).toBe(0);
    expect(allowance.take("deviation-send-back")).toBe(false);
    expect(allowance.used).toBe(2);
    expect(allowance.remaining).toBe(0);
  });

  test("shares one pool across the three action kinds", () => {
    const allowance = createRecoveryAllowance();
    expect(allowance.take("verifier-feedback")).toBe(true);
    expect(allowance.take("deviation-send-back")).toBe(true);
    expect(allowance.take("repair")).toBe(false);
  });

  test("honors a custom cap and a fresh allowance resets the count", () => {
    const capped = createRecoveryAllowance(1);
    expect(capped.cap).toBe(1);
    expect(capped.take("repair")).toBe(true);
    expect(capped.take("repair")).toBe(false);

    const fresh = createRecoveryAllowance();
    expect(fresh.used).toBe(0);
    expect(fresh.remaining).toBe(2);
    expect(fresh.take("verifier-feedback")).toBe(true);
  });
});
