import { shared } from "./same-a";

export function callShared(): string {
  return shared();
}

export function propertyTrap(holder: { shared: () => string }): string {
  return holder.shared();
}
