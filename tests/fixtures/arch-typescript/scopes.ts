import { helper } from "./inner";

export class Service {
  private prefix = "svc";
  run(value: string): string {
    const format = (text: string): string => helper(text);
    const decorate = () => this.prefix + format(value);
    return decorate();
  }
  nested(): () => string {
    const inner = () => this.run("inner");
    return inner;
  }
}

export const topLevelArrow = (): string => {
  const format = (text: string): string => helper(text);
  return format("top");
};
