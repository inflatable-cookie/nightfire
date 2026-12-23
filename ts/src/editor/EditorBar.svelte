<script lang="ts">
  // Every action on the current block, for people who don't use the keys.
  import { IconButton, Select } from "@inflatable-cookie/poodle-svelte";
  import { getHost } from "./context";
  import { withValues } from "./nodes.svelte";
  import type { EditorNode } from "./nodes.svelte";
  import { isText } from "./writing";
  import { listOf } from "./tree";

  const host = getHost();
  const store = $derived(host().store);
  const node = $derived(store.current);
  const list = $derived(node && listOf(node));
  const out = $derived(node && store.across(node, -1));
  const into = $derived(node && store.across(node, 1));
  let bar: HTMLElement;

  type Action = {
    /** Shown as words where Poodle has no picture for it. */
    icon?: string;
    label: string;
    on: boolean;
    run: (event: MouseEvent) => void;
  };

  const across = (to: typeof out, way: string): string =>
    to?.into ? `Move into ${store.label(to.into)} ${way}` : `Move out, ${way}`;

  function withNode(run: (block: EditorNode) => void): () => void {
    return () => {
      if (node) {
        run(node);
      }
    };
  }

  const groups = $derived.by((): Array<Array<Action>> => [
    [
      { icon: "undo", label: "Undo", on: store.canUndo, run: () => { store.undo(); } },
      { icon: "redo", label: "Redo", on: store.canRedo, run: () => { store.redo(); } }
    ],
    [
      {
        icon: "plus",
        label: "Add a block",
        on: list !== null && store.choices(list).length > 0,
        run: (event) => {
          if (list && node) {
            const anchor = event.currentTarget instanceof Element ? event.currentTarget : null;
            host().openMenu({ list, after: node, anchor });
          }
        }
      }
    ],
    [
      {
        icon: "arrow-up",
        label: "Move up",
        on: node !== null && store.canMove(node, -1),
        run: withNode((block) => { store.move(block, -1); })
      },
      {
        icon: "arrow-down",
        label: "Move down",
        on: node !== null && store.canMove(node, 1),
        run: withNode((block) => { store.move(block, 1); })
      },
      {
        icon: "chevron-up",
        label: across(out, "above"),
        on: out !== null,
        run: withNode((block) => { store.step(block, -1); })
      },
      {
        icon: "chevron-down",
        label: across(into, "below"),
        on: into !== null,
        run: withNode((block) => { store.step(block, 1); })
      }
    ],
    [
      {
        label: "Duplicate",
        on: node !== null,
        run: withNode((block) => { store.duplicate(block); })
      },
      {
        icon: "copy",
        label: "Copy",
        on: node !== null,
        run: withNode((block) => { store.share(store.copy(block)); })
      },
      {
        label: "Cut",
        on: node !== null,
        run: withNode((block) => { store.share(store.cut(block)); })
      },
      {
        label: "Paste",
        on: store.clip !== null,
        run: () => {
          if (store.clip) {
            store.paste(store.clip);
          }
        }
      },
      {
        icon: "trash",
        label: "Delete",
        on: node !== null,
        run: withNode((block) => { store.remove(block); })
      }
    ],
    [
      {
        label: "Add an ID",
        on: node !== null && !node.state.sealed && node.state.id === undefined,
        run: withNode((block) => {
          store.giveId(block);
          store.focusBlock(block);
        })
      }
    ]
  ]);

  const level = $derived(node && isText(node) ? String(node.state.values.level ?? 0) : null);
  const levels = $derived.by(() => {
    const choices = list ? store.typesFor(list) : [];
    return [
      { value: "0", label: "Paragraph" },
      ...(choices.some((type) => type.startsWith("heading@"))
        ? [1, 2, 3, 4, 5, 6].map((each) => ({ value: String(each), label: `Heading ${each}` }))
        : [])
    ];
  });

  function setLevel(value: string): void {
    if (!node || value === level) {
      return;
    }
    const type = store.declarations.current(value === "0" ? "paragraph" : "heading");
    const data = store.declarations.block(type);
    const state = withValues(
      { ...node.state, type, ids: data?.ids, fields: data?.fields ?? [] },
      { level: value === "0" ? undefined : Number(value) }
    );
    store.change(new Map([[node, state]]), { focus: { node, at: store.caret?.to ?? "end" } });
  }

  function moreStyles(): void {
    if (node) {
      store.standAlone(node);
    }
  }

  // One stop in the tab order; the arrows move along it.
  let stop = $state(0);
  function keydown(event: KeyboardEvent): void {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }
    const buttons = [...bar.querySelectorAll<HTMLButtonElement>("button:not([disabled])")];
    const at = [...buttons].findIndex((button) => button.matches(":focus"));
    if (at === -1) {
      return;
    }
    event.preventDefault();
    const next = buttons[(at + (event.key === "ArrowLeft" ? -1 : 1) + buttons.length) % buttons.length];
    stop = Number(next?.dataset.stop ?? 0);
    next?.focus();
  }
  const actions = $derived(groups.flat());
  const firstOn = $derived(actions.findIndex((action) => action.on));
  const tabStop = $derived(actions[stop]?.on ? stop : firstOn);
