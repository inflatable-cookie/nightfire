import type { NightfireCatalogue } from "../../src/wasm";
import { path } from "./report";

const opaque = { kind: { kind: "opaque" } };
const byteLimit = 8 * 1024 * 1024; // The Nightfire document admission ceiling.
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const encoder = new TextEncoder();
const numberLoss = Symbol("unrepresentable legacy number");

function exactNumber(literal: string, value: number): boolean {
  const [mantissa = "", exponent = "0"] = literal.replace(/^-/, "").split(/[eE]/);
  const point = mantissa.indexOf(".");
  const decimals = point < 0 ? 0 : mantissa.length - point - 1;
  const digits = mantissa.replace(".", "").replace(/^0+/, "");
  if (!digits || value === 0 || !Number.isFinite(value)) {
    return !digits && value === 0;
  }
  const significant = digits.replace(/0+$/, "");
  const power = Number(exponent) - decimals + digits.length - significant.length;

  // A double is an integer divided by a power of two. Express that exact
  // value in base ten, since a shortest round-trip string can hide rounding.
  let integer = Math.abs(value);
  let places = 0;
  while (!Number.isInteger(integer)) {
    integer *= 2;
    places += 1;
  }
  const exact = (BigInt(integer) * 5n ** BigInt(places)).toString();
  const exactSignificant = exact.replace(/0+$/, "");
  return (
    significant === exactSignificant && power === exact.length - exactSignificant.length - places
  );
}

function numberLossAt(value: unknown, pointer: string): string | undefined {
  if (value === numberLoss) {
    return pointer;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      const found = numberLossAt(child, path(pointer, key));
      if (found !== undefined) {
        return found;
      }
    }
  }
  return undefined;
}

export function readSource(bytes: Uint8Array, catalogue: NightfireCatalogue) {
  let source: string | undefined;
  if (bytes.length <= byteLimit) {
    try {
      source = decoder.decode(bytes);
    } catch {
      // Let the existing admission path report invalid UTF-8.
    }
  }
  // Mask only numeric literals, preserving byte size and leaving strings,
  // keys and structure for Nightfire's strict admission to check.
  const masked =
    source === undefined
      ? bytes
      : encoder.encode(
          source.replaceAll(
            /"(?:[^"\\]|\\[\s\S])*(?:"|\\?$)|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
            (token) => (token.startsWith('"') ? token : "0" + " ".repeat(token.length - 1))
          )
        );
  const checked = catalogue.checkFieldBytes(opaque, masked);
  if (!checked.ok) {
    return { review: checked.refusal.causes, truncated: checked.refusal.truncated };
  }
  let value: unknown;
  try {
    value = JSON.parse(source ?? "", (_key, item: unknown, context?: { source?: string }) =>
      typeof item === "number" && (!context?.source || !exactNumber(context.source, item))
        ? numberLoss
        : item
    );
  } catch (error) {
    return { review: [{ code: "core.json.syntax_invalid", pointer: "", detail: String(error) }] };
  }
  const pointer = numberLossAt(value, "");
  if (pointer !== undefined) {
    return {
      review: [
        {
          code: "core.json.number_invalid",
          pointer,
          detail: "The legacy number cannot be read exactly.",
          suggestion: "Supply the original number as text and map it explicitly."
        }
      ]
    };
  }
  return { value };
}
