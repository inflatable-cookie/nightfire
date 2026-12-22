import DOMPurify from "isomorphic-dompurify";

const SAFE_TEXT_FALLBACK = "";

function toInput(value: string | null | undefined): string {
  return typeof value === "string" ? value : SAFE_TEXT_FALLBACK;
}

export function sanitizeHtml(html: string | null | undefined): string {
  return DOMPurify.sanitize(toInput(html), {
    USE_PROFILES: { html: true }
  });
}
