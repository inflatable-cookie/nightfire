import { resolve } from "node:path";
import { convertInput } from "./convert";
import { record } from "./convert/report";
import type { ConversionRules } from "./convert";
import { loadNightfireWasm } from "../src/wasm";

function isRules(value: unknown): value is ConversionRules {
  const rules = record(value);
  const schemas = record(rules?.schemas);
  if (!rules || !schemas || (rules.maths !== "typeset" && rules.maths !== "literal")) {
    return false;
  }
  if (
    !Object.values(schemas).every((value) => {
      const destination = record(value);
      return (
        typeof destination?.schema === "string" ||
        (typeof destination?.field === "string" &&
          (destination.shape === "blocks" || destination.shape === "markdown"))
      );
    })
  ) {
    return false;
  }
  if (rules.accept !== undefined) {
    const decision = record(rules.accept);
    if (
      typeof decision?.by !== "string" ||
      !decision.by.trim() ||
      !Array.isArray(decision.codes) ||
      !decision.codes.every((code) => typeof code === "string")
    ) {
      return false;
    }
  }
  return ["keepId", "media", "links", "block", "inlineNode", "validate"].every(
    (hook) => rules[hook] === undefined || typeof rules[hook] === "function"
  );
}

async function loadRules(file: string): Promise<ConversionRules> {
  const module: unknown = await import(resolve(file));
  const rules = record(module)?.default;
  if (!isRules(rules)) {
    throw new Error("Rules must declare schema destinations and choose typeset or literal maths.");
  }
  return rules;
}

if (import.meta.main) {
  const [catalogueFile, rulesFile, ...inputs] = process.argv.slice(2);
  if (!catalogueFile || !rulesFile || inputs.length === 0) {
    console.error("Usage: nightfire-convert CATALOGUE.json RULES.ts INPUT.json [INPUT.json ...]");
    process.exit(2);
  }

  let rules: ConversionRules;
  try {
    rules = await loadRules(rulesFile);
  } catch (error) {
    console.error("Invalid rules module:", error);
    process.exit(3);
  }
  const wasm = await loadNightfireWasm();
  const catalogue = wasm.loadCatalogue(await Bun.file(catalogueFile).text());
  let needsReview = false;
  try {
    for (const input of inputs) {
      let bytes: Uint8Array;
      try {
        bytes = await Bun.file(input).bytes();
      } catch (error) {
        needsReview = true;
        process.stdout.write(
          JSON.stringify({
            input,
            review: [
              {
                code: "input_read",
                pointer: "",
                detail: String(error),
                suggestion: "Supply a readable input file."
              }
            ]
          }) + "\n"
        );
        continue;
      }
      const report = convertInput(bytes, catalogue, rules);
      process.stdout.write(JSON.stringify({ input, ...report }) + "\n");
      needsReview ||= report.review.length !== 0;
    }
  } finally {
    catalogue.dispose();
  }
  if (needsReview) {
    process.exitCode = 1;
  }
}
