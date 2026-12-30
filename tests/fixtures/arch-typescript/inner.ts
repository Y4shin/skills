export function helper(value: string): string {
  return value.trim();
}

function unexported(): number {
  return 1;
}

export class Greeter {
  private hidden = 1;
  #mangled = 2;
  public greet(name: string): string {
    return helper(name) + String(this.hidden) + String(this.#mangled);
  }
  protected peek(): number {
    return this.hidden;
  }
  reveal(): number {
    return this.hidden;
  }
}

export default function defaultEntry(): string {
  return helper("default");
}

export const answer = 42;

export function unexportedCaller(): number {
  return unexported();
}
