<script lang="ts">
  import { TextInput } from "@inflatable-cookie/poodle-svelte";
  import { getHost } from "./context";
  import { nameOf } from "./declarations";
  import Fields from "./Fields.svelte";
  import ImageEditor from "./ImageEditor.svelte";
  import InlineField from "./InlineField.svelte";
  import ListEditor from "./ListEditor.svelte";
  import type { EditorNode } from "./nodes.svelte";
  import Problems from "./Problems.svelte";
  import TableEditor from "./TableEditor.svelte";
  import VideoEditor from "./VideoEditor.svelte";
  import { isText } from "./writing";

  let { node, inline = false }: { node: EditorNode; inline?: boolean } = $props();
  const host = getHost();
  const store = $derived(host().store);

  const STARTERS = {
    image: ImageEditor,
    list: ListEditor,
    table: TableEditor,
    video: VideoEditor
  } as const;

  const name = $derived(nameOf(node.state.type));
  const Editor = $derived(
    host().editors?.[node.state.type] ??
      (Object.hasOwn(STARTERS, name) ? STARTERS[name as keyof typeof STARTERS] : Fields)
  );
  const version = $derived(node.state.type.split("@")[1]);
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  class="nf-block"
  class:nf-block--inline={inline}
  class:nf-block--text={isText(node)}
  data-nightfire-frame
  data-nightfire-block={name}
  role={inline ? "group" : "listitem"}
  tabindex={store.current === node ? 0 : -1}
  aria-label={store.describe(node)}
  {@attach (element) => store.places.registerFrame(node, element)}
>
  <span class="nf-block__name" aria-hidden="true">{store.label(node)}</span>
  {#if node.state.sealed}
    <p class="nf-block__sealed">
      <strong>{node.state.type || "Unnamed block"}</strong>
      {#if store.declarations.knows(name)}
        {store.declarations.current(name) === node.state.type
          ? "has something in it this editor can't show."
          : `is written in version ${version ?? "?"}, which this editor can't read.`}
      {:else}
        is not a block this editor knows.
      {/if}
      It is kept exactly as it was. You can move, copy or delete it.
    </p>
  {:else}
    <div class="nf-block__fields" data-nightfire-fields>
      {#if isText(node)}
        <InlineField of={node} name="text" label={store.label(node)} pieces />
      {:else}
        <Editor block={node} />
      {/if}
      {#if node.state.id !== undefined}
        <label class="nf-block__id">
          <span>ID</span>
          <TextInput
            value={node.state.id}
            ariaLabel={`ID of ${store.label(node)}`}
            size="xs"
            onValueChange={(id) => {
              store.setId(node, id === "" && !node.state.ids?.required ? undefined : id);
            }}
          />
        </label>
      {/if}
    </div>
  {/if}
  <Problems {node} />
</div>

<style>
  .nf-block {
    border: 1px solid var(--_nf-color-border-subtle);
    border-radius: var(--_nf-radius-control);
    min-width: 0;
    padding: var(--_nf-space-2) var(--_nf-space-3);
    position: relative;
  }
  .nf-block--inline {
    align-items: center;
    display: inline-flex;
    gap: var(--_nf-space-1);
    padding: 2px var(--_nf-space-1);
  }
  .nf-block:focus {
    background: color-mix(in srgb, var(--_nf-color-selection) 8%, transparent);
    outline: 2px solid var(--_nf-color-focus);
    outline-offset: 1px;
  }
  .nf-block__name {
    color: var(--_nf-color-text-muted);
    display: block;
    font-size: var(--_nf-font-size-sm);
    margin-block-end: var(--_nf-space-1);
  }
  .nf-block--inline .nf-block__name {
    margin: 0;
  }
  .nf-block__fields {
    display: grid;
    gap: var(--_nf-space-2);
    grid-template-columns: minmax(0, 1fr);
  }
  .nf-block__id {
    align-items: center;
    color: var(--_nf-color-text-muted);
    display: inline-flex;
    font-size: var(--_nf-font-size-sm);
    gap: var(--_nf-space-2);
    justify-self: start;
  }
  .nf-block__sealed {
    margin: 0;
  }
</style>
