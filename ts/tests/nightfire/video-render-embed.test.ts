import { describe, expect, it } from "bun:test";
import { renderEmbed } from "../../src/video/render-embed";

type ProviderCase = {
  provider: "youtube" | "vimeo" | "audioboom";
  id: string;
  host: string;
  path: string;
  built: string;
  watch: string;
};

function iframeSrc(html: string | null): URL {
  expect(html).not.toBeNull();
  const match = /<iframe src="([^"]+)"/.exec(html ?? "");
  expect(match?.[1]).toBeDefined();
  return new URL((match?.[1] ?? "").replaceAll("&amp;", "&"));
}

const PROVIDERS: Array<ProviderCase> = [
  {
    provider: "youtube",
    id: "dQw4w9WgXcQ",
    host: "www.youtube.com",
    path: "/embed/dQw4w9WgXcQ",
    built:
      '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" loading="lazy" allowfullscreen></iframe>',
    watch: "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
  },
  {
    provider: "vimeo",
    id: "123456",
    host: "player.vimeo.com",
    path: "/video/123456",
    built:
      '<iframe src="https://player.vimeo.com/video/123456" loading="lazy" allowfullscreen></iframe>',
    watch: "https://vimeo.com/123456"
  },
  {
    provider: "audioboom",
    id: "99",
    host: "embeds.audioboom.com",
    path: "/posts/99/embed/v5",
    built: '<iframe src="https://embeds.audioboom.com/posts/99/embed/v5" loading="lazy"></iframe>',
    watch: "https://audioboom.com/posts/99"
  }
];