</script>

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div
  class="nf-bar"
  role="toolbar"
  aria-label="Block actions"
  bind:this={bar}
  onkeydown={keydown}
>
  <!-- Pressing a button must not take the focus out of the text first. -->
  {#each groups as group}
    <div class="nf-bar__group" role="presentation" onmousedown={(event) => { event.preventDefault(); }}>
      {#each group as action (action.label)}
        {@const at = actions.indexOf(action)}
        {#if action.icon}
          <IconButton
            icon={action.icon}
            ariaLabel={action.label}
            tooltip={action.label}
            size="sm"
            variant="ghost"
            disabled={!action.on}
            tabindex={at === tabStop ? 0 : -1}
            data-stop={at}
            onClick={action.run}
          />
        {:else}
          <button
            class="nf-bar__words"
            type="button"
            disabled={!action.on}
            tabindex={at === tabStop ? 0 : -1}
            data-stop={at}
            onclick={action.run}
          >
            {action.label}
          </button>
        {/if}
      {/each}
    </div>
  {/each}
  <!-- These stay when they don't apply, or the page would move under a click. -->
  <div class="nf-bar__group">
    <Select
      native
      size="sm"
      ariaLabel="Text style"
      value={level ?? "0"}
      options={levels}
      disabled={level === null || levels.length < 2}
      onValueChange={setLevel}
    />
    <button
      class="nf-bar__words"
      type="button"
      disabled={node === null || !isText(node) || store.apart === node}
      tabindex="-1"
      data-stop={actions.length}
      onmousedown={(event) => { event.preventDefault(); }}
      onclick={moreStyles}
    >
      More styles
    </button>
  </div>
  <span class="nf-bar__where">{node ? store.describe(node) : ""}</span>
</div>

<style>
  .nf-bar {
    align-items: center;
    background: var(--_nf-color-surface);
    border-block-end: 1px solid var(--_nf-color-border-subtle);
    display: flex;
    flex-wrap: wrap;
    gap: var(--_nf-space-1);
    inset-block-start: var(--_nf-bar-top);
    padding: var(--_nf-space-1);
    position: sticky;
    z-index: 4;
  }
  .nf-bar__group {
    display: flex;
  }
  .nf-bar__group + .nf-bar__group {
    border-inline-start: 1px solid var(--_nf-color-border-subtle);
    padding-inline-start: var(--_nf-space-1);
  }
  .nf-bar__words:disabled {
    cursor: default;
    opacity: 0.45;
  }
  .nf-bar__words {
    background: none;
    border: 0;
    color: inherit;
    cursor: pointer;
    font: inherit;
    font-size: var(--_nf-font-size-sm);
  }
  .nf-bar__where {
    color: var(--_nf-color-text-muted);
    font-size: var(--_nf-font-size-sm);
    flex-basis: 100%;
    min-height: 1.5em;
    padding-inline: var(--_nf-space-2);
  }
</style>
