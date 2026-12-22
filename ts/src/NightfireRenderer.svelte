<script lang="ts">
  import ReadField from "./render/ReadField.svelte";
  import { setRenderer } from "./render/context";
  import { readingRoot, record } from "./render/reading";
  import type { RendererProps } from "./render/types";

  const props: RendererProps = $props();
  setRenderer(() => props);
  const content = $derived({
    descriptor: readingRoot(props.reading),
    value: props.reading.content,
    id: Object.hasOwn(props.reading.fields, "root") ? undefined : record(props.reading.content)?.id
  });
</script>

{#if typeof content.id === "string"}
  <div id={content.id}><ReadField of={content.value} descriptor={content.descriptor} /></div>
{:else}
  <ReadField of={content.value} descriptor={content.descriptor} />
{/if}