describe("nightfire/video renderEmbed", () => {
  it("returns originalEmbed when present for generic and unknown providers", () => {
    expect(
      renderEmbed({
        provider: "generic",
        id: "x",
        originalEmbed: '<iframe src="https://example.com/e"></iframe>'
      })
    ).toBe('<iframe src="https://example.com/e"></iframe>');
    expect(
      renderEmbed({
        provider: "unknown",
        id: "x",
        originalEmbed: '<iframe src="https://example.com/e"></iframe>'
      })
    ).toBe('<iframe src="https://example.com/e"></iframe>');
  });

  it("renders the provider allow-list", () => {
    for (const provider of PROVIDERS) {
      expect(renderEmbed({ provider: provider.provider, id: provider.id })).toBe(provider.built);
    }
  });

  it("percent-encodes the id so it cannot end the src or add an attribute", () => {
    const html = renderEmbed({
      provider: "youtube",
      id: 'x" onload="alert(1)'
    });
    expect(html).toBe(
      '<iframe src="https://www.youtube.com/embed/x%22%20onload%3D%22alert(1)" loading="lazy" allowfullscreen></iframe>'
    );
    expect(html).not.toContain('onload="');
  });

  it("encodes every provider's id, and leaves a plain id unchanged", () => {
    expect(renderEmbed({ provider: "vimeo", id: "a/b?c#d" })).toContain(
      "https://player.vimeo.com/video/a%2Fb%3Fc%23d"
    );
    expect(renderEmbed({ provider: "audioboom", id: "9 9" })).toContain(
      "https://embeds.audioboom.com/posts/9%209/embed/v5"
    );
    expect(renderEmbed({ provider: "youtube", id: "dQw4w9WgXcQ" })).toContain("/embed/dQw4w9WgXcQ");
  });

  it("returns null for an unknown provider without pasted markup", () => {
    expect(renderEmbed({ provider: "generic", id: "https://example.com/foo" })).toBeNull();
  });
  it("keeps generic and unknown providers unchanged even with a lone-surrogate id", () => {
    const markup = '<iframe src="https://example.com/e"></iframe>';
    expect(renderEmbed({ provider: "generic", id: "\ud800", originalEmbed: markup })).toBe(markup);
    expect(renderEmbed({ provider: "unknown", id: "\ud800", originalEmbed: markup })).toBe(markup);
  });

  it("ignores originalEmbed for known providers and builds the frame from the id", () => {
    for (const provider of PROVIDERS) {
      expect(
        renderEmbed({
          provider: provider.provider,
          id: provider.id,
          originalEmbed: `<iframe src="https://${provider.host}${provider.path}"></iframe>`
        })
      ).toBe(provider.built);
    }
  });

  it("rejects every lookalike originalUrl and renders only the id-built provider frame", () => {
    for (const provider of PROVIDERS) {
      const { host, id, path } = provider;
      const otherIdPath = path.replace(id, "other");
      const lookalikes = [
        // Provider URL in another host's query, path, or credentials.
        `https://evil.invalid/?u=https://${host}${path}`,
        `https://evil.invalid/https://${host}${path}`,
        `https://${host}@evil.invalid${path}`,
        `https://user:pass@${host}${path}`,
        // Host suffix, protocol, scheme and protocol-relative lookalikes.
        `https://${host}.example.invalid${path}`,
        `http://${host}${path}`,
        "javascript:alert(1)",
        `//${host}${path}`,
        `https://${host}:8443${path}`,
        // Same host, but not this provider's embed path for the stored id.
        provider.watch,
        `https://${host}${otherIdPath}`,
        `https://${host}${path}/extra`,
        `https://${host}/not-embed/${id}`
      ];
      for (const originalUrl of lookalikes) {
        expect(
          renderEmbed({ provider: provider.provider, id, originalUrl }),
          `${provider.provider}: ${originalUrl}`
        ).toBe(provider.built);
      }
    }
  });

  it("ignores data-src, srcdoc and sibling markup in a known provider's originalEmbed", () => {
    for (const provider of PROVIDERS) {
      const { host, path } = provider;
      const hostile = [
        `<iframe data-src="https://${host}${path}" src="https://evil.invalid/e"></iframe>`,
        `<iframe data-src="https://${host}${path}"></iframe>`,
        '<iframe srcdoc="<script>alert(1)</script>" src="https://evil.invalid/e"></iframe>',
        `<iframe src="https://${host}${path}"></iframe><iframe src="https://evil.invalid/extra"></iframe>`
      ];
      for (const originalEmbed of hostile) {
        expect(
          renderEmbed({
            provider: provider.provider,
            id: provider.id,
            originalEmbed,
            originalUrl: "https://evil.invalid/?u=https://www.youtube.com/embed/x"
          }),
          `${provider.provider}: ${originalEmbed}`
        ).toBe(provider.built);
      }
    }
  });

  it("keeps a valid provider originalUrl, including start time, Vimeo h hash and escaping", () => {
    expect(
      renderEmbed({
        provider: "youtube",
        id: "dQw4w9WgXcQ",
        originalUrl: "https://www.youtube.com/embed/dQw4w9WgXcQ?start=42"
      })
    ).toBe(
      '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ?start=42" loading="lazy" allowfullscreen></iframe>'
    );
    expect(
      renderEmbed({
        provider: "youtube",
        id: "dQw4w9WgXcQ",
        originalUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=42&rel=0"
      })
    ).toBe(
      '<iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=42&amp;rel=0" loading="lazy" allowfullscreen></iframe>'
    );
    expect(
      renderEmbed({
        provider: "vimeo",
        id: "123456",
        originalUrl: "https://player.vimeo.com/video/123456?h=abc123def"
      })
    ).toBe(
      '<iframe src="https://player.vimeo.com/video/123456?h=abc123def" loading="lazy" allowfullscreen></iframe>'
    );
    expect(
      renderEmbed({
        provider: "audioboom",
        id: "99",
        originalUrl: "https://embeds.audioboom.com/posts/99/embed/v5?theme=light"
      })
    ).toBe(
      '<iframe src="https://embeds.audioboom.com/posts/99/embed/v5?theme=light" loading="lazy"></iframe>'
    );
  });

  it("decodes entity-encoded originalUrl queries before validating and escapes them once", () => {
    const youtube = renderEmbed({
      provider: "youtube",
      id: "dQw4w9WgXcQ",
      originalUrl: "https://www.youtube.com/embed/dQw4w9WgXcQ?si=Ab12&amp;start=42"
    });
    expect(youtube).toBe(
      '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ?si=Ab12&amp;start=42" loading="lazy" allowfullscreen></iframe>'
    );
    expect(youtube).not.toContain("&amp;amp;");
    const vimeo = renderEmbed({
      provider: "vimeo",
      id: "123456",
      originalUrl: "https://player.vimeo.com/video/123456?badge=0&amp;h=abc123def"
    });
    expect(vimeo).toBe(
      '<iframe src="https://player.vimeo.com/video/123456?badge=0&amp;h=abc123def" loading="lazy" allowfullscreen></iframe>'
    );
    expect(vimeo).not.toContain("&amp;amp;");
  });

  it("renders the provider's frame from Poodle 0.6.1 entity-encoded stored frames", () => {
    const storedFrames = [
      {
        stored: {
          provider: "youtube",
          id: "dQw4w9WgXcQ",
          originalUrl: "https://www.youtube.com/embed/dQw4w9WgXcQ?si=Ab12&amp;start=42",
          originalEmbed:
            '<iframe width="560" height="315" src="https://www.youtube.com/embed/dQw4w9WgXcQ?si=Ab12&amp;start=42" allowfullscreen></iframe>',
          width: 560,
          height: 315,
          embedType: "generic"
        },
        src: "https://www.youtube.com/embed/dQw4w9WgXcQ?si=Ab12&amp;start=42"
      },
      {
        stored: {
          provider: "vimeo",
          id: "123456",
          originalUrl: "https://player.vimeo.com/video/123456?badge=0&amp;h=abc123def",
          originalEmbed:
            '<iframe src="https://player.vimeo.com/video/123456?badge=0&amp;h=abc123def" width="640" height="360"></iframe>',
          width: 640,
          height: 360,
          embedType: "video"
        },
        src: "https://player.vimeo.com/video/123456?badge=0&amp;h=abc123def"
      }
    ];
    for (const { stored, src } of storedFrames) {
      const html = renderEmbed(stored);
      expect(html).toContain(`iframe src="${src}"`);
      expect(html).not.toContain("&amp;amp;");
    }
  });

  it("accepts every confirmed YouTube embed host, bare and www", () => {
    for (const host of [
      "www.youtube.com",
      "youtube.com",
      "www.youtube-nocookie.com",
      "youtube-nocookie.com"
    ]) {
      expect(
        renderEmbed({
          provider: "youtube",
          id: "dQw4w9WgXcQ",
          originalUrl: `https://${host}/embed/dQw4w9WgXcQ?start=7`
        })
      ).toBe(
        `<iframe src="https://${host}/embed/dQw4w9WgXcQ?start=7" loading="lazy" allowfullscreen></iframe>`
      );
    }
  });

  // Stored values below are copied from running detectParsedEmbed in each
  // @inflatable-cookie/poodle-core release on the same three pasted frames:
  //   youtube:   <iframe width="560" height="315"
  //              src="https://www.youtube.com/embed/dQw4w9WgXcQ?start=42"
  //              allowfullscreen></iframe>
  //   vimeo:     <iframe src="https://player.vimeo.com/video/123456?h=abc123def"
  //              width="640" height="360"></iframe>
  //   audioboom: <iframe width="400" height="120"
  //              src="https://embeds.audioboom.com/posts/99/embed/v5"></iframe>
  const poodleStored: Array<{
    version: string;
    frames: Array<{ name: string; stored: Record<string, unknown>; src: string }>;
  }> = [
    {
      version: "0.4.4",
      frames: [
        {
          name: "youtube",
          stored: {
            provider: "youtube",
            id: "dQw4w9WgXcQ",
            originalUrl:
              '<iframe width="560" height="315" src="https://www.youtube.com/embed/dQw4w9WgXcQ?start=42" allowfullscreen></iframe>'
          },
          src: "https://www.youtube.com/embed/dQw4w9WgXcQ"
        },
        {
          name: "vimeo",
          stored: {
            provider: "generic",
            id: "https://player.vimeo.com/video/123456?h=abc123def",
            originalUrl: "https://player.vimeo.com/video/123456?h=abc123def",
            originalEmbed:
              '<iframe src="https://player.vimeo.com/video/123456?h=abc123def" width="640" height="360"></iframe>',
            width: 640,
            height: 360,
            embedType: "generic"
          },
          src: "https://player.vimeo.com/video/123456?h=abc123def"
        },
        {
          name: "audioboom",
          stored: {
            provider: "audioboom",
            id: "99",
            originalUrl:
              '<iframe width="400" height="120" src="https://embeds.audioboom.com/posts/99/embed/v5"></iframe>',
            embedType: "audio"
          },
          src: "https://embeds.audioboom.com/posts/99/embed/v5"
        }
      ]
    },
    {
      version: "0.5.0",
      frames: [
        {
          name: "youtube",
          stored: {
            provider: "youtube",
            id: "dQw4w9WgXcQ",
            originalUrl:
              '<iframe width="560" height="315" src="https://www.youtube.com/embed/dQw4w9WgXcQ?start=42" allowfullscreen></iframe>'
          },
          src: "https://www.youtube.com/embed/dQw4w9WgXcQ"
        },
        {
          name: "vimeo",
          stored: {
            provider: "generic",
            id: "https://player.vimeo.com/video/123456?h=abc123def",
            originalUrl: "https://player.vimeo.com/video/123456?h=abc123def",
            originalEmbed:
              '<iframe src="https://player.vimeo.com/video/123456?h=abc123def" width="640" height="360"></iframe>',
            width: 640,
            height: 360,
            embedType: "generic"
          },
          src: "https://player.vimeo.com/video/123456?h=abc123def"
        },
        {
          name: "audioboom",
          stored: {
            provider: "audioboom",
            id: "99",
            originalUrl:
              '<iframe width="400" height="120" src="https://embeds.audioboom.com/posts/99/embed/v5"></iframe>',
            embedType: "audio"
          },
          src: "https://embeds.audioboom.com/posts/99/embed/v5"
        }
      ]
    },
    {
      version: "0.6.1",
      frames: [
        {
          name: "youtube",
          stored: {
            provider: "youtube",
            id: "dQw4w9WgXcQ",
            originalUrl: "https://www.youtube.com/embed/dQw4w9WgXcQ?start=42",
            originalEmbed:
              '<iframe width="560" height="315" src="https://www.youtube.com/embed/dQw4w9WgXcQ?start=42" allowfullscreen></iframe>',
            width: 560,
            height: 315,
            embedType: "generic"
          },
          src: "https://www.youtube.com/embed/dQw4w9WgXcQ?start=42"
        },
        {
          name: "vimeo",
          stored: {
            provider: "vimeo",
            id: "123456",
            originalUrl: "https://player.vimeo.com/video/123456?h=abc123def",
            originalEmbed:
              '<iframe src="https://player.vimeo.com/video/123456?h=abc123def" width="640" height="360"></iframe>',
            width: 640,
            height: 360,
            embedType: "video"
          },
          src: "https://player.vimeo.com/video/123456?h=abc123def"
        },
        {
          name: "audioboom",
          stored: {
            provider: "audioboom",
            id: "99",
            originalUrl: "https://embeds.audioboom.com/posts/99/embed/v5",
            originalEmbed:
              '<iframe width="400" height="120" src="https://embeds.audioboom.com/posts/99/embed/v5"></iframe>',
            width: 400,
            height: 120,
            embedType: "audio"
          },
          src: "https://embeds.audioboom.com/posts/99/embed/v5"
        }
      ]
    }
  ];

  it("renders the provider frame for Poodle 0.4.4, 0.5.0 and 0.6.1 stored frames", () => {
    for (const { version, frames } of poodleStored) {
      for (const { name, stored, src } of frames) {
        const html = renderEmbed(stored as unknown as Parameters<typeof renderEmbed>[0]);
        expect(html, `Poodle ${version} ${name}`).toContain(`iframe src="${src}"`);
        expect(html, `Poodle ${version} ${name}`).not.toContain("evil");
        expect(html, `Poodle ${version} ${name}`).not.toContain("<script");
      }
    }
  });

  it("carries validated start times and Vimeo hashes from recognised page links", () => {
    const cases: Array<{
      provider: "youtube" | "vimeo";
      id: string;
      originalUrl: string;
      host: string;
      pathname: string;
      params: Record<string, string>;
      hash: string;
    }> = [
      {
        provider: "youtube",
        id: "dQw4w9WgXcQ",
        originalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
        host: "www.youtube.com",
        pathname: "/embed/dQw4w9WgXcQ",
        params: { start: "42" },
        hash: ""
      },
      {
        provider: "youtube",
        id: "dQw4w9WgXcQ",
        originalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m5s",
        host: "www.youtube.com",
        pathname: "/embed/dQw4w9WgXcQ",
        params: { start: "65" },
        hash: ""
      },
      {
        provider: "youtube",
        id: "dQw4w9WgXcQ",
        originalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s",
        host: "www.youtube.com",
        pathname: "/embed/dQw4w9WgXcQ",
        params: { start: "90" },
        hash: ""
      },
      {
        provider: "youtube",
        id: "dQw4w9WgXcQ",
        originalUrl: "https://youtube.com/watch?v=dQw4w9WgXcQ&t=1H2M3S&list=PL123&autoplay=1#frag",
        host: "www.youtube.com",
        pathname: "/embed/dQw4w9WgXcQ",
        params: { start: "3723" },
        hash: ""
      },
      {
        provider: "youtube",
        id: "dQw4w9WgXcQ",
        originalUrl: "https://m.youtube.com/watch?v=dQw4w9WgXcQ&start=0&rel=0",
        host: "www.youtube.com",
        pathname: "/embed/dQw4w9WgXcQ",
        params: { start: "0" },
        hash: ""
      },
      {
        provider: "youtube",
        id: "dQw4w9WgXcQ",
        originalUrl: "https://music.youtube.com/watch?v=dQw4w9WgXcQ&t=4294967295",
        host: "www.youtube.com",
        pathname: "/embed/dQw4w9WgXcQ",
        params: { start: "4294967295" },
        hash: ""
      },
      {
        provider: "youtube",
        id: "dQw4w9WgXcQ",
        originalUrl: "https://youtu.be/dQw4w9WgXcQ?t=42",
        host: "www.youtube.com",
        pathname: "/embed/dQw4w9WgXcQ",
        params: { start: "42" },
        hash: ""
      },
      {
        provider: "youtube",
        id: "dQw4w9WgXcQ",
        originalUrl: "https://www.youtu.be/dQw4w9WgXcQ?t=1m30s&si=Ab12&autoplay=1",
        host: "www.youtube.com",
        pathname: "/embed/dQw4w9WgXcQ",
        params: { start: "90" },
        hash: ""
      },
      {
        provider: "vimeo",
        id: "123456",
        originalUrl: "https://vimeo.com/123456/abc123def",
        host: "player.vimeo.com",
        pathname: "/video/123456",
        params: { h: "abc123def" },
        hash: ""
      },
      {
        provider: "vimeo",
        id: "123456",
        originalUrl: "https://vimeo.com/123456?h=abc123def",
        host: "player.vimeo.com",
        pathname: "/video/123456",
        params: { h: "abc123def" },
        hash: ""
      },
      {
        provider: "vimeo",
        id: "123456",
        originalUrl: "https://vimeo.com/123456#t=30s",
        host: "player.vimeo.com",
        pathname: "/video/123456",
        params: {},
        hash: "#t=30s"
      },
      {
        provider: "vimeo",
        id: "123456",
        originalUrl: "https://vimeo.com/123456/abc123def?autoplay=1&foo=bar#t=1m30s",
        host: "player.vimeo.com",
        pathname: "/video/123456",
        params: { h: "abc123def" },
        hash: "#t=90s"
      },
      {
        provider: "vimeo",
        id: "123456",
        originalUrl: "https://www.vimeo.com/123456/abc123def?h=abc123def#T=42",
        host: "player.vimeo.com",
        pathname: "/video/123456",
        params: { h: "abc123def" },
        hash: "#t=42s"
      },
      {
        provider: "vimeo",
        id: "123456",
        originalUrl: `https://m.vimeo.com/123456?h=${"a".repeat(64)}`,
        host: "player.vimeo.com",
        pathname: "/video/123456",
        params: { h: "a".repeat(64) },
        hash: ""
      }
    ];
    for (const testCase of cases) {
      const url = iframeSrc(
        renderEmbed({
          provider: testCase.provider,
          id: testCase.id,
          originalUrl: testCase.originalUrl
        })
      );
      expect(url.protocol, testCase.originalUrl).toBe("https:");
      expect(url.host, testCase.originalUrl).toBe(testCase.host);
      expect(url.pathname, testCase.originalUrl).toBe(testCase.pathname);
      expect(Object.fromEntries(url.searchParams), testCase.originalUrl).toEqual(testCase.params);
      expect(url.hash, testCase.originalUrl).toBe(testCase.hash);
    }
  });

  it("drops malformed, huge, negative or ambiguous page-link inputs to the plain frame", () => {
    const plainYoutube =
      '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" loading="lazy" allowfullscreen></iframe>';
    const plainVimeo =
      '<iframe src="https://player.vimeo.com/video/123456" loading="lazy" allowfullscreen></iframe>';

    const rejectedYoutube = [
      // Malformed, huge, negative, duplicate and invalid start times.
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=abc",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=-1",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=-42s",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=+42",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1.5s",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m2h",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=4294967296",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1193047h",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=999999999999999999999s",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&start=42s",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&start=bad&t=42",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&start=42&start=99",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&start=42&t=1&t=2",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&start=42&t=-1",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42&t=99",
      "https://youtu.be/dQw4w9WgXcQ?t=-5",
      "https://youtu.be/dQw4w9WgXcQ?t=4294967296",
      // Mismatched or duplicate ids, wrong path, cross-provider.
      "https://www.youtube.com/watch?v=other&t=42s",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&v=other&t=42s",
      "https://youtu.be/other?t=42",
      "https://www.youtube.com/watch/?v=dQw4w9WgXcQ&t=42s",
      "https://www.youtube.com/WATCH?v=dQw4w9WgXcQ&t=42s",
      "https://www.youtube.com/%77atch?v=dQw4w9WgXcQ&t=42s",
      "https://www.youtube.com//watch?v=dQw4w9WgXcQ&t=42s",
      "https://www.youtube.com/x/../watch?v=dQw4w9WgXcQ&t=42",
      "https://www.youtube.com/./watch?v=dQw4w9WgXcQ&t=42",
      String.raw`https://www.youtube.com\watch?v=dQw4w9WgXcQ&t=42`,
      "https://youtu.be/dQw4w9WgXcQ/extra?t=42",
      "https://vimeo.com/123456/abc123def",
      // Lookalike hosts, credentials (including empty userinfo), ports (including :443), http and protocol-relative.
      "https://www.youtube.com.evil.invalid/watch?v=dQw4w9WgXcQ&t=42s",
      "https://evil.youtu.be/dQw4w9WgXcQ?t=42",
      "https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
      "https://@www.youtube.com/watch?v=dQw4w9WgXcQ&t=42",
      "https://www.youtube.com@evil.invalid/watch?v=dQw4w9WgXcQ&t=42s",
      "https://www.youtube.com:443/watch?v=dQw4w9WgXcQ&t=42",
      "https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ&t=42s",
      "http://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
      "http://youtu.be/dQw4w9WgXcQ?t=42",
      "//www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s"
    ];
    for (const originalUrl of rejectedYoutube) {
      expect(
        renderEmbed({ provider: "youtube", id: "dQw4w9WgXcQ", originalUrl }),
        originalUrl
      ).toBe(plainYoutube);
    }

    const rejectedVimeo = [
      // Malformed, huge, negative and extra-carrying fragments (including with a valid hash).
      "https://vimeo.com/123456#t=-10s",
      "https://vimeo.com/123456#t=bad",
      "https://vimeo.com/123456#t=4294967296",
      "https://vimeo.com/123456#t=30s&other=1",
      "https://vimeo.com/123456/abc123def#t=-1",
      "https://vimeo.com/123456/abc123def#t=bad",
      "https://vimeo.com/123456?h=abc123def#t=-1",
      "https://vimeo.com/123456#other=30s",
      "https://vimeo.com/123456?t=30s",
      // Non-hash, overlong, duplicate and conflicting hashes.
      "https://vimeo.com/123456/not_a_hash",
      "https://vimeo.com/123456/not-a-hash!",
      `https://vimeo.com/123456/${"a".repeat(65)}`,
      "https://vimeo.com/123456?h=not_a_hash",
      "https://vimeo.com/123456?h=abc123def&h=def456",
      "https://vimeo.com/123456/abc123def?h=otherhash",
      "https://vimeo.com/123456/abc123def?h=bad!",
      // Mismatched id, non-exact path, cross-provider.
      "https://vimeo.com/999999/abc123def",
      "https://vimeo.com/123456/abc123def/extra",
      "https://vimeo.com/123456/",
      "https://vimeo.com//123456/abc123def",
      "https://vimeo.com/x/../123456/abc123def",
      "https://vimeo.com/123456%2Fabc123def",
      "https://www.youtube.com/watch?v=123456&t=42s",
      // Lookalike hosts, credentials (including empty userinfo), ports (including :443), http and protocol-relative.
      "https://vimeo.com.evil.invalid/123456/abc123def",
      "https://evil.vimeo.com/123456/abc123def",
      "https://user:pass@vimeo.com/123456/abc123def",
      "https://@vimeo.com/123456/abc123def",
      "https://vimeo.com@evil.invalid/123456/abc123def",
      "https://vimeo.com:443/123456/abc123def",
      "https://vimeo.com:8443/123456/abc123def",
      "http://vimeo.com/123456/abc123def",
      "//vimeo.com/123456/abc123def"
    ];
    for (const originalUrl of rejectedVimeo) {
      expect(renderEmbed({ provider: "vimeo", id: "123456", originalUrl }), originalUrl).toBe(
        plainVimeo
      );
    }

    // Audioboom page links keep the plain id-built frame.
    expect(
      renderEmbed({
        provider: "audioboom",
        id: "99",
        originalUrl: "https://audioboom.com/posts/99?t=42s"
      })
    ).toBe('<iframe src="https://embeds.audioboom.com/posts/99/embed/v5" loading="lazy"></iframe>');
  });

  it("handles numeric entities, invalid code points, inherited names and hostile decodes", () => {
    // Decimal and hex numeric entities decode cleanly.
    const numeric = iframeSrc(
      renderEmbed({
        provider: "youtube",
        id: "dQw4w9WgXcQ",
        originalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&#38;t&#x3d;42s"
      })
    );
    expect(numeric.host).toBe("www.youtube.com");
    expect(Object.fromEntries(numeric.searchParams)).toEqual({ start: "42" });

    // Invalid numeric code points are left alone rather than decoded to NUL,
    // surrogates, or out-of-range characters.
    const invalidPoints = renderEmbed({
      provider: "youtube",
      id: "dQw4w9WgXcQ",
      originalUrl:
        "https://www.youtube.com/embed/dQw4w9WgXcQ?a=&#0;&amp;b=&#xd800;&amp;c=&#x110000;&amp;d=&#999999999999999999;"
    });
    expect(invalidPoints).not.toBeNull();
    expect(invalidPoints).not.toContain("\u0000");
    expect(invalidPoints).not.toContain("\ud800");
    expect(invalidPoints).toContain("&amp;#0;");
    expect(invalidPoints).toContain("&amp;#xd800;");
    expect(invalidPoints).toContain("&amp;#x110000;");
    expect(invalidPoints).toContain("&amp;#999999999999999999;");

    // Inherited Object prototype names such as &constructor; are left alone.
    for (const entity of ["&constructor;", "&toString;", "&__proto__;", "&hasOwnProperty;"]) {
      const html = renderEmbed({
        provider: "youtube",
        id: "dQw4w9WgXcQ",
        originalUrl: `https://www.youtube.com/embed/dQw4w9WgXcQ?a=1${entity}`
      });
      expect(html, entity).not.toContain("native code");
      expect(html, entity).not.toContain("function Object");
      expect(html, entity).toContain(entity.replaceAll("&", "&amp;"));
    }

    // Entities that decode to hostile addresses are rejected to the plain frame.
    const plainYoutube =
      '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" loading="lazy" allowfullscreen></iframe>';
    for (const hostile of [
      "https://www.youtube.com&#64;evil.invalid/watch?v=dQw4w9WgXcQ&t=42s",
      "https://www.youtube.com&#x40;evil.invalid/embed/dQw4w9WgXcQ?start=42",
      "https://&#64;www.youtube.com/watch?v=dQw4w9WgXcQ&t=42",
      "https://www.youtube.com&#58;443/watch?v=dQw4w9WgXcQ&t=42",
      "https://www.youtube.com&#58;8443/watch?v=dQw4w9WgXcQ&t=42s",
      "http&#58;//www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s"
    ]) {
      expect(
        renderEmbed({ provider: "youtube", id: "dQw4w9WgXcQ", originalUrl: hostile }),
        hostile
      ).toBe(plainYoutube);
    }
  });

  // Stored values below are copied from running detectParsedEmbed in
  // @inflatable-cookie/poodle-core 0.4.4, 0.6.1 and 0.6.2 on the same page
  // links.
  it("renders page links stored by Poodle 0.4.4, 0.6.1 and 0.6.2", () => {
    const cases: Array<{
      link: string;
      stored: Record<string, unknown>;
      host: string;
      pathname: string;
      params: Record<string, string>;
      hash: string;
    }> = [
      {
        link: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
        stored: {
          provider: "youtube",
          id: "dQw4w9WgXcQ",
          originalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s"
        },
        host: "www.youtube.com",
        pathname: "/embed/dQw4w9WgXcQ",
        params: { start: "42" },
        hash: ""
      },
      {
        link: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s",
        stored: {
          provider: "youtube",
          id: "dQw4w9WgXcQ",
          originalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s"
        },
        host: "www.youtube.com",
        pathname: "/embed/dQw4w9WgXcQ",
        params: { start: "90" },
        hash: ""
      },
      {
        link: "https://youtu.be/dQw4w9WgXcQ?t=42",
        stored: {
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
        link: "https://vimeo.com/123456/abc123def",
        stored: {
          provider: "vimeo",
          id: "123456",
          originalUrl: "https://vimeo.com/123456/abc123def",
          embedType: "video"
        },
        host: "player.vimeo.com",
        pathname: "/video/123456",
        params: { h: "abc123def" },
        hash: ""
      },
      {
        link: "https://vimeo.com/123456?h=abc123def#t=42s",
        stored: {
          provider: "vimeo",
          id: "123456",
          originalUrl: "https://vimeo.com/123456?h=abc123def#t=42s",
          embedType: "video"
        },
        host: "player.vimeo.com",
        pathname: "/video/123456",
        params: { h: "abc123def" },
        hash: "#t=42s"
      },
      {
        link: "https://vimeo.com/123456#t=42",
        stored: {
          provider: "vimeo",
          id: "123456",
          originalUrl: "https://vimeo.com/123456#t=42",
          embedType: "video"
        },
        host: "player.vimeo.com",
        pathname: "/video/123456",
        params: {},
        hash: "#t=42s"
      }
    ];
    for (const version of ["0.4.4", "0.6.1", "0.6.2"]) {
      for (const testCase of cases) {
        const url = iframeSrc(
          renderEmbed(testCase.stored as unknown as Parameters<typeof renderEmbed>[0])
        );
        expect(url.protocol, `${version} ${testCase.link}`).toBe("https:");
        expect(url.host, `${version} ${testCase.link}`).toBe(testCase.host);
        expect(url.pathname, `${version} ${testCase.link}`).toBe(testCase.pathname);
        expect(Object.fromEntries(url.searchParams), `${version} ${testCase.link}`).toEqual(
          testCase.params
        );
        expect(url.hash, `${version} ${testCase.link}`).toBe(testCase.hash);
      }
    }
  });
});
