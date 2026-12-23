<script lang="ts">
  // The form for anything a declaration describes: a block, a part or a variant.
  import ChildField from "./ChildField.svelte";
  import Field from "./Field.svelte";
  import type { EditorNode } from "./nodes.svelte";

  let { block, without = [], bare = false }: {
    block: EditorNode;
    /** Fields an editor shows in its own way. */
    without?: ReadonlyArray<string>;
    /** Leaves out the label of an only child field, as the document's body is. */
    bare?: boolean;
  } = $props();
  const fields = $derived(block.state.fields.filter(({ name }) => !without.includes(name)));
</script>

{#if bare && fields.length === 1 && fields[0]?.kind.kind === "children"}
  <ChildField of={block} name={fields[0].name} />
{:else}
  {#each fields as field (field.name)}
    <Field of={block} name={field.name} />
  {/each}
{/if}
