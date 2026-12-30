import defaultEntry, { helper as renamed } from "./inner";
import * as ns from "./inner";
import "./inner";
import fs from "node:fs";
import { readFile } from "fs/promises";
import path from "path";
import yaml from "yaml";

export function useAll(): string {
  return (
    String(defaultEntry) +
    renamed(" x ") +
    ns.helper("y") +
    String(fs) +
    String(readFile) +
    String(path) +
    String(yaml)
  );
}
