<script lang="ts">
  import { onMount } from "svelte";
  import { createStableId } from "../dom";
  import type { MenuPlace } from "./context";
  import { isComposing } from "./keys";
  import type { EditorNode } from "./nodes.svelte";
  import type { EditorStore } from "./store.svelte";
  import { keyBehind } from "./text-actions";

  let { store, place, root, onClose }: {
    store: EditorStore;
    place: MenuPlace;
    /** The editor, which the menu is placed against. */
    root: HTMLElement;
    onClose: (restore: boolean) => void;
  } = $props();

  const id = createStableId("nightfire-insert");
  let sought = $state("");
  let chosen = $state(0);
  let input: HTMLInputElement;
  let menu: HTMLElement;
  let at = $state({ top: 0, left: 0 });

  // An empty paragraph about to be replaced frees its own place.
  const types = $derived(store.choices(place.list));
  const words = $derived(sought.trim().toLowerCase());
  const found = $derived(
    types.filter(
      (type) => store.typeLabel(type).toLowerCase().includes(words) || type.startsWith(words)
    )
  );

  onMount(() => {
    const edge = root.getBoundingClientRect();
    const anchor = (place.anchor ?? root).getBoundingClientRect();
    at = {
      top: anchor.bottom - edge.top,
      left: Math.max(0, Math.min(anchor.left - edge.left, edge.width - menu.offsetWidth))
    };
    input.focus({ preventScroll: true });
    menu.scrollIntoView?.({ block: "nearest" });
  });

  function insert(type: string | undefined): void {
    if (!type) {
      return;
    }
    // Closing takes the menu's own props away.
    const { list, after, instead } = place;
    const made: EditorNode = store.create(type);
    onClose(false);
    if (instead && store.isHere(instead)) {
      store.replace(instead, made);
    } else {
      const items = store.items(list);
      const index = after ? items.indexOf(after) + 1 : items.length;
      store.insert(list, index, [made]);
    }
  }

  function keydown(event: KeyboardEvent): void {
    event.stopPropagation();
    if (isComposing(event)) {
      return;
    }
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      onClose(true);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const by = event.key === "ArrowDown" ? 1 : -1;
      chosen = found.length === 0 ? 0 : (chosen + by + found.length) % found.length;
      menu.querySelectorAll("[role=option]")[chosen]?.scrollIntoView?.({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      insert(found[chosen]);
    } else if (event.key === "Backspace" && sought === "") {
      onClose(true);
    }
  }

  function beforeinput(event: InputEvent): void {
    const key = keyBehind(event);
    if (!key) {
      return;
    }
    if (key.key === "Enter") {
      event.preventDefault();
      insert(found[chosen]);
    } else if (key.key === "Backspace" && sought === "") {
      event.preventDefault();
      onClose(true);
    }
  }

  function left(event: FocusEvent): void {
    if (!(event.relatedTarget instanceof Node) || !menu.contains(event.relatedTarget)) {
      onClose(false);
    }
  }
</script>

<div
  class="nf-menu"
  bind:this={menu}
  style:top={`${at.top}px`}
  style:left={`${at.left}px`}
  onfocusout={left}
  role="presentation"
>
  <input
    bind:this={input}
    role="combobox"
    aria-label="Add a block"
    aria-expanded="true"
    aria-controls={id}
    aria-activedescendant={found[chosen] ? `${id}-${chosen}` : undefined}
    autocomplete="off"
    placeholder="Find a block"
    value={sought}
    oninput={({ currentTarget }) => { sought = currentTarget.value; chosen = 0; }}
    onkeydown={keydown}
    onbeforeinput={beforeinput}
  />
  <ul role="listbox" {id} aria-label="Blocks">
    {#each found as type, index (type)}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <li
        id={`${id}-${index}`}
        role="option"
        aria-selected={index === chosen}
        onmousedown={(event) => { event.preventDefault(); }}
        onclick={() => { insert(type); }}
      >
        {store.typeLabel(type)}
      </li>
    {/each}
  </ul>
  <p class="nf-menu__none" role="status">
    {found.length === 0 ? "Nothing by that name fits here." : ""}
  </p>
</div>

<style>
  .nf-menu {
    background: var(--_nf-color-surface);
    border: 1px solid var(--_nf-color-border-strong);
    border-radius: var(--_nf-radius-control);
    box-shadow: 0 8px 24px var(--_nf-palette-shadow-color);
    color: var(--_nf-color-text);
    display: grid;
    max-height: 18rem;
    min-width: 14rem;
    overflow: hidden;
    position: absolute;
    z-index: 5;
  }
  input {
    background: transparent;
    border: 0;
    border-block-end: 1px solid var(--_nf-color-border-subtle);
    color: inherit;
    font: inherit;
    outline: none;
    padding: var(--_nf-space-2);
  }
  ul {
    list-style: none;
    margin: 0;
    max-height: 15rem;
    overflow-y: auto;
    padding: var(--_nf-space-1);
  }
  li {
    border-radius: var(--_nf-radius-sm);
    cursor: pointer;
    padding: var(--_nf-space-1) var(--_nf-space-2);
  }
  li[aria-selected="true"],
  li[role="option"]:hover {
    background: var(--_nf-color-field-bg);
  }
  .nf-menu__none {
    color: var(--_nf-color-text-muted);
    margin: 0;
    padding: 0 var(--_nf-space-3) var(--_nf-space-2);
  }
  /* Not hidden: a screen reader says only what changes in something it can see. */
  .nf-menu__none:empty {
    padding: 0;
  }
</style>
