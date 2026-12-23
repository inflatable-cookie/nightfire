<script lang="ts">
  import { getEditor } from "./context";
  import type { EditorNode } from "./nodes.svelte";

  import { isText } from "./writing";

  let { node, named = false }: { node: EditorNode; named?: boolean } = $props();
  const store = getEditor();
  // A new paragraph is empty while someone starts to write it.
  const starting = $derived(
    isText(node) && store.current === node && node.pieces("text").length === 0
  );
  const found = $derived(starting ? undefined : store.problems.get(node));
</script>

{#if found}
  <ul role="list" class="nf-problems" aria-label={`Problems in ${store.label(node)}`}>
    {#each found as { cause, warning }}
      <li class:nf-problems__warning={warning}>
        {#if named}
          <button type="button" onclick={() => { store.focus({ node, at: "start" }); }}>
            {store.label(node)}
          </button>
        {/if}
        {cause.detail ?? cause.code}
      </li>
    {/each}
  </ul>
{/if}

<style>
  .nf-problems {
    display: grid;
    font-size: var(--_nf-font-size-sm);
    gap: var(--_nf-space-1);
    list-style: none;
    margin: var(--_nf-space-1) 0 0;
    padding: 0;
  }
  .nf-problems li {
    border-inline-start: 3px solid var(--_nf-color-danger);
    padding-inline-start: var(--_nf-space-2);
  }
  .nf-problems .nf-problems__warning {
    border-color: var(--_nf-color-border-strong);
    color: var(--_nf-color-text-muted);
  }
  .nf-problems button {
    background: none;
    border: 0;
    color: inherit;
    cursor: pointer;
    font: inherit;
    font-weight: 600;
    padding: 0;
    text-decoration: underline;
  }
</style>
