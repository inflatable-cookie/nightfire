import { strict as assert } from "node:assert";
import { render } from "svelte/server";
import { NightfireRenderer, assertRenderers } from "@inflatable-cookie/nightfire/renderer";
import type { RenderProblem } from "@inflatable-cookie/nightfire/renderer";
import { STARTER_CATALOGUE } from "@inflatable-cookie/nightfire/format";
import Columns from "../tests/fixtures/TrailColumns.svelte";
import fixture from "../tests/fixtures/renderer-reading.json";

if (fixture.read !== "nightfire.read@1") {
  throw new Error("renderer fixture is not a reading form");
}
const reading = { ...fixture, read: fixture.read };
assert.throws(
  () => render(NightfireRenderer, { props: { reading: fixture.content } }).body,
  /reading form/
);
const catalogue = { blocks: { ...STARTER_CATALOGUE.blocks, "demo.columns": { version: 1 } } };
const renderers = { "demo.columns@1": Columns };
assertRenderers(catalogue, renderers);

const installed = render(NightfireRenderer, { props: { reading, renderers } }).body.replaceAll(
  /<!--.*?-->/g,
  ""
);
assert.match(
  installed,
  /<table[^>]*>[\s\S]*<td[^>]*>[\s\S]*<ol[^>]*>[\s\S]*<section[^>]*aria-label="Route choices"/
);
assert.match(
  installed,
  /<strong>Summit<\/strong>[\s\S]*Summit directions[\s\S]*Valley[\s\S]*Valley directions/
);
assert.doesNotMatch(installed, /data-nightfire-missing/);

const problems: Array<string> = [];
const missing = render(NightfireRenderer, {
  props: {
    reading,
    onProblem: ({ block }: RenderProblem) => {
      problems.push(block.type);
    }
  }
}).body.replaceAll(/<!--.*?-->/g, "");
assert.deepEqual(problems, ["demo.columns@1"]);
assert.match(
  missing,
  /data-nightfire-missing="demo.columns@1"[\s\S]*Choose a route\.[\s\S]*Summit[\s\S]*Summit directions[\s\S]*Valley[\s\S]*Valley directions/
);
console.log(
  "packed renderer SSR passed without Poodle or WASM, including nested custom and fallback rendering"
);
