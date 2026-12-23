import { readdir } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";

const forbidden = [
  "@inflatable-cookie/underlay",
  "@sveltejs/kit",
  "vite",
  "bits-ui",
  "lucide-svelte",
  "zod",
  "smol-toml",
  // Displayed content is built from elements.
  "marked",
  "entities",
  "dompurify",
  "isomorphic-dompurify"
];

const converterDependencies = new Set(["marked", "entities"]);

type ImportRef = { specifier: string; typeOnly: boolean };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function namedBindingsAreTypeOnly(clause: string): boolean {
  const named = clause.match(/^\{([^}]+)\}$/);
  const inner = named?.[1];
  if (!inner) {
    return false;
  }
  const parts = inner
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 0 && parts.every((part) => /^type\s/.test(part));
}

export function stripComments(source: string): string {
  let out = "";
  let index = 0;
  while (index < source.length) {
    const char = source.charAt(index);
    const next = source[index + 1];
    if (char === "/" && next === "/") {
      const end = source.indexOf("\n", index);
      const stop = end === -1 ? source.length : end;
      out += " ".repeat(stop - index);
      index = stop;
    } else if (char === "/" && next === "*") {
      const end = source.indexOf("*/", index + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += source.slice(index, stop).replaceAll(/[^\n]/g, " ");
      index = stop;
    } else if (char === '"' || char === "'" || char === "`") {
      let stop = index + 1;
      while (stop < source.length && source[stop] !== char) {
        stop += source[stop] === "\\" ? 2 : 1;
      }
      out += source.slice(index, stop + 1);
      index = stop + 1;
    } else {
      out += char;
      index += 1;
    }
  }
  return out;
}

export function importedRefs(path: string, source: string): Array<ImportRef> {
  const scripts = path.endsWith(".svelte")
    ? Array.from(
        source.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g),
        (match) => match[1] ?? ""
      )
    : [source];
  return scripts.flatMap((raw) => {
    const script = stripComments(raw);
    const refs: Array<ImportRef> = [];
    for (const match of script.matchAll(
      /(?:import|export)(\s+type)?\s+([^"'`;]*?)\s+from\s+["']([^"']+)["']/g
    )) {
      const clause = match[2]?.trim();
      const specifier = match[3];
      if (!clause || !specifier) {
        continue;
      }
      refs.push({
        specifier,
        typeOnly: Boolean(match[1]) || namedBindingsAreTypeOnly(clause)
      });
    }
    for (const match of script.matchAll(/^[ \t]*(?:import|export)\s+["']([^"']+)["']/gm)) {
      const specifier = match[1];
      if (specifier) {
        refs.push({ specifier, typeOnly: false });
      }
    }
    for (const match of script.matchAll(/import\s*\(\s*["']([^"']+)["']/g)) {
      const specifier = match[1];
      if (specifier) {
        refs.push({ specifier, typeOnly: false });
      }
    }
    return refs;
  });
}

export function forbiddenPackageImport(path: string, source: string): string | undefined {
  return importedRefs(path, source).find((ref) =>
    forbidden.some((name) => ref.specifier === name || ref.specifier.startsWith(`${name}/`))
  )?.specifier;
}

/** The first way a source writes a string into the page as HTML, if it has one. */
export function htmlSink(source: string, path?: string): string | undefined {
  // The clipboard has one input parser. Its template is in an inert document
  // and the parsed nodes never reach the page. Keep all other sinks forbidden.
  const checked =
    path === "ts/src/editor/paste-html.ts"
      ? source.replace(
          'const template = document.implementation.createHTMLDocument().createElement("template");\n  template.innerHTML = html;',
          ""
        )
      : source;
  return /\{@html\b|\b(?:innerHTML|outerHTML|insertAdjacentHTML|createContextualFragment)\b/.exec(
    checked
  )?.[0];
}

export function runtimePackageClosure(
  rootDependencies: Record<string, unknown>,
  lockedPackages: Record<string, unknown>
): Set<string> {
  const runtimePackages = new Set<string>();
  const lockPending = Object.keys(rootDependencies);
  const checkedLockKeys = new Set<string>();
  while (lockPending.length > 0) {
    const name = lockPending.pop();
    if (!name || runtimePackages.has(name)) {
      continue;
    }
    runtimePackages.add(name);
    for (const key of Object.keys(lockedPackages).filter(
      (candidate) => candidate === name || candidate.endsWith(`/${name}`)
    )) {
      if (checkedLockKeys.has(key)) {
        continue;
      }
      checkedLockKeys.add(key);
      const entry = lockedPackages[key];
      const meta = Array.isArray(entry) && isRecord(entry[2]) ? entry[2] : {};
      const entryDeps = isRecord(meta.dependencies) ? meta.dependencies : {};
      const entryOptionalDeps = isRecord(meta.optionalDependencies)
        ? meta.optionalDependencies
        : {};
      lockPending.push(...Object.keys(entryDeps), ...Object.keys(entryOptionalDeps));
    }
  }
  return runtimePackages;
}

async function sourceFiles(root: string): Promise<Array<string>> {
  const entries = await readdir(root, { withFileTypes: true });
  const files: Array<string> = [];
  for (const entry of entries) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await sourceFiles(path)));
    } else if (/\.(ts|svelte|rs)$/.test(entry.name)) {
      files.push(path);
    }
  }
  return files;
}

