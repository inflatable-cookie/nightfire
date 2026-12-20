// Server-renders the packed editor the way `vite dev` does, for `check-pack.ts`.
// It runs in its own process because it needs `--conditions=development`, which
// turns on the server runtime's dev checks; the shared loader compiles with
// Svelte's dev option on. Takes the installed consumer's directory.
import { join } from "node:path";
import type { Component } from "svelte";
import type { render as renderSvelte } from "svelte/server";
import { registerSveltePlugin } from "../tests/setup/svelte-plugin";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isServerRuntime(value: unknown): value is { render: typeof renderSvelte } {
  return isRecord(value) && typeof value.render === "function";
}

function isEditorComponent(value: unknown): value is Component<Record<string, unknown>> {
  return typeof value === "function";
}

const consumer = process.argv[2];
if (!consumer) {
  throw new Error("probe-server-render needs the consumer directory");
}

registerSveltePlugin("server");
const runtime: unknown = await import(Bun.resolveSync("svelte/server", consumer));
if (!isServerRuntime(runtime)) {
  throw new Error("consumer svelte/server did not export render");
}
const editorMod: unknown = await import(
  Bun.resolveSync("@inflatable-cookie/nightfire/editor", consumer)
);
const NightfireEditor = isRecord(editorMod) ? editorMod.NightfireEditor : null;
if (!isEditorComponent(NightfireEditor)) {
  throw new Error("NightfireEditor export is not a Svelte component");
}

const fixture: unknown = await Bun.file(
  join(consumer, "node_modules/@inflatable-cookie/nightfire/fixtures/wire/v1/nightfire-values.json")
).json();
const values: Array<unknown> =
  isRecord(fixture) && Array.isArray(fixture.values) ? fixture.values : [];
const value = values.filter(isRecord).find((entry) => entry.name === "core-payloads")?.value;
if (!isRecord(value) || !Array.isArray(value.blocks)) {
  throw new Error("core-payloads fixture missing from packed package");
}

const { body } = runtime.render(NightfireEditor, {
  props: { name: "body", schema: value.schema, value, modeOverride: "multi" }
});

// A card for every block proves the snippets Nightfire passes into Poodle's
// BlockEditor rendered, which is where Poodle before 0.6.6 threw. Item lists
// nest cards of their own, so this looks for each index rather than a total.
const missing = value.blocks.findIndex(
  (_block, index) => !body.includes(`data-block-index="${index}"`)
);
if (missing !== -1) {
  throw new Error(`server render produced no editor for block ${missing}`);
}
if (!body.includes("Hello")) {
  throw new Error("server render omitted the markdown fixture value");
}
console.log(`dev server render passed: ${value.blocks.length} block editors`);
