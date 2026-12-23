<script lang="ts">
  import { Checkbox, TextInput } from "@inflatable-cookie/poodle-svelte";
  import { getHost } from "./context";
  import Fields from "./Fields.svelte";
  import MediaField from "./MediaField.svelte";
  import { withValues } from "./nodes.svelte";
  import type { EditorNode } from "./nodes.svelte";

  let { block }: { block: EditorNode } = $props();
  const host = getHost();
  const store = $derived(host().store);
  const image = $derived(host().media?.resolve(block.text("media")) ?? null);
  const decorative = $derived(block.state.values.decorative === true);

  function describe(alt: string): void {
    store.set(block, "alt", alt === "" ? undefined : alt, { merge: true });
  }

  // The two exclude each other, so choosing one takes the other away.
  function decorate(on: boolean): void {
    store.change(
      new Map([[block, withValues(block.state, on ? { alt: undefined, decorative: true } : { decorative: undefined })]])
    );
  }
</script>

{#if image}
  <img class="nf-image" src={image.url} alt={block.text("alt")} />
{/if}
<MediaField of={block} name="media" role="image" label="Image" />
<div class="nf-image__alt">
  <TextInput
    ariaLabel="Description for people who can't see it"
    placeholder="Describe the image for people who can't see it"
    value={block.text("alt")}
    disabled={decorative}
    onValueChange={describe}
  />
  <Checkbox label="Decorative" checked={decorative} onCheckedChange={decorate} />
</div>
<Fields {block} without={["media", "alt", "decorative"]} />

<style>
  .nf-image {
    border-radius: var(--_nf-radius-sm);
    max-height: 16rem;
    max-width: 100%;
    object-fit: contain;
    justify-self: start;
  }
  .nf-image__alt {
    align-items: center;
    display: grid;
    gap: var(--_nf-space-2);
    grid-template-columns: 1fr auto;
  }
</style>
