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

// Embed hosts confirmed against Poodle 0.4.4, 0.5.0, 0.6.1 and 0.6.2. YouTube's
// parser recognises `youtube.com`; its renderer builds `www.youtube.com` and
// its preview builds `www.youtube-nocookie.com`. Vimeo and Audioboom each have
// one embed host. The list lives only here.
const EMBED_HOSTS: Record<string, ReadonlyArray<string>> = {
  youtube: ["www.youtube.com", "youtube.com", "www.youtube-nocookie.com", "youtube-nocookie.com"],
  vimeo: ["player.vimeo.com"],
  audioboom: ["embeds.audioboom.com"]
};

// Page-link hosts confirmed against Poodle 0.6.2. Unlike embed addresses, a
// page link never supplies the frame's host, path or arbitrary parameters: it
// only supplies a validated start time or Vimeo unlisted hash.
const YOUTUBE_MAIN_PAGE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com"
]);
const YOUTUBE_SHORT_PAGE_HOSTS = new Set(["youtu.be", "www.youtu.be"]);
const VIMEO_PAGE_HOSTS = new Set(["vimeo.com", "www.vimeo.com", "m.vimeo.com"]);

const MAX_TIME_SECONDS = 0xff_ff_ff_ff;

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
    const key = entity.toLowerCase();
    return Object.hasOwn(ATTRIBUTE_ENTITIES, key) ? (ATTRIBUTE_ENTITIES[key] ?? match) : match;
  });
}

function getSingleParam(params: URLSearchParams, name: string): string | null {
  const values = params.getAll(name);
  return values.length === 1 ? (values[0] ?? null) : null;
}

function parseUnsignedIntegerSeconds(value: string): number | null {
  if (!/^[0-9]+$/.test(value)) {
    return null;
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > MAX_TIME_SECONDS) {
    return null;
  }
  return parsed;
}

function parseDurationSeconds(value: string): number | null {
  if (!value) {
    return null;
  }
  if (/^[0-9]+$/.test(value)) {
    return parseUnsignedIntegerSeconds(value);
  }
  const match = /^(?:([0-9]+)h)?(?:([0-9]+)m)?(?:([0-9]+)s)?$/i.exec(value);
  if (!match || (!match[1] && !match[2] && !match[3])) {
    return null;
  }
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = match[2] ? Number(match[2]) : 0;
  const seconds = match[3] ? Number(match[3]) : 0;
  const total = hours * 3600 + minutes * 60 + seconds;
  if (!Number.isSafeInteger(total) || total < 0 || total > MAX_TIME_SECONDS) {
    return null;
  }
  return total;
}

type ParsedStartTime =
  | { state: "absent" }
  | { state: "valid"; seconds: number }
  | { state: "invalid" };

