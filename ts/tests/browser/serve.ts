import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { buildWasm } from "../../scripts/build-wasm";
import { createSveltePlugin } from "../setup/svelte-plugin";

const root = resolve(import.meta.dir, "../../..");

/** Builds the page as a host would ship it, and serves it on a free local port. */
export async function servePage(): Promise<{ url: string; stop: () => Promise<void> }> {
  const wasm = resolve(root, "dist/nightfire.wasm");
  if (!existsSync(wasm)) {
    await buildWasm(root);
  }
  const built = await Bun.build({
    entrypoints: [resolve(import.meta.dir, "page.ts")],
    target: "browser",
    conditions: ["browser"],
    define: { "process.env.NODE_ENV": '"production"' },
    // Timings must be of the code people run, not of Svelte's development checks.
    plugins: [createSveltePlugin("client", false)]
  });
  const script = built.outputs.find((output) => output.path.endsWith(".js"));
  const styles = built.outputs.find((output) => output.path.endsWith(".css"));
  if (!script || !styles) {
    throw new Error("the proof page built without a script and a stylesheet");
  }
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Editor proof</title>
<link rel="stylesheet" href="/page.css"></head><body><main></main>
<script type="module" src="/page.js"></script></body></html>`;
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    routes: {
      "/": new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }),
      "/page.js": new Response(await script.text(), {
        headers: { "content-type": "text/javascript; charset=utf-8" }
      }),
      "/page.css": new Response(await styles.text(), {
        headers: { "content-type": "text/css; charset=utf-8" }
      }),
      "/nightfire.wasm": new Response(await Bun.file(wasm).bytes(), {
        headers: { "content-type": "application/wasm" }
      })
    }
  });
  return { url: server.url.href, stop: () => server.stop(true) };
}
