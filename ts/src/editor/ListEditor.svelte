<script lang="ts">
  import { Checkbox, IconButton } from "@inflatable-cookie/poodle-svelte";
  import ChildField from "./ChildField.svelte";
  import { getEditor } from "./context";
  import Field from "./Field.svelte";
  import { withValues } from "./nodes.svelte";
  import type { EditorNode } from "./nodes.svelte";
  import { addPart, movePart, removePart } from "./parts";

  let { block }: { block: EditorNode } = $props();
  const store = getEditor();
  const items = $derived(block.nodes("items"));
  const ordered = $derived(block.state.values.ordered === true);
  const start = $derived(
    typeof block.state.values.start === "number" ? block.state.values.start : 1
  );

  // Only a numbered list has a first number.
  function number(on: boolean): void {
    const values = on ? { ordered: true } : { ordered: undefined, start: undefined };
    store.change(new Map([[block, withValues(block.state, values)]]));
  }

  function add(): void {
    const item = addPart(store, block, "items");
    const kind = item?.field("body")?.kind;
    if (item && kind?.kind === "children") {
      store.enterEmpty({ node: item, field: "body", kind });
    }
  }
</script>

<ol role="list" class="nf-items" aria-label="Items">
  {#each items as item, index (item.key)}
    <li class="nf-items__item">
      <span class="nf-items__mark" aria-hidden="true">{ordered ? `${start + index}.` : "•"}</span>
      <div class="nf-items__body">
        <ChildField of={item} name="body" label={`Item ${index + 1} of ${items.length}`} />
      </div>
      <div class="nf-items__tools">
        <IconButton icon="arrow-up" ariaLabel={`Move item ${index + 1} up`} size="xs"
          variant="ghost" disabled={index === 0} onClick={() => { movePart(store, item, -1); }} />
        <IconButton icon="arrow-down" ariaLabel={`Move item ${index + 1} down`} size="xs"
          variant="ghost" disabled={index === items.length - 1}
          onClick={() => { movePart(store, item, 1); }} />
        <IconButton icon="trash" ariaLabel={`Delete item ${index + 1}`} size="xs"
          variant="ghost" onClick={() => { removePart(store, item); }} />
      </div>
    </li>
  {/each}
</ol>
<div class="nf-items__options">
  <button type="button" onclick={add}>+ Add item</button>
  <Checkbox label="Numbered" checked={ordered} onCheckedChange={number} />
  {#if ordered}<Field of={block} name="start" label="Start at" />{/if}
  <Field of={block} name="loose" label="Space between items" />
</div>

<style>
  .nf-items {
    display: grid;
    gap: var(--_nf-space-1);
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .nf-items__item {
    align-items: start;
    display: grid;
    gap: var(--_nf-space-2);
    grid-template-columns: minmax(1.25em, auto) minmax(0, 1fr) auto;
  }
  .nf-items__mark {
    padding-block: var(--_nf-space-1);
    text-align: end;
  }
  .nf-items__tools {
    display: flex;
    opacity: 0;
  }
  .nf-items__item:hover > .nf-items__tools,
  .nf-items__item:focus-within > .nf-items__tools {
    opacity: 1;
  }
  .nf-items__options {
    align-items: center;
    display: flex;
    flex-wrap: wrap;
    font-size: var(--_nf-font-size-sm);
    gap: var(--_nf-space-3);
  }
  .nf-items__options button {
    background: none;
    border: 0;
    color: var(--_nf-color-text-muted);
    cursor: pointer;
    font: inherit;
    padding: 0;
  }
</style>
