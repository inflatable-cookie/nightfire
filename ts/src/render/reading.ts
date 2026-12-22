import type { ReadingForm } from "../generated/types";

type Fields = ReadonlyArray<readonly [string, Descriptor]>;
export type Descriptor =
  | "blocks"
  | "inline"
  | Fields
  | {
      readonly variants: Readonly<Record<string, Fields>>;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function record(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

export function isDescriptor(value: unknown): value is Descriptor {
  return (
    value === "blocks" ||
    value === "inline" ||
    Array.isArray(value) ||
    (isRecord(value) && isRecord(value.variants))
  );
}

export function readingRoot(reading: ReadingForm): Descriptor {
  if (
    reading?.read !== "nightfire.read@1" ||
    !record(reading.fields) ||
    !Object.hasOwn(reading, "content")
  ) {
    throw new Error(
      "NightfireRenderer needs a nightfire.read@1 reading form. Read the checked content before rendering it."
    );
  }
  const schema = record(reading.content)?.schema;
  const key = Object.hasOwn(reading.fields, "root") ? "root" : schema;
  if (typeof key !== "string" || !Object.hasOwn(reading.fields, key)) {
    throw new Error("Nightfire reading form is missing its root field descriptor.");
  }
  const descriptor = reading.fields[key];
  if (!isDescriptor(descriptor)) {
    throw new Error("Nightfire reading form has an invalid root field descriptor.");
  }
  return descriptor;
}
