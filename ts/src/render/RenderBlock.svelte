<script lang="ts">
  import { untrack } from "svelte";
  import type { Component } from "svelte";
  import { getRenderer } from "./context";
  import ReadField from "./ReadField.svelte";
  import { starterRenderers } from "./starters";
  import { isDescriptor } from "./reading";
  import type { BlockProps, RenderBlock } from "./types";

  let { block, compact, inline = false }: {
    block: RenderBlock;
    compact?: boolean;
    inline?: boolean;
  } = $props();
  const context = getRenderer();
  const renderer = $derived(
    (Object.hasOwn(context().renderers ?? {}, block.type) ? context().renderers?.[block.type] : undefined) ??
    starterRenderers.get(block.type)
  );
  // The versioned key pairs a renderer with its block. The dispatcher is the
  // only place that erases the specific block type.
  const Renderer = $derived(renderer as Component<BlockProps> | undefined);
  const attributes = $derived({
    "data-nightfire-block": block.type.split("@", 1)[0] ?? block.type,
    id: block.id
  });

  const missing = $derived.by(() => {
    if (Renderer) {return false;}
    const value = block;
    untrack(() => context().onProblem?.({ code: "missing_renderer", block: value }));
    return true;
  });
</script>

{#if Renderer}
  <Renderer {block} {attributes} {compact} />
{:else if missing}
  {@const descriptor = context().reading.fields[block.type]}
  <svelte:element this={inline ? "span" : "div"} {...attributes} data-nightfire-missing={block.type}>
    <span>Missing renderer for {block.type}.</span>
    {#if isDescriptor(descriptor)}
      <ReadField of={block} {descriptor} />
    {/if}
  </svelte:element>
{/if}
