import { shared } from "./trap-a";

export function useLocal(): string {
  function shared(): string {
    return "local";
  }
  return shared();
}
