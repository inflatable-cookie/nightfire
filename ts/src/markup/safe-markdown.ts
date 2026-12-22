import { marked } from "marked";

import { sanitizeHtml } from "../html.js";

/**
 * The legacy editor preview parses Markdown and sanitizes it before insertion.
 *
 * Blank input yields an empty string. The result is sanitized and safe for
 * Svelte `{@html}`.
 */
export function renderSafeMarkdownHtml(markdown: string | null | undefined): string {
  const source = typeof markdown === "string" ? markdown : "";
  if (source.trim().length === 0) {
    return "";
  }
  return sanitizeHtml(marked.parse(source, { async: false }));
}
