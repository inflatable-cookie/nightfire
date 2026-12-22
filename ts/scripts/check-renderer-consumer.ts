import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import manifest from "../../package.json";

function run(command: Array<string>, cwd?: string): string {
  const child = Bun.spawnSync(command, { cwd, stdout: "pipe", stderr: "pipe" });
  if (child.exitCode !== 0) {
    throw new Error(
      `${command.join(" ")} failed\n${child.stdout.toString()}\n${child.stderr.toString()}`
    );
  }
  return child.stdout.toString();
}

const destination = await mkdtemp(join(tmpdir(), "nightfire-renderer-consumer-"));
try {
  const filename =
    run(["bun", "pm", "pack", "--ignore-scripts", "--quiet", "--destination", destination])
      .trim()
      .split("\n")
      .at(-1) ?? "";
  const tarball = isAbsolute(filename) ? filename : join(destination, filename);
  const consumer = join(destination, "app");
  await mkdir(consumer);
  await Bun.write(
    join(consumer, "package.json"),
    JSON.stringify({
      name: "nightfire-renderer-consumer",
      type: "module",
      dependencies: {
        "@inflatable-cookie/nightfire": tarball,
        svelte: manifest.devDependencies.svelte
      }
    })
  );
  run(["bun", "install"], consumer);

  if (existsSync(join(consumer, "node_modules/@inflatable-cookie/poodle-svelte"))) {
    throw new Error("renderer consumer installed the optional editor peer");
  }

  // Remove WASM from the installed consumer before running server output.
  await rm(join(consumer, "node_modules/@inflatable-cookie/nightfire/dist/nightfire.wasm"));
  const files = [
    "tests/fixtures/renderer-reading.json",
    "tests/fixtures/TrailColumns.svelte",
    "scripts/probe-reading-render.ts"
  ];
  for (const file of files) {
    await Bun.write(join(consumer, "ts", file), Bun.file(resolve(import.meta.dir, "..", file)));
  }
  const loader = resolve(import.meta.dir, "../tests/setup/svelte-plugin.ts");
  await Bun.write(
    join(consumer, "register.ts"),
    `import { registerSveltePlugin } from ${JSON.stringify(loader)}; registerSveltePlugin("server");`
  );
  const proof = run(
    [
      "bun",
      "--conditions=development",
      "--preload",
      "./register.ts",
      "ts/scripts/probe-reading-render.ts"
    ],
    consumer
  );
  console.log(proof.trim());
} finally {
  await rm(destination, { recursive: true, force: true });
}
