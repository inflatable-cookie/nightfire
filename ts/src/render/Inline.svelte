<script lang="ts">
  import type { Inline, LinkInline, TextStyle } from "../generated/types";
  import { linkAddress, plainText } from "./addresses";
  import { getRenderer } from "./context";
  import Maths from "./Maths.svelte";
  import RenderBlock from "./RenderBlock.svelte";
  import type { RenderBlock as Block } from "./types";

  let { of }: { of?: Inline<Block> } = $props();
  const context = getRenderer();
  const tags = {
    strong: "strong",
    emphasis: "em",
    strike: "s",
    code: "code",
    superscript: "sup",
    subscript: "sub"
  } as const satisfies Record<TextStyle, string>;
</script>

{#snippet styled(text: string, styles: ReadonlyArray<TextStyle>, index: number)}
  {@const style = styles[index]}
  {#if style && Object.hasOwn(tags, style)}
    <svelte:element this={tags[style]}>{@render styled(text, styles, index + 1)}</svelte:element>
  {:else}
    {plainText(text)}
  {/if}
{/snippet}

{#snippet pieces(value: Inline<Block> | LinkInline)}
  {#if typeof value === "string"}
    {plainText(value)}
  {:else}
    {#each value as piece}
      {#if typeof piece === "string"}
        {plainText(piece)}
      {:else if "type" in piece}
        <RenderBlock block={piece} inline />
      {:else if "text" in piece && "styles" in piece}
        {@render styled(piece.text, piece.styles, 0)}
      {:else if "link" in piece}
        {@const href = linkAddress(piece.link, context().media)}
        {#if href}
          {@const options = context().links?.(href)}
          <a {href} target={options?.target} rel={options?.rel}>{@render pieces(piece.text)}</a>
        {:else}
          {@render pieces(piece.text)}
        {/if}
      {:else if "break" in piece}
        <br />
      {:else if "math" in piece}
        <Maths tex={piece.math} display={false} />
      {/if}
    {/each}
  {/if}
{/snippet}

{#if of !== undefined}{@render pieces(of)}{/if}
