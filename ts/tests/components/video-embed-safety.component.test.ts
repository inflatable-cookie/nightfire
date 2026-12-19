import { describe, expect, it } from "bun:test";
import { render } from "../render";

import "../../src/render-registrations";
import { getBlockRenderer } from "../../src/render-registry";

const VideoRenderer = getBlockRenderer(undefined, "video") as any;

const PASTED_FRAME = '<iframe src="https://example.com/e"></iframe>';

function videoBlock(embed: Record<string, unknown>, title?: string, caption?: string) {
  return {
    type: "video",
    version: "initial",
    data: {
      embed,
      ...(title === undefined ? {} : { title }),
      ...(caption === undefined ? {} : { caption })
    }
  };
}

describe("nightfire/video embed safety", () => {
  it("writes a block title containing $& literally into the frame's title", () => {
    const view = render(VideoRenderer, {
      block: videoBlock(
        { provider: "generic", id: "x", originalEmbed: PASTED_FRAME },
        "Dinner $& $1 $$"
      )
    });
    const frame = view.container.querySelector("iframe")!;
    expect(frame.getAttribute("title")).toBe("Dinner $& $1 $$");
  });

  it("escapes ampersands and quotes in the title", () => {
    const view = render(VideoRenderer, {
      block: videoBlock(
        { provider: "generic", id: "x", originalEmbed: PASTED_FRAME },
        'Tom & "Jerry"'
      )
    });
    expect(view.container.querySelector("iframe")!.getAttribute("title")).toBe('Tom & "Jerry"');
  });

  it("keeps a pasted frame's own title rather than adding a second title attribute", () => {
    const view = render(VideoRenderer, {
      block: videoBlock(
        {
          provider: "generic",
          id: "x",
          originalEmbed: '<iframe src="https://example.com/e" title="Pasted"></iframe>'
        },
        "Block title"
      )
    });
    const frame = view.container.querySelector("iframe")!;
    expect(frame.getAttribute("title")).toBe("Pasted");
    expect(view.container.innerHTML.match(/\stitle=/g)).toHaveLength(1);
  });

  it("renders a whitespace-only originalEmbed inert, not ready", () => {
    const view = render(VideoRenderer, {
      block: videoBlock({ provider: "generic", id: "x", originalEmbed: "   " })
    });
    const root = view.container.querySelector('[data-nightfire-block="video"]')!;
    expect(root.getAttribute("data-embed-state")).toBe("inert");
    expect(root.querySelector("iframe")).toBeNull();
  });

  it("renders an originalEmbed the sanitizer strips to nothing inert", () => {
    const view = render(VideoRenderer, {
      block: videoBlock({
        provider: "generic",
        id: "x",
        originalEmbed: "<script>globalThis.__pwned = true</script>"
      })
    });
    const root = view.container.querySelector('[data-nightfire-block="video"]')!;
    expect(root.getAttribute("data-embed-state")).toBe("inert");
    expect(root.querySelector("script")).toBeNull();
  });

  it("builds a known provider frame from its validated originalUrl and ignores hostile markup", () => {
    const view = render(VideoRenderer, {
      block: videoBlock(
        {
          provider: "youtube",
          id: "dQw4w9WgXcQ",
          originalUrl: "https://www.youtube.com/embed/dQw4w9WgXcQ?start=42",
          originalEmbed: '<iframe src="https://evil.invalid/e"></iframe><script>evil()</script>'
        },
        "Block title",
        "Kept caption"
      )
    });
    const root = view.container.querySelector('[data-nightfire-block="video"]')!;
    expect(root.getAttribute("data-embed-state")).toBe("ready");
    const frame = root.querySelector("iframe")!;
    expect(frame.getAttribute("src")).toBe("https://www.youtube.com/embed/dQw4w9WgXcQ?start=42");
    expect(frame.getAttribute("title")).toBe("Block title");
    expect(view.container.querySelector("script")).toBeNull();
    expect(root.querySelector("[data-video-caption]")!.textContent).toBe("Kept caption");
  });

  it("falls back to the id-built frame when a known provider's originalUrl is a lookalike", () => {
    const view = render(VideoRenderer, {
      block: videoBlock({
        provider: "vimeo",
        id: "123456",
        originalUrl: "https://player.vimeo.com@evil.invalid/video/123456?h=abc123def",
        originalEmbed: '<iframe src="https://evil.invalid/e"></iframe>'
      })
    });
    const frame = view.container.querySelector("iframe")!;
    expect(frame.getAttribute("src")).toBe("https://player.vimeo.com/video/123456");
    expect(view.container.innerHTML).not.toContain("evil.invalid");
  });

  it("preserves query parameters from Poodle 0.6.1 entity-encoded stored frames", () => {
    const stored: Array<{
      embed: Record<string, unknown>;
      host: string;
      params: Record<string, string>;
    }> = [
      {
        embed: {
          provider: "youtube",
          id: "dQw4w9WgXcQ",
          originalUrl: "https://www.youtube.com/embed/dQw4w9WgXcQ?si=Ab12&amp;start=42",
          originalEmbed:
            '<iframe width="560" height="315" src="https://www.youtube.com/embed/dQw4w9WgXcQ?si=Ab12&amp;start=42" allowfullscreen></iframe>',
          width: 560,
          height: 315,
          embedType: "generic"
        },
        host: "www.youtube.com",
        params: { si: "Ab12", start: "42" }
      },
      {
        embed: {
          provider: "vimeo",
          id: "123456",
          originalUrl: "https://player.vimeo.com/video/123456?badge=0&amp;h=abc123def",
          originalEmbed:
            '<iframe src="https://player.vimeo.com/video/123456?badge=0&amp;h=abc123def" width="640" height="360"></iframe>',
          width: 640,
          height: 360,
          embedType: "video"
        },
        host: "player.vimeo.com",
        params: { badge: "0", h: "abc123def" }
      }
    ];
    for (const { embed, host, params } of stored) {
      const view = render(VideoRenderer, { block: videoBlock(embed) });
      const frame = view.container.querySelector("iframe")!;
      const src = new URL(frame.getAttribute("src")!);
      expect(src.protocol).toBe("https:");
      expect(src.host).toBe(host);
      expect(Object.fromEntries(src.searchParams)).toEqual(params);
    }
  });

  it("keeps validated start times and Vimeo hashes from pasted page links", () => {
    const cases: Array<{
      embed: Record<string, unknown>;
      host: string;
      pathname: string;
      params: Record<string, string>;
      hash: string;
    }> = [
      {
        embed: {
          provider: "youtube",
          id: "dQw4w9WgXcQ",
          originalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m5s&list=PL123"
        },
        host: "www.youtube.com",
        pathname: "/embed/dQw4w9WgXcQ",
        params: { start: "65" },
        hash: ""
      },
      {
        embed: {
          provider: "youtube",
          id: "dQw4w9WgXcQ",
          originalUrl: "https://youtu.be/dQw4w9WgXcQ?t=42"
        },
        host: "www.youtube.com",
        pathname: "/embed/dQw4w9WgXcQ",
        params: { start: "42" },
        hash: ""
      },
      {
        embed: {
          provider: "vimeo",
          id: "123456",
          originalUrl: "https://vimeo.com/123456/abc123def?autoplay=1"
        },
        host: "player.vimeo.com",
        pathname: "/video/123456",
        params: { h: "abc123def" },
        hash: ""
      },
      {
        embed: {
          provider: "vimeo",
          id: "123456",
          originalUrl: "https://vimeo.com/123456?h=abc123def#t=30s"
        },
        host: "player.vimeo.com",
        pathname: "/video/123456",
        params: { h: "abc123def" },
        hash: "#t=30s"
      }
    ];
    for (const { embed, host, pathname, params, hash } of cases) {
      const view = render(VideoRenderer, { block: videoBlock(embed) });
      const frame = view.container.querySelector("iframe")!;
      const src = new URL(frame.getAttribute("src")!);
      expect(src.protocol).toBe("https:");
      expect(src.host).toBe(host);
      expect(src.pathname).toBe(pathname);
      expect(Object.fromEntries(src.searchParams)).toEqual(params);
      expect(src.hash).toBe(hash);
    }
  });

  it("renders a provider embed ready, with its id encoded in the src", () => {
    const view = render(VideoRenderer, {
      block: videoBlock({ provider: "youtube", id: 'a" onload="x' })
    });
    const root = view.container.querySelector('[data-nightfire-block="video"]')!;
    expect(root.getAttribute("data-embed-state")).toBe("ready");
    const frame = root.querySelector("iframe")!;
    expect(frame.getAttribute("src")).toBe("https://www.youtube.com/embed/a%22%20onload%3D%22x");
    expect(frame.hasAttribute("onload")).toBe(false);
  });
});
