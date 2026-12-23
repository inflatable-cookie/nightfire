<script lang="ts">
  import { IconButton, TextInput } from "@inflatable-cookie/poodle-svelte";
  import { singular } from "./blank";
  import { getEditor } from "./context";
  import { humanise } from "./declarations";
  import Fields from "./Fields.svelte";
  import type { EditorNode } from "./nodes.svelte";
  import { addPart, movePart, removePart } from "./parts";

  let { of, name, label }: { of: EditorNode; name: string; label: string } = $props();
  const store = getEditor();
  const kind = $derived(of.field(name)?.kind);
  const parts = $derived(of.nodes(name));
  const one = $derived(humanise(singular(name)));
</script>

{#if kind?.kind === "parts"}
  <fieldset class="nf-parts">
    <legend>{label}</legend>
    <ol role="list" aria-label={label}>
      {#each parts as part, index (part.key)}
        <li class="nf-parts__part" aria-label={`${one} ${index + 1} of ${parts.length}`}>
          <div class="nf-parts__head">
            <span aria-hidden="true">{one} {index + 1}</span>
            <IconButton icon="arrow-up" ariaLabel={`Move ${one} ${index + 1} up`} size="xs"
              variant="ghost" disabled={index === 0}
              onClick={() => { movePart(store, part, -1); }} />
            <IconButton icon="arrow-down" ariaLabel={`Move ${one} ${index + 1} down`} size="xs"
              variant="ghost" disabled={index === parts.length - 1}
              onClick={() => { movePart(store, part, 1); }} />
            <IconButton icon="trash" ariaLabel={`Delete ${one} ${index + 1}`} size="xs"
              variant="ghost" onClick={() => { removePart(store, part); }} />
          </div>
          <Fields block={part} />
          {#if part.state.ids?.required || part.state.id !== undefined}
            <label class="nf-parts__id">
              <span>ID</span>
              <TextInput
                value={part.state.id ?? ""}
                ariaLabel={`ID of ${one} ${index + 1}`}
                size="xs"
                onValueChange={(id) => {
                  store.setId(part, id === "" && !part.state.ids?.required ? undefined : id);
                }}
              />
            </label>
          {/if}
        </li>
      {/each}
    </ol>
    {#if parts.length < kind.max}
      <button class="nf-parts__add" type="button" onclick={() => { addPart(store, of, name); }}>
        + Add {one.toLowerCase()}
      </button>
    {/if}
  </fieldset>
{/if}

<style>
  .nf-parts {
    border: 0;
    display: grid;
    gap: var(--_nf-space-2);
    margin: 0;
    min-width: 0;
    padding: 0;
  }
  legend {
    color: var(--_nf-color-text-muted);
    font-size: var(--_nf-font-size-sm);
    font-weight: 600;
    padding: 0;
  }
  ol {
    display: grid;
    gap: var(--_nf-space-2);
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .nf-parts__part {
    background: var(--_nf-color-surface-secondary);
    border-radius: var(--_nf-radius-control);
    display: grid;
    gap: var(--_nf-space-2);
    grid-template-columns: minmax(0, 1fr);
    padding: var(--_nf-space-2);
  }
  .nf-parts__head {
    align-items: center;
    display: flex;
    font-size: var(--_nf-font-size-sm);
    gap: 2px;
  }
  .nf-parts__head span {
    flex: 1;
    font-weight: 600;
  }
  .nf-parts__id {
    align-items: center;
    color: var(--_nf-color-text-muted);
    display: inline-flex;
    font-size: var(--_nf-font-size-sm);
    gap: var(--_nf-space-2);
    justify-self: start;
  }
  .nf-parts__add {
    background: none;
    border: 1px dashed var(--_nf-color-border-subtle);
    border-radius: var(--_nf-radius-control);
    color: var(--_nf-color-text-muted);
    cursor: pointer;
    font: inherit;
    font-size: var(--_nf-font-size-sm);
    justify-self: start;
    padding: var(--_nf-space-1) var(--_nf-space-2);
  }
</style>
