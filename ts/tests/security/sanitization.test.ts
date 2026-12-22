import { describe, expect, it } from "bun:test";
import cases from "../fixtures/security/malicious-markdown-v1.json";
import golden from "../fixtures/security/sanitization-golden.json";
import { renderSafeMarkdownPreview } from "../../src/markup/markdown-preview";
import { sanitizeHtml } from "../../src/html";

const runtime = process.env.NIGHTFIRE_RUNTIME ?? "ssr";

describe(`markdown sanitization (${runtime})`, () => {
  it("runs in the requested execution environment", () => {
    if (runtime === "ssr") {
      expect(typeof window).toBe("undefined");
      return;
    }
    expect(typeof window).toBe("object");
    if (runtime === "tauri") {
      expect("__TAURI_INTERNALS__" in window).toBe(true);
    }
  });

  for (const fixture of cases) {
    it(`sanitizes ${fixture.name}`, () => {
      const html = renderSafeMarkdownPreview(fixture.input);
      for (const text of fixture.mustContain) {
        expect(html).toContain(text);
      }
      for (const text of fixture.mustNotContain) {
        expect(html.toLowerCase()).not.toContain(text.toLowerCase());
      }
      expect((globalThis as { __nightfirePwned?: boolean }).__nightfirePwned).toBeUndefined();
    });
  }
});

// Outputs recorded with isomorphic-dompurify 3.23 / DOMPurify 3.4.14.
describe(`sanitizer golden output (${runtime})`, () => {
  for (const [index, fixture] of golden.entries()) {
    it(`preserves ${fixture.path} output for case ${index + 1}`, () => {
      expect(sanitizeHtml(fixture.input)).toBe(fixture.expected);
    });
  }
});
