<script lang="ts">
  import BlockList from "./BlockList.svelte";
  import { getEditor } from "./context";
  import type { EditorNode } from "./nodes.svelte";

  let { of, name, label }: {
    /** The block or part that has the field. */
    of: EditorNode;
    name: string;
    label?: string | undefined;
  } = $props();
  const store = getEditor();
  const kind = $derived(of.field(name)?.kind);
</script>

{#if kind?.kind === "children"}
  <BlockList list={{ node: of, field: name, kind }} label={label ?? store.fieldLabel(of, name)} />
{/if}
