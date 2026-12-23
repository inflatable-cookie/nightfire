export type Video = {
  provider: "youtube" | "vimeo" | "audioboom";
  video_id: string;
  start?: number;
  hash?: string;
  no_cookie?: true;
};

/**
 * Reads the address of a video, or of the frame in pasted embed code. Null for an
 * address that is not one of the three providers'.
 */
export function readVideo(pasted: string): Video | null {
  const frame = /<iframe[^>]*\ssrc=["']([^"']+)["']/i.exec(pasted)?.[1];
  const written = (frame ?? pasted).trim().replaceAll("&amp;", "&");
  let url: URL;
  try {
    url = new URL(written.startsWith("//") ? `https:${written}` : written);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music|player|embeds)\./, "");
  const steps = url.pathname.split("/").filter((step) => step !== "");
  switch (host) {
    case "youtube.com":
    case "youtube-nocookie.com":
    case "youtu.be":
      return youtube(url, host, steps);
    case "vimeo.com": {
      const at = steps.findIndex((step) => /^\d+$/.test(step));
      const id = steps[at];
      const hash = url.searchParams.get("h") ?? steps[at + 1];
      const start = seconds(/t=([^&]+)/.exec(url.hash)?.[1]);
      return id === undefined
        ? null
        : {
            provider: "vimeo",
            video_id: id,
            ...(start ? { start } : {}),
            ...(hash && /^[A-Za-z0-9]+$/.test(hash) ? { hash } : {})
          };
    }
    case "audioboom.com": {
      const id = /^\d+/.exec(steps[steps.indexOf("posts") + 1] ?? "")?.[0];
      return steps.includes("posts") && id ? { provider: "audioboom", video_id: id } : null;
    }
    default:
      return null;
  }
}

function youtube(url: URL, host: string, steps: ReadonlyArray<string>): Video | null {
  const [first, second] = steps;
  const id =
    host === "youtu.be"
      ? first
      : ["embed", "shorts", "live", "v"].includes(first ?? "")
        ? second
        : url.searchParams.get("v");
  const start = seconds(url.searchParams.get("t") ?? url.searchParams.get("start"));
  return id && /^[\w-]+$/.test(id)
    ? {
        provider: "youtube",
        video_id: id,
        ...(start ? { start } : {}),
        ...(host === "youtube-nocookie.com" ? { no_cookie: true as const } : {})
      }
    : null;
}

/** `90`, `90s` or `1h2m3s`. */
function seconds(written: string | null | undefined): number {
  const [, hours, minutes, rest] = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(written ?? "") ?? [];
  return Number(hours ?? 0) * 3600 + Number(minutes ?? 0) * 60 + Number(rest ?? 0);
}
