// Video embed markup. Derived from Poodle 0.4.4 `renderEmbed` from
// `packages/core/src/embed-input.ts`; differences are recorded in PROVENANCE.md.
//
// The stored shape is still Poodle's `ParsedEmbed`. Provider detection stays
// in the editor; this module only turns an already-parsed embed into iframe
// markup and re-checks a stored `originalUrl` before using it.
//
// A stored provider string is not proof of the host. Known providers always
// get Nightfire's own iframe: a stored `originalUrl` only supplies its address
// when it passes that provider's host and path allow-list below. Generic and
// unknown providers keep the pasted markup path.

export type RenderableEmbed = {
  provider: string;
  id: string;
  originalUrl?: string;
  originalEmbed?: string;
};

// Embed hosts confirmed against Poodle 0.4.4, 0.5.0 and 0.6.1. YouTube's
// parser recognises `youtube.com`; its renderer builds `www.youtube.com` and
// its preview builds `www.youtube-nocookie.com`. Vimeo and Audioboom each have
// one embed host. The list lives only here.
const EMBED_HOSTS: Record<string, ReadonlyArray<string>> = {
  youtube: ["www.youtube.com", "youtube.com", "www.youtube-nocookie.com", "youtube-nocookie.com"],
  vimeo: ["player.vimeo.com"],
  audioboom: ["embeds.audioboom.com"]
};

function isProviderEmbedPath(provider: string, pathname: string, id: string): boolean {
  const pathId = encodeURIComponent(id);
  switch (provider) {
    case "youtube":
      return pathname === `/embed/${pathId}`;
    case "vimeo":
      return pathname === `/video/${pathId}`;
    case "audioboom":
      return pathname === `/posts/${pathId}/embed/v5`;
    default:
      return false;
  }
}

const ATTRIBUTE_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'"
};

// Poodle copies a pasted iframe's `src` attribute as source text, so a stored
// `originalUrl` can carry HTML entities such as `&amp;`. Decode them once before
// parsing, matching what the browser would have given the pasted frame.
function decodeAttributeEntities(value: string): string {
  return value.replaceAll(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity.startsWith("#")) {
      const hexadecimal = entity[1] === "x" || entity[1] === "X";
      const code = Number.parseInt(entity.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
      if (
        !Number.isFinite(code) ||
        code <= 0 ||
        code > 0x10_ff_ff ||
        (code >= 0xd8_00 && code <= 0xdf_ff)
      ) {
        return match;
      }
      return String.fromCodePoint(code);
    }
    return ATTRIBUTE_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

// A stored `originalUrl` is usable only as an https address with no credentials
// or port, on that provider's embed host and path. Anything else, including
// older Poodle's whole-markup and watch URLs, falls back to the id-built frame.
function providerFrameUrl(
  provider: string,
  id: string,
  originalUrl: string | undefined
): string | null {
  if (!originalUrl) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(decodeAttributeEntities(originalUrl));
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "") {
    return null;
  }
  if (!EMBED_HOSTS[provider]?.includes(url.host)) {
    return null;
  }
  if (!isProviderEmbedPath(provider, url.pathname, id)) {
    return null;
  }
  return url.href;
}

function escapeAttribute(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function frame(src: string, allowFullscreen: boolean): string {
  const attributes = allowFullscreen ? ' loading="lazy" allowfullscreen' : ' loading="lazy"';
  return `<iframe src="${escapeAttribute(src)}"${attributes}></iframe>`;
}

/**
 * Turn a stored embed into iframe markup. Known providers always build
 * Nightfire's frame and ignore `originalEmbed`; their `originalUrl` is used
 * only when its host and path are on that provider's allow-list. Generic and
 * unknown providers keep the pasted `originalEmbed`; otherwise they yield null
 * and the renderer stays inert.
 *
 * The id is a path segment of the provider URL, so it is percent-encoded. A
 * crafted id cannot end the `src` value or add attributes to the iframe.
 */
export function renderEmbed(
  embed: Pick<RenderableEmbed, "provider" | "id" | "originalUrl" | "originalEmbed">
): string | null {
  switch (embed.provider) {
    case "youtube": {
      const src =
        providerFrameUrl("youtube", embed.id, embed.originalUrl) ??
        `https://www.youtube.com/embed/${encodeURIComponent(embed.id)}`;
      return frame(src, true);
    }
    case "vimeo": {
      const src =
        providerFrameUrl("vimeo", embed.id, embed.originalUrl) ??
        `https://player.vimeo.com/video/${encodeURIComponent(embed.id)}`;
      return frame(src, true);
    }
    case "audioboom": {
      const src =
        providerFrameUrl("audioboom", embed.id, embed.originalUrl) ??
        `https://embeds.audioboom.com/posts/${encodeURIComponent(embed.id)}/embed/v5`;
      return frame(src, false);
    }
    default:
      return embed.originalEmbed ? embed.originalEmbed : null;
  }
}
