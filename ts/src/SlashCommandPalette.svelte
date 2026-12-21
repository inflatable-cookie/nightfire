<script lang="ts">
  import "./styles.css";
  import { onMount } from "svelte";
  import { createStableId } from "./dom";
  import type { NightfireSlashCommand } from "./slash-commands";

  interface Props {
    commands: Array<NightfireSlashCommand>;
    query?: string;
    onQueryChange?: (query: string) => void;
    onSelect: (command: NightfireSlashCommand) => void;
    onClose?: (reason: "outside" | "escape") => void;
  }

  let {
    commands,
    query = "",
    onQueryChange = () => {},
    onSelect,
    onClose = () => {}
  }: Props = $props();

  const listboxId = createStableId("underlay-nightfire-slash-listbox");
  let queryInput: HTMLInputElement | null = $state(null);
  let palette: HTMLDivElement;
  let selectedIndex = $state(0);

  $effect(() => {
    if (commands.length === 0) {
      selectedIndex = 0;
      return;
    }

    selectedIndex = Math.max(0, Math.min(selectedIndex, commands.length - 1));
  });

  function dismiss(event: PointerEvent) {
    if (!event.composedPath().includes(palette)) {
      onClose("outside");
    }
  }

  onMount(() => {
    document.addEventListener("pointerdown", dismiss, true);
    queryInput?.focus();
    queryInput?.select();
    return () => document.removeEventListener("pointerdown", dismiss, true);
  });

  function selectActiveCommand() {
    const command = commands[selectedIndex];
    if (!command) {
      return;
    }

    onSelect(command);
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (commands.length > 0) {
        selectedIndex = (selectedIndex + 1) % commands.length;
      }
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (commands.length > 0) {
        selectedIndex = (selectedIndex - 1 + commands.length) % commands.length;
      }
      return;
    }

    if (event.key === "Enter") {
      // Only the combobox owns Enter. An option button is not tab-reachable
      // (tabindex -1) and activates natively, so Enter can never select a row
      // other than the one the user is on.
      if (event.target !== queryInput) {
        return;
      }
      event.preventDefault();
      selectActiveCommand();
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      onClose("escape");
    }
  }
</script>

<div
  bind:this={palette}
  data-nightfire-editor-tokens
  class="underlay-nightfire-slash-palette"
  role="dialog"
  aria-label="Slash commands"
  tabindex="-1"
  onkeydown={handleKeydown}
>
  <label class="underlay-nightfire-slash-palette__search">
    <span class="underlay-nightfire-slash-palette__label">Filter commands</span>
    <input
      bind:this={queryInput}
      class="underlay-nightfire-slash-palette__input"
      type="text"
      role="combobox"
      aria-expanded="true"
      value={query}
      oninput={(event) => {
        selectedIndex = 0;
        onQueryChange((event.currentTarget as HTMLInputElement).value);
      }}
      aria-controls={listboxId}
      aria-activedescendant={commands[selectedIndex] ? `${listboxId}-${commands[selectedIndex]?.id}` : undefined}
      placeholder="Search block types"
    />
  </label>

  <ul
    id={listboxId}
    class="underlay-nightfire-slash-palette__list"
    role="listbox"
    aria-label="Available slash commands"
  >
    {#if commands.length > 0}
      {#each commands as command, index (command.id)}
        <li role="presentation">
          <button
            id={`${listboxId}-${command.id}`}
            type="button"
            role="option"
            tabindex={-1}
            class:underlay-nightfire-slash-palette__item--selected={index === selectedIndex}
            aria-selected={index === selectedIndex}
            class="underlay-nightfire-slash-palette__item"
            onclick={() => onSelect(command)}
            onfocus={() => {
              selectedIndex = index;
            }}
            onmousemove={() => {
              selectedIndex = index;
            }}
          >
            <span class="underlay-nightfire-slash-palette__item-label">{command.label}</span>
            {#if command.description}
              <span class="underlay-nightfire-slash-palette__item-description">{command.description}</span>
            {/if}
          </button>
        </li>
      {/each}
    {:else}
      <li class="underlay-nightfire-slash-palette__empty" role="presentation" aria-live="polite">
        No matching commands.
      </li>
    {/if}
  </ul>
</div>

<style>
  .underlay-nightfire-slash-palette {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    min-width: 0;
    gap: var(--_nf-space-2);
    padding: var(--_nf-space-3);
    border-radius: var(--_nf-radius-md);
    border: 1px solid var(--_nf-color-border-subtle);
    background: var(--_nf-color-surface);
    box-shadow: 0 18px 45px var(--_nf-palette-shadow-color);
    /* The items inherit, so the palette sets the text colour explicitly: a host
       page that colours its own text must not reach command labels. */
    color: var(--_nf-color-text);
    font-family: var(--poodle-typography-body-family, inherit);
  }

  .underlay-nightfire-slash-palette__search {
    display: grid;
    gap: var(--_nf-space-1);
  }

  .underlay-nightfire-slash-palette__label {
    font-size: calc(1em * var(--_nf-font-scale-xxs));
    color: var(--_nf-color-text-muted);
  }

  .underlay-nightfire-slash-palette__input {
    box-sizing: border-box;
    min-width: 0;
    width: 100%;
    padding: var(--_nf-space-2) var(--_nf-space-3);
    border-radius: var(--_nf-radius-sm);
    border: 1px solid var(--_nf-color-border-strong);
    background: var(--_nf-color-field-bg);
    color: var(--_nf-color-text);
    font-family: inherit;
  }

  .underlay-nightfire-slash-palette__list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--_nf-space-1);
    max-height: 15rem;
    overflow: auto;
  }

  .underlay-nightfire-slash-palette__item {
    width: 100%;
    display: grid;
    gap: 0.15rem;
    text-align: left;
    padding: var(--_nf-space-2) var(--_nf-space-3);
    border: 1px solid transparent;
    border-radius: var(--_nf-radius-sm);
    background: transparent;
    color: inherit;
    font-family: inherit;
    cursor: pointer;
  }

  .underlay-nightfire-slash-palette__item:hover,
  .underlay-nightfire-slash-palette__item.underlay-nightfire-slash-palette__item--selected {
    border-color: color-mix(in srgb, var(--_nf-color-selection) 32%, transparent);
    background: color-mix(in srgb, var(--_nf-color-selection) 14%, transparent);
  }

  .underlay-nightfire-slash-palette__item-label {
    overflow-wrap: anywhere;
    font-weight: 600;
  }

  .underlay-nightfire-slash-palette__item-description,
  .underlay-nightfire-slash-palette__empty {
    overflow-wrap: anywhere;
    font-size: calc(1em * var(--_nf-font-scale-xs));
    color: var(--_nf-color-text-muted);
  }

  .underlay-nightfire-slash-palette__empty {
    padding: var(--_nf-space-2) var(--_nf-space-3);
  }
</style>
