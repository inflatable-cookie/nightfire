<script lang="ts">
  import { ChildField, getEditor } from "../../src/editor";
  import type { BlockEditorProps } from "../../src/editor";

  let { block }: BlockEditorProps = $props();
  const store = getEditor();
</script>

<button type="button" onclick={() => { store.set(block, "tone", "warning"); }}>Warn</button>
<ChildField of={block} name="body" />
