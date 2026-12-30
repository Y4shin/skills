export function helper(value: string): string {
  return value.trim();
}

function secret(): number {
  return 1;
}

export class Greeter {
  private hidden = 1;
  #mangled = 2;
  greet(name: string): string {
    return helper(name) + String(this.hidden) + String(this.#mangled);
  }
  public reveal(): number {
    return this.hidden;
  }
  protected peek(): number {
    return this.hidden;
  }
}

export default function defaultEntry(): string {
  return helper("default");
}

export const answer = 42;
