<script lang="ts">
  import Inline from "./Inline.svelte";
  import { resolveMedia } from "./addresses";
  import { getRenderer } from "./context";
  import type { BlockProps } from "./types";

  let { block, attributes }: BlockProps<"image@1"> = $props();
  const context = getRenderer();
  function dimension(value: number | undefined): number | undefined {
    return typeof value === "number" && Number.isFinite(value) && value >= 1
      ? Math.round(value)
      : undefined;
  }

  const image = $derived(resolveMedia(context().media, block.media));
</script>

<figure {...attributes} data-sizing={block.size} data-nightfire-unresolved={image ? undefined : block.media}>
  {#if image}
    <img src={image.url} alt={block.alt ?? ""} title={block.title ?? image.title}
      width={dimension(image.width)} height={dimension(image.height)} />
  {/if}
  {#if block.caption}<figcaption><Inline of={block.caption} /></figcaption>{/if}
</figure>
