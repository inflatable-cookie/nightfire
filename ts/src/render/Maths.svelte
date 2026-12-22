<script lang="ts">
  import { getRenderer } from "./context";
  import type { MathsProps } from "./types";

  let { tex, display }: MathsProps = $props();
  const context = getRenderer();
  const Maths = $derived(context().maths);
</script>

{#if Maths}
  <Maths {tex} {display} />
{:else}
  {tex}
{/if}
