<script lang="ts">
  import Blocks from "./Blocks.svelte";
  import Inline from "./Inline.svelte";
  import Maths from "./Maths.svelte";
  import type { BlockProps } from "./types";

  let { block, attributes, compact }: BlockProps<
    "paragraph@1" | "heading@1" | "quote@1" | "code@1" | "rule@1" | "math@1" | "markdown@1"
  > = $props();
</script>

{#if block.type === "paragraph@1"}
  <svelte:element this={compact ? "span" : "p"} {...attributes}><Inline of={block.text} /></svelte:element>
{:else if block.type === "heading@1"}
  <svelte:element this={`h${block.level}`} {...attributes}><Inline of={block.text} /></svelte:element>
{:else if block.type === "quote@1"}
  <figure {...attributes}>
    <blockquote><Blocks of={block.body} /></blockquote>
    {#if block.cite}<figcaption><Inline of={block.cite} /></figcaption>{/if}
  </figure>
{:else if block.type === "code@1"}
  <pre {...attributes} data-language={block.language}><code>{block.text}</code></pre>
{:else if block.type === "rule@1"}
  <hr {...attributes} />
{:else if block.type === "math@1"}
  <div {...attributes}><Maths tex={block.tex} display /></div>
{:else}
  <div {...attributes}><Blocks of={block.text} /></div>
{/if}
