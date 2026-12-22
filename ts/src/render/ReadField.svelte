<script lang="ts">
  import Blocks from "./Blocks.svelte";
  import Inline from "./Inline.svelte";
  import { record } from "./reading";
  import type { Descriptor } from "./reading";
  import type { Inline as InlineValue } from "../generated/types";
  import type { RenderBlock } from "./types";

  let { of, descriptor }: { of: unknown; descriptor: Descriptor } = $props();
</script>

{#snippet fieldValue(value: unknown, layout: Descriptor)}
  {#if value !== undefined}
    {#if layout === "blocks"}
      <Blocks of={value as ReadonlyArray<RenderBlock | string>} />
    {:else if layout === "inline"}
      <Inline of={value as InlineValue<RenderBlock>} />
    {:else if "variants" in layout}
      {@const kind = record(value)?.kind}
      {#if typeof kind === "string" && Object.hasOwn(layout.variants, kind)}
        {@render fieldValue(value, layout.variants[kind]!)}
      {/if}
    {:else if Array.isArray(value)}
      {#each value as part}
        {@const id = record(part)?.id}
        {#if typeof part === "string"}
          <Blocks of={part} />
        {:else if typeof id === "string"}
          <div {id}>{@render fieldValue(part, layout)}</div>
        {:else}
          {@render fieldValue(part, layout)}
        {/if}
      {/each}
    {:else}
      {#each layout as [field, nested]}
        {@render fieldValue(record(value)?.[field], nested)}
      {/each}
    {/if}
  {/if}
{/snippet}

{@render fieldValue(of, descriptor)}
