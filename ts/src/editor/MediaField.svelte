<script lang="ts">
  import { Button, TextInput } from "@inflatable-cookie/poodle-svelte";
  import { getHost } from "./context";
  import type { EditorNode } from "./nodes.svelte";

  let { of, name, role, label }: {
    of: EditorNode;
    name: string;
    role: string;
    label: string;
  } = $props();
  const host = getHost();
  const store = $derived(host().store);
  const id = $derived(of.text(name));
  const found = $derived(id === "" ? null : (host().media?.resolve(id) ?? null));

  async function pick(): Promise<void> {
    const chosen = await host().media?.pick({ role });
    // The block may be gone by the time someone has chosen.
    if (chosen && store.isHere(of)) {
      store.set(of, name, chosen);
    }
  }
</script>

<div class="nf-media">
  {#if host().media}
    <span class="nf-media__name">
      {id === "" ? "Nothing chosen" : (found?.filename ?? `${id} (not in the library)`)}
    </span>
    <Button size="sm" variant="secondary" ariaLabel={`Choose ${label.toLowerCase()}`} onClick={pick}>
      {id === "" ? "Choose" : "Change"}
    </Button>
  {:else}
    <TextInput
      ariaLabel={`${label} ID`}
      value={id}
      placeholder="Media ID"
      onValueChange={(next) => {
        store.set(of, name, next === "" ? undefined : next, { merge: true });
      }}
    />
  {/if}
</div>

<style>
  .nf-media {
    align-items: center;
    display: flex;
    gap: var(--_nf-space-2);
  }
  .nf-media__name {
    overflow-wrap: anywhere;
  }
</style>
