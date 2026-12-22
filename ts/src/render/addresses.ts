import type { RendererMedia } from "./types";

function cleanAddress(address: string): boolean {
  return !/[\s\p{Cc}]/u.test(address);
}

export function resolveMedia(media: RendererMedia | undefined, id: string) {
  try {
    const resolved = media?.resolve(id);
    // Resolve against a fixed web base to check relative paths in SSR too.
    if (
      resolved &&
      typeof resolved.url === "string" &&
      resolved.url &&
      cleanAddress(resolved.url)
    ) {
      const url = new URL(resolved.url, "https://nightfire.invalid/");
      if (["https:", "http:", "blob:"].includes(url.protocol)) {
        return resolved;
      }
    }
  } catch {
    // A missing or failed resolution leaves the author's text visible.
  }
  return undefined;
}

export function linkAddress(address: string, media?: RendererMedia): string | undefined {
  if (!cleanAddress(address)) {
    return;
  }
  if (/^media:[a-zA-Z0-9._-]{1,128}$/.test(address)) {
    return resolveMedia(media, address.slice(6))?.url;
  }
  if (/^(?:\/(?![/\\])|#[a-z0-9][a-z0-9_-]{0,63}$|(?:mailto|tel):.+)/.test(address)) {
    return address;
  }
  if (/^https?:\/\/[^/\\?#:@]/.test(address) && URL.canParse(address)) {
    return address;
  }
}

export function plainText(text: string): string {
  return text.replaceAll(/\r\n?|\n/g, " ");
}
