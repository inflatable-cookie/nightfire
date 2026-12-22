<script lang="ts">
  import RenderBlock from "./RenderBlock.svelte";
  import type { ReadParagraphBlock } from "../generated/types";
  import type { RenderBlock as Block } from "./types";

  let { of, compact }: {
    of?: string | ReadonlyArray<string | Block>;
    compact?: boolean;
  } = $props();

  function paragraph(text: string): ReadParagraphBlock {
    return { type: "paragraph@1", text };
  }

  const blocks = $derived(typeof of === "string" ? [of] : of ?? []);
</script>

{#each blocks as block}
  <RenderBlock block={typeof block === "string" ? paragraph(block) : block} {compact} />
{/each}
