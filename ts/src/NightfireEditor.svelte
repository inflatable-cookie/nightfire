<script lang="ts">
  import "./styles.css";
  import { onDestroy, untrack } from "svelte";
  import type { Component } from "svelte";
  import { BLOCKS_TYPE } from "./editor/clipboard";
  import { externalClip } from "./editor/paste";
  import { setHost } from "./editor/context";
  import type { BlockEditorProps, EditorMedia, MenuPlace } from "./editor/context";
  import EditorBar from "./editor/EditorBar.svelte";
  import Fields from "./editor/Fields.svelte";
  import InsertMenu from "./editor/InsertMenu.svelte";
  import { blockKey, fieldKey, historyKey, isComposing } from "./editor/keys";
  import Problems from "./editor/Problems.svelte";
  import { EditorStore } from "./editor/store.svelte";
  import type { LinkAttributes, MathsProps } from "./render/types";
  import type { Cause, NightfireCatalogue } from "./wasm";
  import { listOf } from "./editor/tree";

  interface Props {
    /** The product's catalogue, loaded into the WASM checker. It can't change later. */
    catalogue: NightfireCatalogue;
    /**
     * The editing form. Give a new one to replace the document and its history. The
     * editor never changes it: read `content()`.
     */
    value: unknown;
    /** What `value` is, where it isn't a document: a field's name or declaration. */
    field?: string | Record<string, unknown>;
    media?: EditorMedia;
    maths?: Component<MathsProps>;
    links?: (href: string) => LinkAttributes;
    /** A product's own block editors, by full type such as `"acme.tip@2"`. */
    editors?: Readonly<Record<string, Component<BlockEditorProps>>>;
    /** Names for blocks (`acme.tip`) and fields (`acme.tip.tone`). */
    labels?: Readonly<Record<string, string>>;
    /** What the server refused, shown until the next change. */
    causes?: ReadonlyArray<Cause>;
    label?: string;
    onChange?: () => void;
  }

  const props: Props = $props();

  let root = $state<HTMLElement>();
  let menu = $state.raw<MenuPlace | null>(null);
  let returnTo: HTMLElement | null = null;

  const store = untrack(
    () =>
      new EditorStore({
        catalogue: props.catalogue,
        field: props.field,
        labels: props.labels,
        onChange: () => props.onChange?.()
      })
  );
  onDestroy(() => {
    store.close();
  });

  function openMenu(place: MenuPlace): void {
    returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    menu = place;
  }

  function closeMenu(restore: boolean): void {
    menu = null;
    if (restore) {
      returnTo?.focus();
    }
  }

  $effect(() => {
    store.element = root ?? null;
  });

  setHost(() => ({ ...props, store, openMenu }));

  // Opened here first, because effects never run on a server.
  let opened: unknown;
  function open(value: unknown): void {
    opened = value;
    store.open(value);
  }
  function show(causes: ReadonlyArray<Cause> | undefined): void {
    if (causes) {
      store.show(causes);
    }
  }
  untrack(() => {
    open(props.value);
    show(props.causes);
  });
  $effect.pre(() => {
    const { value } = props;
    untrack(() => {
      if (value !== opened) {
        open(value);
      }
    });
  });
  $effect.pre(() => {
    const { causes } = props;
    untrack(() => {
      show(causes);
    });
  });

  /** The content in canonical form, whether or not it could be saved yet. */
  export function content(): unknown {
    return store.content();
  }

  /** Checks now, and says whether this could be saved. The server still decides. */
  export function check(): boolean {
    return store.check();
  }

  export function undo(): boolean {
    return store.undo();
  }

  export function redo(): boolean {
    return store.redo();
  }

  export function focus(): void {
    const first = store.first();
    if (first) {
      store.focus({ node: first, at: "start" });
    } else {
      root?.querySelector<HTMLElement>("[contenteditable='true'], input, button")?.focus();
    }
  }

  function focusin(event: FocusEvent): void {
    if (event.target instanceof Element) {
      store.select(store.places.nodeOf(event.target));
    }
  }

  /** The block itself, if that and not a field in it has the focus. */
  function framed() {
    const active = document.activeElement;
    return active?.hasAttribute("data-nightfire-frame") && root?.contains(active)
      ? store.places.nodeOf(active)
      : null;
  }

  function capture(event: KeyboardEvent): void {
    // The document has one history, so no field's own may answer.
    if (historyKey(store, event)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function keydown(event: KeyboardEvent): void {
    // ProseMirror claims Escape and does nothing with it.
    const unused =
      event.key === "Escape" &&
      event.target instanceof HTMLElement &&
      event.target.isContentEditable;
    if ((event.defaultPrevented && !unused) || isComposing(event)) {
      return;
    }
    const block = framed();
    const done = block
      ? blockKey(store, block, event, (instead) => {
          const list = listOf(block);
          const anchor = event.target instanceof Element ? event.target : null;
          if (list) {
            openMenu({ list, after: block, instead, anchor });
          }
        })
      : fieldKey(store, event);
    if (done) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function clip(event: ClipboardEvent): void {
    const block = framed();
    if (block && event.clipboardData) {
      event.preventDefault();
      const copied = event.type === "cut" ? store.cut(block) : store.copy(block);
      event.clipboardData.setData(BLOCKS_TYPE, copied.blocks);
      event.clipboardData.setData("text/plain", copied.words);
    }
  }

  function paste(event: ClipboardEvent): void {
    const block = framed();
    if (block && event.clipboardData && !event.defaultPrevented) {
      event.preventDefault();
      store.paste(
        {
          blocks: event.clipboardData.getData(BLOCKS_TYPE),
          ...externalClip(event.clipboardData)
        },
        block
      );
    }
  }

  const count = $derived(store.causes.length);
  function nextProblem(): void {
    const nodes = [...store.problems.keys()].filter((node) =>
      store.problems.get(node)?.some(({ warning }) => !warning)
    );
    const at = store.current ? nodes.indexOf(store.current) : -1;
    const next = nodes[(at + 1) % nodes.length];
    if (next) {
      store.focus({ node: next, at: next.kind === "block" ? "block" : "start" });
    }
  }
</script>

<!-- With no text selected, a browser sends these to the page and not to the block. -->
<svelte:document oncopy={clip} oncut={clip} onpaste={paste} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="nf-editor"
  data-nightfire-editor-tokens
  data-nightfire-editor
  role="group"
  aria-label={props.label ?? "Content"}
  bind:this={root}
  onfocusin={focusin}
  onkeydowncapture={capture}
  onkeydown={keydown}
>
  {#if store.root}
    <EditorBar />
    <div class="nf-editor__page">
      <Fields block={store.root} bare />
    </div>
    <Problems node={store.root} />
    <div class="nf-editor__status">
      <span role="status" data-nightfire-message>{store.message}</span>
      <!-- Always here, because a screen reader says only what changes inside it. -->
      <span class="nf-editor__count" role="status">
        {#if count > 0}
          <button type="button" onclick={nextProblem}>
            {count} {count === 1 ? "thing" : "things"} to fix before this can be saved
          </button>
        {/if}
      </span>
    </div>
  {:else}
    <div role="alert" class="nf-editor__refused">
      <p>This can't be opened here.</p>
      <ul>
        {#each store.causes as cause}
          <li>{cause.detail ?? cause.code}</li>
        {/each}
      </ul>
    </div>
  {/if}
  {#if menu && root}
    <InsertMenu {store} place={menu} {root} onClose={closeMenu} />
  {/if}
</div>

<style>
  .nf-editor {
    background: var(--_nf-color-surface);
    border: 1px solid var(--_nf-color-border-strong);
    border-radius: var(--_nf-radius-control);
    color: var(--_nf-color-text);
    position: relative;
  }
  .nf-editor__page {
    display: grid;
    gap: var(--_nf-space-3);
    grid-template-columns: minmax(0, 1fr);
    padding: var(--_nf-space-3) var(--_nf-space-3) var(--_nf-space-2);
  }
  .nf-editor__status {
    align-items: center;
    color: var(--_nf-color-text-muted);
    display: flex;
    font-size: var(--_nf-font-size-sm);
    gap: var(--_nf-space-3);
    min-height: 2rem;
    padding-inline: var(--_nf-space-3);
  }
  .nf-editor__count {
    order: -1;
  }
  .nf-editor__count:empty {
    margin-inline-end: calc(-1 * var(--_nf-space-3));
  }
  .nf-editor__status button {
    background: none;
    border: 0;
    color: var(--_nf-color-danger);
    cursor: pointer;
    font: inherit;
    padding: 0;
    text-decoration: underline;
  }
  .nf-editor__refused {
    padding: var(--_nf-space-3);
  }
</style>
