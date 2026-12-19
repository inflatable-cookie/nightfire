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
});
