import { existsSync } from "node:fs";
import { chromium, firefox, webkit } from "playwright-core";
import { buildWasm } from "./build-wasm";

const BROWSERS = { webkit, firefox, chromium } as const;
const FOLDER = "ts/tests/browser";

/** Why an engine can't run here, or null. */
const ENGINES: Readonly<Record<string, () => string | null>> = {
  webview: () => {
    if (process.platform !== "darwin") {
      return "only a Mac has the system web view";
    }
    return Bun.which("swiftc")
      ? null
      : "install the Xcode command line tools: xcode-select --install";
  },
  webkit: () => missing("webkit"),
  firefox: () => missing("firefox"),
  chromium: () => missing("chromium")
};

function missing(name: keyof typeof BROWSERS): string | null {
  return existsSync(BROWSERS[name].executablePath())
    ? null
    : `install it: bun x playwright-core install ${name}`;
}

const asked = process.argv.slice(2);
const unknown = asked.filter((name) => !Object.hasOwn(ENGINES, name));
if (unknown.length > 0) {
  console.error(
    `browser-proof: no engine called ${unknown.join(", ")}. There are ${Object.keys(ENGINES).join(", ")}`
  );
  process.exit(2);
}

const skipsWebview = asked.length === 0 && process.platform !== "darwin";
const chosen = asked.length > 0 ? asked : Object.keys(ENGINES);
const engines = chosen.filter((name) => !(skipsWebview && name === "webview"));
if (skipsWebview) {
  console.log("browser-proof: skipped webview, which only a Mac has");
}

// A missing engine fails the run: a pass has to mean every engine was driven.
const blocked = engines.flatMap((name) => {
  const why = ENGINES[name]?.();
  return why ? [`browser-proof: ${name} can't run. ${why}`] : [];
});
if (blocked.length > 0) {
  console.error(blocked.join("\n"));
  process.exit(1);
}

if (!existsSync("dist/nightfire.wasm")) {
  await buildWasm();
}

async function prove(engine: string, files: ReadonlyArray<string>): Promise<boolean> {
  const child = Bun.spawn(
    ["bun", "test", "--timeout=30000", ...files.map((file) => `./${FOLDER}/${file}.test.ts`)],
    { env: { ...process.env, NIGHTFIRE_ENGINE: engine }, stdout: "pipe", stderr: "pipe" }
  );
  const [out, report, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited
  ]);
  const passed = code === 0;
  const counts = report.match(/^ *\d+ (?:pass|fail)$/gm)?.map((line) => line.trim()) ?? [];
  console.log(
    `\n${passed ? "passed" : "FAILED"}: ${engine}, ${files.join(", ")} (${counts.join(", ")})`
  );
  console.log(passed ? out.replace(/^bun test .*\n/, "").trim() : `${out}\n${report}`);
  return passed;
}

const results = await Promise.all(
  engines.map((engine) =>
    prove(engine, ["keys", "writing", "onscreen", "access", "insert", "paste"])
  )
);
// One at a time, so the engines don't slow each other down.
for (const engine of engines) {
  results.push(await prove(engine, ["timing"]));
}
process.exit(results.every(Boolean) ? 0 : 1);
