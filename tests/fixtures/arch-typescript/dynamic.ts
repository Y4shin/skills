const literal = import("./inner");
const variable = "./inner";
const nonLiteral = import(variable);
const template = import(`./${variable}`);

export { literal, variable, nonLiteral, template };
