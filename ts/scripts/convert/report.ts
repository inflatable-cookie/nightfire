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

export class Report {
  readonly review: Array<Review> = [];
  readonly warnings: Array<{ code: string; pointer: string; detail?: string }> = [];
  readonly dropped: Record<string, number> = {};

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
