import { shared } from "./same-a";

export function useLocal(): string {
  function shared(): string {
    return "local";
  }
  return shared();
}
