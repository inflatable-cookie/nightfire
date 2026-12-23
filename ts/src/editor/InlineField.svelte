<script lang="ts">
  // One sentence: a caption, a title, or a paragraph the writing surface can't hold.
  import { tick } from "svelte";
  import type { Caret } from "./caret";
  import { getEditor } from "./context";
  import type { EditorNode } from "./nodes.svelte";
  import { pasteInline } from "./paste";
  import PieceRow from "./PieceRow.svelte";
  import { survives } from "./writing";
  import type { Line } from "./writing";
  import WritingSurface from "./WritingSurface.svelte";

  let { of, name, label, pieces = false }: {
    /** The block, part or variant that has the field. */
    of: EditorNode;
    name: string;
    label?: string | undefined;
    /** Always as text boxes, for a paragraph that stands alone. */
    pieces?: boolean;
  } = $props();

  const store = getEditor();
  let surface = $state<ReturnType<typeof WritingSurface>>();
  // Stays as boxes while someone works in them, even once the surface could hold it.
  let held = $state(false);
  let row = $state<ReturnType<typeof PieceRow>>();

  const line = $derived<Line>({ level: 0, pieces: of.pieces(name) });
  const boxes = $derived(pieces || held || !survives(line));
  const text = $derived(label ?? store.fieldLabel(of, name));
  const list = $derived.by(() => {
    const kind = of.field(name)?.kind;
    return kind?.kind === "inline" ? { node: of, field: name, kind } : null;
  });

  $effect(() => {
    const here = surface;
    return here && store.places.registerEntry(of, (at) => here.focusAt(0, at), name);
  });

  function write(lines: Array<Line>): void {
    store.set(of, name, lines[0]?.pieces ?? [], { merge: true });
  }

  async function more(): Promise<void> {
    held = true;
    await tick();
    await row?.focusAt(store.caret?.to ?? "end");
  }

  function follow(caret: Caret): void {
    store.caret = caret;
  }
</script>

{#if boxes && list}
  <PieceRow bind:this={row} {list} label={text} onHold={(now) => { held = now; }} />
{:else}
  <div class="nf-inline-field">
    <WritingSurface
      bind:this={surface}
      single
      lines={[line]}
      label={text}
      onLines={write}
      onPaste={(clip, { from, to }) => {
        if (list) {
          pasteInline(store, list, clip, from, to);
        }
      }}
      onCaret={follow}
    />
    <button
      class="nf-inline-field__more"
      type="button"
      onclick={more}
    >
      More styles
    </button>
  </div>
{/if}

<style>
  .nf-inline-field {
    align-items: start;
    background: var(--_nf-color-field-bg);
    border: 1px solid var(--_nf-color-border-subtle);
    border-radius: var(--_nf-radius-control);
    display: grid;
    grid-template-columns: 1fr auto;
    padding-inline: var(--_nf-space-2);
  }
  .nf-inline-field:focus-within {
    border-color: var(--_nf-color-focus);
  }
  .nf-inline-field__more {
    background: none;
    border: 0;
    color: var(--_nf-color-text-muted);
    cursor: pointer;
    font: inherit;
    font-size: var(--_nf-font-size-sm);
    opacity: 0;
    padding: var(--_nf-space-1);
  }
  .nf-inline-field:is(:hover, :focus-within) .nf-inline-field__more,
  .nf-inline-field__more:focus-visible {
    opacity: 1;
  }
</style>
