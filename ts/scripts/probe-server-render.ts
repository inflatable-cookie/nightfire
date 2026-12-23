// Server-renders the packed editor the way `vite dev` does, for `check-pack.ts`.
// It runs in its own process because it needs `--conditions=development`, which
// turns on the server runtime's dev checks; the shared loader compiles with
// Svelte's dev option on. Takes the installed consumer's directory.
import type { Component } from "svelte";
import type { render as renderSvelte } from "svelte/server";
import type { loadNightfireWasm } from "../src/wasm";
import { registerSveltePlugin } from "../tests/setup/svelte-plugin";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isServerRuntime(value: unknown): value is { render: typeof renderSvelte } {
  return isRecord(value) && typeof value.render === "function";
}

function isLoader(value: unknown): value is { loadNightfireWasm: typeof loadNightfireWasm } {
  return isRecord(value) && typeof value.loadNightfireWasm === "function";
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
const loader: unknown = await import(
  Bun.resolveSync("@inflatable-cookie/nightfire/wasm", consumer)
);
if (!isLoader(loader)) {
  throw new Error("the package's ./wasm did not export loadNightfireWasm");
}
const editorMod: unknown = await import(
  Bun.resolveSync("@inflatable-cookie/nightfire/editor", consumer)
);
const NightfireEditor = isRecord(editorMod) ? editorMod.NightfireEditor : null;
if (!isEditorComponent(NightfireEditor)) {
  throw new Error("NightfireEditor export is not a Svelte component");
}

const { starter } = await loader.loadNightfireWasm();
const value = [
  { type: "heading@1", text: "Harbour walk", level: 2 },
  { type: "list@1", items: ["Boots", { body: [{ type: "quote@1", body: ["Bring a coat."] }] }] },
  { type: "table@1", rows: [{ cells: ["Tide", "Low"] }] },
  { type: "image@1", media: "harbour", alt: "The harbour" },
  { type: "video@1", provider: "vimeo", video_id: "123" },
  { type: "markdown@1", text: "**Mind** the gulls." },
  { type: "acme.unknown@1", kept: true }
];
const { body } = runtime.render(NightfireEditor, {
  props: {
    catalogue: starter,
    field: { kind: { kind: "children", accepts: ["flow"], min: 1, max: 100 } },
    value
  }
});

const depths = [...body.matchAll(/aria-label="[^"]*, level (\d)"/g)].map(([, depth]) => depth);
const missing = ["Quote, 1 of 1, level 2", "Unknown, 7 of 7, level 1", "Mind"].filter(
  (words) => !body.includes(words)
);
if (missing.length > 0) {
  throw new Error(`server render left out ${missing.join("; ")}: ${body}`);
}
console.log(`dev server render passed: ${depths.length} block editors`);
