import { renamedHelper, Greeter } from "./barrel";

export function useBarrel(): string {
  return renamedHelper(" x ");
}

export function useGreeter(): string {
  return new Greeter().greet("y");
}
