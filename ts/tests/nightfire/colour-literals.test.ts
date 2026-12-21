import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { colourLiterals, styleBlocks } from "../../scripts/check-colour-literals";

const SOURCE = "ts/src";
const STYLESHEET = "styles.css";
const stylesheet = readFileSync(join(SOURCE, STYLESHEET), "utf8");
const sources = readdirSync(SOURCE, { recursive: true, encoding: "utf8" })
  .filter((path) => /\.(ts|svelte|css)$/.test(path) && path !== STYLESHEET)
  .map((path) => ({ path, source: readFileSync(join(SOURCE, path), "utf8") }));

// Keep the consumer-facing names stable even if a token's mapping changes.
const poodleColours = new Map([
  ["color-text", "text-primary"],
  ["color-text-muted", "text-secondary"],
  ["color-danger", "status-danger"],
  ["color-focus", "accent-focusRing"],
  ["color-selection", "accent-base"],
  ["color-border-subtle", "border-subtle"],
  ["color-border-strong", "border-strong"],
  ["color-field-bg", "background-panel"],
  ["color-surface", "background-surface"],
  ["color-surface-secondary", "background-panel"]
]);
const publicTokens = [
  ...poodleColours.keys(),
  "space-1",
  "space-2",
  "space-3",
  "radius-sm",
  "radius-md",
  "radius-control",
  "radius-pill",
  "font-size-sm",
  "font-scale-xxs",
  "font-scale-xs",
  "font-scale-sm",
  "font-mono",
  "density-gap",
  "button-chip-padding-block",
  "button-chip-padding-inline"
];
const shadowToken = "palette-shadow-color";
const editorTokens = [...publicTokens, shadowToken];

// The token defaults are the stylesheet's first rule; later rules (the ghost
// select focus ring) only read tokens and declare none.
const defaultsRule = stylesheet
  .replaceAll(/\/\*[\s\S]*?\*\//g, "")
  .trim()
  .split(/^\}/m)[0]!
  .concat("}");
const declaration = /--_nf-([\w-]+)\s*:\s*([^;{}]+);/g;
const declarations = defaultsRule.matchAll(declaration);
const tokenValues = Array.from(
  declarations,
  ([, name, value]) =>
    [
      name!,
      value!.trim().replaceAll(/\s+/g, " ").replaceAll(/\(\s+/g, "(").replaceAll(/\s+\)/g, ")")
    ] as const
);

function fallback(name: string, value: string): string | undefined {
  const colour = poodleColours.get(name);
  const poodle = colour ? String.raw`var\(--poodle-color-${colour}, (.+)\)` : "(.+)";
  return new RegExp(`^var\\(--nightfire-${name}, ${poodle}\\)$`).exec(value)?.[1];
}

function hexToRgb(value: string): [number, number, number] | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) {
    return null;
  }
  const hex = match[1]!;
  const full = hex.length === 3 ? Array.from(hex, (digit) => digit + digit).join("") : hex;
  return [0, 2, 4].map((offset) => Number.parseInt(full.slice(offset, offset + 2), 16)) as [
    number,
    number,
    number
  ];
}