function parseRawPageLink(decoded: string): { authority: string; path: string } | null {
  const match = /^https:\/\/([^/?#\\]+)(\/[^?#\\]*)(?:[?#]|$)/.exec(decoded);
  if (!match?.[1] || !match[2]) {
    return null;
  }
  const authority = match[1];
  const path = match[2];
  // Reject any userinfo (including empty `@`) or explicit port (including `:443`).
  if (authority.includes("@") || authority.includes(":")) {
    return null;
  }
  return { authority, path };
}

function extractYoutubeStartSeconds(params: URLSearchParams): number | null {
  let startSeconds: number | null = null;
  if (params.has("start")) {
    const startParam = getSingleParam(params, "start");
    startSeconds = startParam === null ? null : parseUnsignedIntegerSeconds(startParam);
    if (startSeconds === null) {
      return null;
    }
  }
  let timeSeconds: number | null = null;
  if (params.has("t")) {
    const timeParam = getSingleParam(params, "t");
    timeSeconds = timeParam === null ? null : parseDurationSeconds(timeParam);
    if (timeSeconds === null) {
      return null;
    }
  }
  return startSeconds ?? timeSeconds;
}

function isVimeoHash(value: string): boolean {
  return /^[0-9A-Za-z]{1,64}$/.test(value);
}

function extractVimeoStartTime(url: URL): ParsedStartTime {
  if (!url.hash.startsWith("#")) {
    return { state: "absent" };
  }
  const fragment = url.hash.slice(1);
  if (!fragment.startsWith("t=") && !fragment.startsWith("T=")) {
    return { state: "absent" };
  }
  const seconds = parseDurationSeconds(fragment.slice(2));
  return seconds === null ? { state: "invalid" } : { state: "valid", seconds };
}

function youtubePageFrameUrl(id: string, url: URL): string | null {
  const pathId = encodeURIComponent(id);
  const isWatch = YOUTUBE_MAIN_PAGE_HOSTS.has(url.host) && url.pathname === "/watch";
  const isShort = YOUTUBE_SHORT_PAGE_HOSTS.has(url.host) && url.pathname === `/${pathId}`;
  if (isWatch) {
    if (getSingleParam(url.searchParams, "v") !== id) {
      return null;
    }
  } else if (!isShort) {
    return null;
  }

  const startSeconds = extractYoutubeStartSeconds(url.searchParams);
  const base = `https://www.youtube.com/embed/${pathId}`;
  return startSeconds === null ? base : `${base}?start=${startSeconds}`;
}

function vimeoPageFrameUrl(id: string, url: URL): string | null {
  if (!VIMEO_PAGE_HOSTS.has(url.host) || !/^[0-9]+$/.test(id)) {
    return null;
  }
  const pathId = encodeURIComponent(id);
  const segments = url.pathname.split("/");
  let pathHash: string | null;
  if (segments.length === 2 && segments[0] === "" && segments[1] === pathId) {
    pathHash = null;
  } else if (
    segments.length === 3 &&
    segments[0] === "" &&
    segments[1] === pathId &&
    segments[2] !== undefined &&
    isVimeoHash(segments[2])
  ) {
    pathHash = segments[2];
  } else {
    return null;
  }

  let hash: string | null = pathHash;
  if (url.searchParams.has("h")) {
    const queryHash = getSingleParam(url.searchParams, "h");
    if (queryHash === null || !isVimeoHash(queryHash)) {
      return null;
    }
    if (pathHash !== null && pathHash !== queryHash) {
      return null;
    }
    hash = queryHash;
  }

  const startTime = extractVimeoStartTime(url);
  if (startTime.state === "invalid") {
    return null;
  }
  const base = `https://player.vimeo.com/video/${pathId}`;
  const withHash = hash ? `${base}?h=${hash}` : base;
  return startTime.state === "valid" ? `${withHash}#t=${startTime.seconds}s` : withHash;
}

// A stored `originalUrl` is usable only as an https address with no credentials
// or port, matching either that provider's embed host and path or a recognised
// page link for the same stored id. Page links validate authority and path
// before URL normalization, rebuild Nightfire's frame, and carry over only a
// validated start time or Vimeo hash.
function providerFrameUrl(
  provider: string,
  id: string,
  originalUrl: string | undefined
): string | null {
  if (!originalUrl) {
    return null;
  }
  const decoded = decodeAttributeEntities(originalUrl);
  let url: URL;
  try {
    url = new URL(decoded);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "") {
    return null;
  }
  if (
    EMBED_HOSTS[provider]?.includes(url.host) &&
    isProviderEmbedPath(provider, url.pathname, id)
  ) {
    return url.href;
  }
  const rawPage = parseRawPageLink(decoded);
  if (!rawPage || rawPage.authority !== url.host || rawPage.path !== url.pathname) {
    return null;
  }
  switch (provider) {
    case "youtube":
      return youtubePageFrameUrl(id, url);
    case "vimeo":
      return vimeoPageFrameUrl(id, url);
    default:
      return null;
  }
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
