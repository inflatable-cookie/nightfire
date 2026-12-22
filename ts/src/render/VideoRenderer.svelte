<script lang="ts">
  import Inline from "./Inline.svelte";
  import type { ReadVideoBlock } from "../generated/types";
  import type { BlockProps } from "./types";

  let { block, attributes }: BlockProps<"video@1"> = $props();

  function address(video: ReadVideoBlock): string | undefined {
    if (!/^[a-zA-Z0-9_-]+$/.test(video.video_id)) {return;}
    const start = Number.isSafeInteger(video.start) && (video.start ?? 0) > 0 ? video.start : undefined;
    switch (video.provider) {
      case "youtube": {
        const host = video.no_cookie ? "www.youtube-nocookie.com" : "www.youtube.com";
        return `https://${host}/embed/${video.video_id}${start ? `?start=${start}` : ""}`;
      }
      case "vimeo": {
        const hash = video.hash && /^[a-zA-Z0-9]+$/.test(video.hash) ? `?h=${video.hash}` : "";
        return `https://player.vimeo.com/video/${video.video_id}${hash}${start ? `#t=${start}s` : ""}`;
      }
      case "audioboom":
        return `https://embeds.audioboom.com/posts/${video.video_id}/embed/v5`;
    }
  }

  const src = $derived(address(block));
</script>

<figure {...attributes} data-provider={block.provider}>
  {#if src}
    <iframe {src} title={block.title ?? "Video"} loading="lazy" allowfullscreen
      allow="encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin"></iframe>
  {/if}
  {#if block.caption}<figcaption><Inline of={block.caption} /></figcaption>{/if}
</figure>
