<script lang="ts">
  import { TextInput } from "@inflatable-cookie/poodle-svelte";
  import { getEditor } from "./context";
  import Fields from "./Fields.svelte";
  import { withValues } from "./nodes.svelte";
  import type { EditorNode } from "./nodes.svelte";
  import { readVideo } from "./video";

  let { block }: { block: EditorNode } = $props();
  const store = getEditor();
  let pasted = $state("");
  const unread = $derived(pasted.trim() !== "" && readVideo(pasted) === null);

  function read(next: string): void {
    pasted = next;
    const video = readVideo(next);
    if (video) {
      const blank = { start: undefined, hash: undefined, no_cookie: undefined };
      store.change(new Map([[block, withValues(block.state, { ...blank, ...video })]]), {
        merge: `${block.key}.address`
      });
    }
  }
</script>

<TextInput
  ariaLabel="Video address or embed code"
  placeholder="Paste a YouTube, Vimeo or Audioboom address"
  value={pasted}
  onValueChange={read}
/>
{#if unread}
  <p class="nf-video__unread" role="alert">
    That isn't a YouTube, Vimeo or Audioboom address. The video hasn't changed.
  </p>
{/if}
<Fields {block} />

<style>
  .nf-video__unread {
    color: var(--_nf-color-danger);
    font-size: var(--_nf-font-size-sm);
    margin: 0;
  }
</style>