function svelteRefs(path: string, source: string): Array<ImportRef> {
  return importedRefs(path, source).filter(
    (ref) => ref.specifier === "svelte" || ref.specifier.startsWith("svelte/")
  );
}

function hasSvelteRuntimeEdge(path: string, source: string): boolean {
  return svelteRefs(path, source).some((ref) => !ref.typeOnly);
}

function isEditorModule(path: string): boolean {
  return /(?:^|\/)(?:editor|markdown)\.ts$|\/editor\/|\/markup\/|Editor\.svelte$/.test(path);
}

async function main(): Promise<void> {
  const { createSveltePlugin } = await import("../tests/setup/svelte-plugin");
  const manifest: unknown = await Bun.file("package.json").json();
  if (!isRecord(manifest)) {
    throw new Error("package.json must be a JSON object");
  }
  for (const section of ["dependencies", "devDependencies", "peerDependencies"]) {
    const deps = manifest[section];
    for (const name of Object.keys(isRecord(deps) ? deps : {})) {
      const converterDevDependency =
        section === "devDependencies" && converterDependencies.has(name);
      if (forbidden.includes(name) && !converterDevDependency) {
        throw new Error(`forbidden ${section} dependency: ${name}`);
      }
    }
  }

  // The lock is held to the published runtime graph, not to every dev tool's own
  // dependencies: a consumer installs `dependencies`, so that closure is the
  // boundary a forbidden package must never enter. The manifest scan above
  // gives the one-time converter's dependencies a dev-only exception. The
  // published import and lock graphs still refuse both packages.
  const lockRaw: unknown = Bun.JSONC.parse(await Bun.file("bun.lock").text());
  const lock = isRecord(lockRaw) ? lockRaw : {};
  const lockedPackages = isRecord(lock.packages) ? lock.packages : {};
  const workspaces = isRecord(lock.workspaces) ? lock.workspaces : {};
  const rootWorkspace = isRecord(workspaces[""]) ? workspaces[""] : {};
  const rootDependencies = isRecord(rootWorkspace.dependencies) ? rootWorkspace.dependencies : {};
  const runtimePackages = runtimePackageClosure(rootDependencies, lockedPackages);
  for (const name of forbidden) {
    if (runtimePackages.has(name)) {
      throw new Error(`forbidden runtime dependency in bun.lock: ${name}`);
    }
  }

  // The Rust lock is held to the same boundary. A crate is forbidden when its name
  // is an npm forbidden package's unscoped name (`vite`, `zod`, …) or names an
  // Underlay crate.
  const forbiddenCrateNames = new Set(forbidden.map((name) => name.split("/").at(-1) ?? name));
  const cargoLock = await Bun.file("Cargo.lock").text();
  for (const [, crate] of cargoLock.matchAll(/^name = "([^"]+)"$/gm)) {
    if (!crate) {
      continue;
    }
    if (forbiddenCrateNames.has(crate) || /underlay/i.test(crate)) {
      throw new Error(`forbidden transitive dependency in Cargo.lock: ${crate}`);
    }
  }

  const allSourceFiles = await sourceFiles("ts/src");
  const sourceSet = new Set(allSourceFiles.map(normalize));

  // The forbidden-package scan reads imports through `importedRefs`, so a
  // side-effect import (`import "zod"`), a spaced dynamic import
  // (`import ("zod")`), and an import on any line are all caught, while a name
  // mentioned in a comment is not an import.
  for (const path of allSourceFiles) {
    const source = await Bun.file(path).text();
    const hit = forbiddenPackageImport(path, source);
    if (hit) {
      throw new Error(`forbidden source import ${hit}: ${path}`);
    }
    const markup = htmlSink(source, path);
    if (markup) {
      throw new Error(`content must be built from elements: ${path} uses ${markup}`);
    }
  }

  const rustFiles = [
    ...(await sourceFiles("rust/nightfire")),
    ...(await sourceFiles("rust/nightfire-wasm"))
  ].filter((path) => path.endsWith(".rs"));
  for (const path of [
    "Cargo.toml",
    "rust/nightfire/Cargo.toml",
    "rust/nightfire-wasm/Cargo.toml",
    ...rustFiles
  ]) {
    const source = await Bun.file(path).text();
    if (/underlay/i.test(source)) {
      throw new Error(`forbidden Underlay Rust source: ${path}`);
    }
  }

  // A Svelte runtime edge is any non-type reference to `svelte` or a `svelte/*`
  // subpath, wherever it sits in the file: a top-level `import`, a side-effect
  // import or a dynamic `import()`. `import type` and `import { type X }` name
  // types only and are erased, so they pass.
  // The renderer's types describe Svelte components, and may never load Svelte.
  const renderTypes = "ts/src/render/types.ts";
  const renderTypeRefs = svelteRefs(renderTypes, await Bun.file(renderTypes).text());
  if (renderTypeRefs.length === 0 || renderTypeRefs.some((ref) => !ref.typeOnly)) {
    throw new Error(`${renderTypes} must import Svelte, for its types only`);
  }

  function resolveSourceImport(importer: string, specifier: string): string | null {
    if (!specifier.startsWith(".")) {
      return null;
    }
    if (specifier.endsWith(".json")) {
      return null;
    }
    const base = normalize(join(dirname(importer), specifier)).replace(/\.js$/, "");
    for (const candidate of [base, `${base}.ts`, `${base}.svelte`, join(base, "index.ts")]) {
      if (sourceSet.has(candidate)) {
        return candidate;
      }
    }
    throw new Error(`unresolved relative source import ${specifier}: ${importer}`);
  }

  async function sourceGraph(entrypoint: string, runtimeOnly = false): Promise<Array<string>> {
    const pending = [normalize(entrypoint)];
    const visited = new Set<string>();
    while (pending.length > 0) {
      const path = pending.pop();
      if (!path || visited.has(path)) {
        continue;
      }
      visited.add(path);
      const source = await Bun.file(path).text();
      for (const ref of importedRefs(path, source)) {
        if (runtimeOnly && ref.typeOnly) {
          continue;
        }
        const dependency = resolveSourceImport(path, ref.specifier);
        if (dependency) {
          pending.push(dependency);
        }
      }
    }
    return [...visited].sort();
  }

  async function bundle(entrypoint: string, svelte = false) {
    const result = await Bun.build({
      entrypoints: [entrypoint],
      target: "browser",
      format: "esm",
      minify: false,
      packages: "external",
      plugins: svelte ? [createSveltePlugin("client")] : [],
      metafile: true
    });
    if (!result.success) {
      throw new Error(result.logs.map(String).join("\n"));
    }
    // metafile is requested above, so its absence means the build did not do what
    // the boundary check needs; fail loudly rather than report no inputs.
    if (!result.metafile) {
      throw new Error(`bundle of ${entrypoint} produced no metafile`);
    }
    const output = result.outputs[0];
    if (!output) {
      throw new Error(`bundle of ${entrypoint} produced no output`);
    }
    return {
      text: await output.text(),
      size: output.size,
      inputs: Object.keys(result.metafile.inputs).sort()
    };
  }

  for (const entrypoint of ["ts/src/format.ts", "ts/src/wasm.ts"]) {
    for (const path of await sourceGraph(entrypoint)) {
      const source = await Bun.file(path).text();
      if (hasSvelteRuntimeEdge(path, source)) {
        throw new Error(`${entrypoint} has a Svelte runtime edge through ${path}`);
      }
    }
  }

  // What a reader's page loads must never reach the editor-only WASM loader.
  const wasmModule = normalize("ts/src/wasm.ts");
  for (const entrypoint of ["ts/src/format.ts", "ts/src/renderer.ts"]) {
    if ((await sourceGraph(entrypoint)).includes(wasmModule)) {
      throw new Error(`${entrypoint} reaches the editor-only WASM loader (${wasmModule})`);
    }
  }

  const rendererGraph = await sourceGraph("ts/src/renderer.ts", true);
  for (const path of rendererGraph) {
    if (isEditorModule(path)) {
      throw new Error(`renderer source graph contains an editor module: ${path}`);
    }
    const source = await Bun.file(path).text();
    for (const ref of importedRefs(path, source)) {
      if (
        !ref.typeOnly &&
        !ref.specifier.startsWith(".") &&
        ref.specifier !== "svelte" &&
        !ref.specifier.startsWith("svelte/")
      ) {
        throw new Error(`renderer graph imports ${ref.specifier} at runtime: ${path}`);
      }
    }
  }

  const format = await bundle("ts/src/format.ts");
  const renderer = await bundle("ts/src/renderer.ts", true);
  for (const input of renderer.inputs) {
    if (isEditorModule(input)) {
      throw new Error(`renderer bundle contains an editor module: ${input}`);
    }
  }
  for (const marker of ["nightfire.wasm", "loadNightfireWasm"]) {
    if (renderer.text.includes(marker)) {
      throw new Error(`renderer bundle contains editor or WASM marker: ${marker}`);
    }
  }

  console.log(
    `boundary proof passed: forbidden graph absent; format ${format.size} bytes; renderer ${renderer.size} bytes/${renderer.inputs.length} inputs, element-only and editor-free`
  );
}

if (import.meta.main) {
  await main();
}
