import { helper } from "./inner";

export function manyOne(): string {
  const a = helper("a");
  const b = helper("b");
  const c = helper("c");
  return a + b + c;
}

export function manyTwo(): string {
  return helper("d") + helper("e");
}
