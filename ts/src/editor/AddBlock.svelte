<script lang="ts">
  import { getHost } from "./context";
  import type { List } from "./store.svelte";

  let { list, label }: { list: List; label: string } = $props();
  const host = getHost();
  const store = $derived(host().store);
  const blocks = $derived(list.node.nodes(list.field));
  const open = $derived(store.choices(list).length > 0);

  function add(event: MouseEvent): void {
    const anchor = event.currentTarget instanceof Element ? event.currentTarget : null;
    host().openMenu({ list, after: blocks.at(-1) ?? null, anchor });
  }
</script>

{#if open}
  <button class="nf-add" type="button" onclick={add}>
    {list.node.kind === "root" ? "+ Add a block" : `+ Add to ${label.toLowerCase()}`}
  </button>
{/if}

<style>
  .nf-add {
    background: none;
    border: 1px dashed var(--_nf-color-border-subtle);
    border-radius: var(--_nf-radius-control);
    color: var(--_nf-color-text-muted);
    cursor: pointer;
    font: inherit;
    font-size: var(--_nf-font-size-sm);
    justify-self: start;
    margin-block-start: var(--_nf-space-1);
    padding: var(--_nf-space-1) var(--_nf-space-2);
  }
  .nf-add:hover,
  .nf-add:focus-visible {
    border-color: var(--_nf-color-border-strong);
    color: var(--_nf-color-text);
  }
</style>
