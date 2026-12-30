import defaultEntry, { helper as renamed } from "./helper";
import * as ns from "./helper";
import "./side-effect";
import { missing } from "./missing";
import fs from "node:fs";
import yaml from "yaml";

export function local(): string {
  function inner(): string {
    return renamed(" x ");
  }
  const value = inner();
  return value + ns.helper("y") + String(fs) + String(yaml) + String(missing) + String(defaultEntry);
}
