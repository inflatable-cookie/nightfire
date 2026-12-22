<script lang="ts">
  import Blocks from "./Blocks.svelte";
  import type { BlockProps } from "./types";

  let { block, attributes }: BlockProps<"list@1"> = $props();
</script>

<svelte:element this={block.ordered ? "ol" : "ul"} {...attributes} start={block.start}>
  {#each block.items as item}
    <li id={typeof item === "string" ? undefined : item.id}>
      <Blocks of={typeof item === "string" ? item : item.body} compact={!block.loose} />
    </li>
  {/each}
</svelte:element>