function lineariseChannel(value: number): number {
  const scaled = value / 255;
  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance([red, green, blue]: [number, number, number]): number {
  return (
    0.2126 * lineariseChannel(red) +
    0.7152 * lineariseChannel(green) +
    0.0722 * lineariseChannel(blue)
  );
}

// WCAG 2.x contrast, as the roadmap's measurement uses it. The declared tokens
// are opaque, so no compositing is needed.
function contrast(foreground: string, background: string): number {
  const foregroundRgb = hexToRgb(foreground);
  const backgroundRgb = hexToRgb(background);
  if (!foregroundRgb || !backgroundRgb) {
    throw new Error(`contrast needs opaque hex colours, received ${foreground} on ${background}`);
  }
  const foregroundLuminance = relativeLuminance(foregroundRgb);
  const backgroundLuminance = relativeLuminance(backgroundRgb);
  const [light, dark] =
    foregroundLuminance > backgroundLuminance
      ? [foregroundLuminance, backgroundLuminance]
      : [backgroundLuminance, foregroundLuminance];
  return (light + 0.05) / (dark + 0.05);
}

describe("nightfire/colour literals", () => {
  it("bites on a planted colour literal in a style block", () => {
    const planted = `<span></span>\n<style>\n  .probe {\n    color: #ff0000;\n    background: rgb(15 23 42);\n    border-color: rebeccapurple;\n  }\n</style>`;

    const findings = colourLiterals(planted, "planted.svelte");
    expect(findings.map((finding) => finding.literal)).toEqual([
      "#ff0000",
      "rgb(15 23 42)",
      "rebeccapurple"
    ]);
    expect(findings[0]!.line).toBe(4);
    expect(findings[0]!.property).toBe("color");
  });

  it("accepts token references and the non-colour keywords", () => {
    const clean = `<style>\n  .clean {\n    color: var(--nightfire-color-text);\n    background: transparent;\n    border: 1px solid currentColor;\n    font: inherit;\n    fill: url(#icon);\n    background-image: url("#gradient");\n  }\n</style>`;

    expect(colourLiterals(clean, "clean.svelte")).toEqual([]);
  });

  it("keeps renderers free of editor tokens and scoped styles", () => {
    const renderers = sources.filter(({ path }) => /Renderer\.svelte$/.test(path));
    expect(renderers.length).toBeGreaterThan(0);
    for (const { path, source } of renderers) {
      expect(source, path).not.toMatch(/--(?:nightfire-|_nf-)|<style/);
    }
  });

  it("declares exactly one scoped fallback chain for each public token", () => {
    expect(defaultsRule.replaceAll(declaration, "")).toMatch(
      /^:where\(\[data-nightfire-editor-tokens\]\)\s*\{\s*\}$/
    );
    expect(tokenValues.map(([name]) => name).sort()).toEqual([...editorTokens].sort());
    const tokens = new Map(tokenValues);
    for (const name of publicTokens) {
      const defaultValue = fallback(name, tokens.get(name)!);
      expect(defaultValue, name).toBeTruthy();
      expect(defaultValue, name).not.toMatch(/\bvar\s*\(/);
    }
  });

  it("keeps the slash palette shadow independent of themed borders", () => {
    expect(new Map(tokenValues).get(shadowToken)).toBe("rgba(15, 23, 42, 0.25)");
    const palette = readFileSync(join(SOURCE, "SlashCommandPalette.svelte"), "utf8");
    expect(styleBlocks(palette).join("\n")).toMatch(
      /box-shadow:[^;]+var\(--_nf-palette-shadow-color\);/
    );
  });

  it("loads the shared defaults wherever editor styles consume them", () => {
    const used = new Set<string>();
    for (const { path, source } of sources) {
      // The table column count is layout state set inline by TableEditor.
      const scopedSource =
        path === "layout/TableEditor.svelte"
          ? source.replaceAll("--nightfire-table-columns", "")
          : source;
      expect(scopedSource, path).not.toMatch(/--nightfire-[\w-]+/);
      const reference = /var\(--_nf-([\w-]+)\)/g;
      const styles = styleBlocks(scopedSource).join("\n");
      expect(scopedSource.replaceAll(reference, ""), path).not.toContain("--_nf-");
      const names = [...styles.matchAll(reference)].map((match) => match[1]!);
      if (names.length === 0) {
        continue;
      }
      expect(scopedSource, path).toMatch(/import "[./]+styles\.css"/);
      expect(scopedSource, path).toContain("data-nightfire-editor-tokens");
      for (const name of names) {
        used.add(name);
      }
    }
    expect([...used].sort()).toEqual([...editorTokens].sort());
  });

  it("keeps the shipped text token legible on the shipped surface", () => {
    const tokens = new Map(tokenValues);
    expect(
      contrast(
        fallback("color-text", tokens.get("color-text")!)!,
        fallback("color-surface", tokens.get("color-surface")!)!
      )
    ).toBeGreaterThanOrEqual(4.5);
  });
});
