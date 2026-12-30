/**
 * The crit integration module: one reusable home for every crit interaction,
 * so a feature that reviews artifacts in crit stays a thin layer over the
 * binary resolver, the download consent, the session lifecycle and the
 * comment handling.
 */

export * from "./deps.js";
export * from "./resolver.js";
export * from "./session.js";
export * from "./comments.js";
