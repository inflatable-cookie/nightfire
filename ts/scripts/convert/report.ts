import type { Cause } from "../../src/wasm";

export type RecordValue = Record<string, unknown>;

function isRecord(value: unknown): value is RecordValue {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function record(value: unknown): RecordValue | undefined {
  return isRecord(value) ? value : undefined;
}

export function hasValue(value: unknown): boolean {
  return value !== null && value !== undefined;
}

export function path(base: string, key: string | number): string {
  return base + "/" + String(key).replaceAll("~", "~0").replaceAll("/", "~1");
}

export type Review = {
  code: string;
  pointer: string;
  detail: string;
  suggestion: unknown;
};

function warningKey(warning: Cause): string {
  return warning.code + "\n" + (warning.detail ?? "");
}

export class Report {
  readonly review: Array<Review> = [];
  readonly warnings: Array<Cause> = [];
  readonly dropped: Record<string, number> = {};
  readonly #seenWarnings = new Map<string, number>();

  warn(warning: Cause, pointer: string, detail = warning.detail): void {
    this.warnings.push({ ...warning, pointer, detail });
    // The destination check repeats the warning at its converted position.
    const key = warningKey(warning);
    this.#seenWarnings.set(key, (this.#seenWarnings.get(key) ?? 0) + 1);
  }

  addDestinationWarnings(warnings: ReadonlyArray<Cause>): void {
    for (const warning of warnings) {
      const key = warningKey(warning);
      const count = this.#seenWarnings.get(key) ?? 0;
      if (count > 0) {
        this.#seenWarnings.set(key, count - 1);
      } else {
        this.warnings.push(warning);
      }
    }
  }

  issue(code: string, pointer: string, detail: string, suggestion: unknown): void {
    this.review.push({ code, pointer, detail, suggestion: suggestion ?? "Supply a replacement." });
  }

  unknownFields(value: RecordValue, allowed: ReadonlyArray<string>, pointer: string): void {
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) {
        this.issue(
          "unknown_field",
          path(pointer, key),
          "No mapping for this field.",
          "Map this field explicitly."
        );
      }
    }
  }

  drop(key: string, count = 1): void {
    if (count > 0) {
      this.dropped[key] = (this.dropped[key] ?? 0) + count;
    }
  }
}
