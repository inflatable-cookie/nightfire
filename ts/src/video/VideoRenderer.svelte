<script lang="ts">
  // Generic video renderer.
  //
  // A video is an embed addressed by provider and id. `renderEmbed` turns the
  // stored embed back into markup: known providers get Nightfire's own frame
  // after its host check, while generic and unknown providers keep pasted
  // markup. Every path goes through the embed sanitizer before `{@html}` —
  // contract 002, without exception. The verbatim `originalEmbed` a paste
  // carries is the hostile path the sanitizer exists for. No editor module in
  // this graph, and no media-source registry: an embed needs no library.
  //
  // The same styling rule as every other renderer applies: semantic markup, a
  // `data-nightfire-block` hook, data attributes for structure, no scoped
  // styles, no class of our own, no token — and no style attribute at all.
  import { sanitizeEmbedHtml } from "../html.js";
  import { renderEmbed } from "./render-embed";

  type StoredEmbed = {
    provider: string;
    id: string;
    originalUrl?: string;
    originalEmbed?: string;
  };

  type VideoBlock = {
    data?: {
      embed?: unknown;
      title?: unknown;
      caption?: unknown;
    };
  };

  interface Props {
    block: VideoBlock;
  }

  let { block }: Props = $props();

  // An embed is addressable when it carries a provider and an id, both
  // non-empty strings. Anything else renders nothing at all.
  function asEmbed(value: unknown): StoredEmbed | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) {return null;}
    const candidate = value as {
      provider?: unknown;
      id?: unknown;
      originalUrl?: unknown;
      originalEmbed?: unknown;
    };
    if (typeof candidate.provider !== "string" || candidate.provider.length === 0) {
      return null;
    }
    if (typeof candidate.id !== "string" || candidate.id.length === 0) {return null;}
    return {
      provider: candidate.provider,
      id: candidate.id,
      ...(typeof candidate.originalUrl === "string"
        ? { originalUrl: candidate.originalUrl }
        : {}),
      ...(typeof candidate.originalEmbed === "string"
        ? { originalEmbed: candidate.originalEmbed }
        : {}),
    };
  }

  // The block's title is the embed frame's accessible name: it travels as the
  // iframe's title attribute, which the embed sanitizer admits, so a hostile
  // title cannot break out of the attribute. A frame that already carries a title
  // keeps it, so the markup never gets a duplicate attribute. The replacement is a
  // callback, so a `$&` or `$1` in the title is written literally.
  function withAccessibleName(markup: string, title: string): string {
    if (!title) {return markup;}
    if (/<iframe\b[^>]*\stitle\s*=/i.test(markup)) {return markup;}
    const escaped = title.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
    return markup.replace(/<iframe(?=[\s>])/i, () => `<iframe title="${escaped}"`);
  }

  const embed = $derived(asEmbed(block?.data?.embed));
  const title = $derived(
    typeof block?.data?.title === "string" && block.data.title.length > 0
      ? block.data.title
      : ""
  );
  const caption = $derived(
    typeof block?.data?.caption === "string" && block.data.caption.length > 0
      ? block.data.caption
      : ""
  );
  const safeHtml = $derived(
    embed ? sanitizeEmbedHtml(withAccessibleName(renderEmbed(embed) ?? "", title)) : ""
  );
  // Whitespace-only markup, including what the sanitizer strips an `originalEmbed`
  // down to, is not an embed. It renders inert rather than as a ready empty frame.
  const hasEmbed = $derived(safeHtml.trim().length > 0);
</script>

{#if embed}
  <figure data-nightfire-block="video" data-embed-state={hasEmbed ? "ready" : "inert"}>
    {#if hasEmbed}
      {@html safeHtml}
    {/if}
    {#if caption}
      <figcaption data-video-caption>{caption}</figcaption>
    {/if}
  </figure>
{/if}
