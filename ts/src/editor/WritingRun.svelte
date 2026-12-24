<script lang="ts">
  // Neighbouring paragraphs and headings in one child field, written as one text.
  import { untrack } from "svelte";
  import type { Caret } from "./caret";
  import { getHost } from "./context";
  import { EditorNode, withValues } from "./nodes.svelte";
  import type { NodeState } from "./nodes.svelte";
  import { pasteRun } from "./paste";
  import { isComposing } from "./keys";
  import Problems from "./Problems.svelte";
  import type { FocusTarget } from "./store.svelte";
  import { keyBehind, textKey } from "./text-actions";
  import { lineOf, pair } from "./writing";
  import type { Line } from "./writing";
  import WritingSurface from "./WritingSurface.svelte";
  import { blockOf } from "./tree";
  import type { List } from "./tree";

  let { list, blocks, label, afterBlock }: {
    list: List;
    /** The run's blocks, or none where the field is empty. */
    blocks: ReadonlyArray<EditorNode>;
    label: string;
    afterBlock?: EditorNode;
  } = $props();

  const host = getHost();
  const store = $derived(host().store);
  let surface = $state<ReturnType<typeof WritingSurface>>();
  let wrapper: HTMLElement;
  let places = $state.raw<ReadonlyArray<{ top: number; height: number }>>([]);

  const lines = $derived(blocks.map(lineOf));

  function stateFor(line: Line, state?: NodeState): NodeState {
    const type = store.declarations.current(line.level > 0 ? "heading" : "paragraph");
    const data = store.declarations.block(type);
    const base = state ?? { id: undefined, values: {} };
    return withValues(
      { ...base, type, ids: data?.ids, fields: data?.fields ?? [] },
      { text: line.pieces, level: line.level > 0 ? line.level : undefined }
    );
  }

  function target(nodes: ReadonlyArray<EditorNode>, caret: Caret | null): FocusTarget | null {
    const node = caret ? nodes[caret.line] : undefined;
    return node && caret ? { node, at: caret.to } : null;
  }

  function write(next: Array<Line>, before: Caret | null, after: Caret | null): void {
    const now = blocks.map(lineOf);
    const items = store.items(list);
    const start = blocks[0] ? items.indexOf(blocks[0]) : afterBlock ? items.indexOf(afterBlock) + 1 : 0;
    const alone = blocks.length === items.length;
    // One empty paragraph is how an empty field looks.
    if (alone && next.length === 1 && next[0]?.level === 0 && next[0].pieces.length === 0) {
      if (blocks.length > 0) {
        store.change(new Map([[list.node, withValues(list.node.state, { [list.field]: [] })]]), {
          from: target(blocks, before),
          typed: true
        });
      }
      return;
    }
    const states = new Map<EditorNode, NodeState>();
    const kept = pair(now, next).map((from, index) => {
      const line = next[index] ?? { level: 0, pieces: [] };
      const old = from === null ? undefined : blocks[from];
      if (!old) {
        return new EditorNode("block", stateFor(line));
      }
      if (JSON.stringify(line) !== JSON.stringify(now[from ?? 0])) {
        states.set(old, stateFor(line, old.state));
      }
      return old;
    });
    const moved = kept.length !== blocks.length || kept.some((node, at) => node !== blocks[at]);
    if (moved) {
      const whole = [...items];
      whole.splice(start, blocks.length, ...kept);
      states.set(list.node, withValues(list.node.state, { [list.field]: whole }));
    }
    const [typed] = states.keys();
    // The first letter in an empty field makes its paragraph, and is still typing.
    const [made] = blocks.length === 0 && kept.length === 1 ? kept : [];
    const merge = moved ? made : states.size === 1 ? typed : undefined;
    const at = target(kept, after);
    store.change(states, {
      from: afterBlock ? { node: afterBlock, at: "after" } : target(blocks, before),
      ...(afterBlock && at ? { focus: at } : {}),
      typed: !afterBlock,
      ...(merge ? { merge: `${merge.key}.text` } : {})
    });
    store.settle(at);
  }

  function follow(caret: Caret): void {
    store.caret = caret;
    store.select(blocks[caret.line] ?? afterBlock ?? blockOf(list.node));
  }

  $effect(() => {
    const here = surface;
    const nodes = blocks;
    const forget = nodes.map((node, line) =>
      store.places.registerEntry(node, (at) => here?.focusAt(line, at) ?? false)
    );
    if (nodes.length === 0) {
      forget.push(store.places.registerEmpty(list, () => here?.focusAt(0, "start") ?? false));
    }
    return () => {
      forget.forEach((stop) => {
        stop();
      });
    };
  });

  // Each block's frame lies over its paragraph, and follows it as the text wraps.
  function measure(): void {
    const top = wrapper.getBoundingClientRect().top;
    const next = blocks.map((_, line) => {
      const box = surface?.lineElement(line)?.getBoundingClientRect();
      return { top: (box?.top ?? top) - top, height: box?.height ?? 0 };
    });
    if (JSON.stringify(next) !== JSON.stringify(untrack(() => places))) {
      places = next;
    }
  }

  $effect(() => {
    void blocks;
    void lines;
    void surface;
    measure();
  });

  $effect(() => {
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(wrapper);
    return () => {
      observer.disconnect();
    };
  });

  function keydown(event: KeyboardEvent): void {
    const caret = surface?.caret();
    const node = caret ? (blocks[caret.line] ?? null) : null;
    const { target: at } = event;
    if (!caret || isComposing(event) || !(at instanceof HTMLElement) || !at.isContentEditable) {
      return;
    }
    const empty = node === null || node.pieces("text").length === 0;
    if (event.key === "/" && empty) {
      event.preventDefault();
      event.stopPropagation();
      host().openMenu({
        list,
        after: node ?? afterBlock ?? null,
        instead: node ?? undefined,
        anchor: surface?.lineElement(caret.line) ?? null
      });
    } else if (textKey(store, list, node, caret, Math.max(1, blocks.length), event)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function beforeinput(event: InputEvent): void {
    const caret = surface?.caret();
    const key = keyBehind(event);
    if (!caret || !key) {
      return;
    }
    const node = blocks[caret.line] ?? null;
    if (key.key === "/" && (node === null || node.pieces("text").length === 0)) {
      event.preventDefault();
      event.stopPropagation();
      host().openMenu({
        list,
        after: node ?? afterBlock ?? null,
        instead: node ?? undefined,
        anchor: surface?.lineElement(caret.line) ?? null
      });
    } else if (textKey(store, list, node, caret, Math.max(1, blocks.length), key)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function left(event: FocusEvent): void {
    const block = afterBlock;
    if (block && !(event.relatedTarget instanceof Node && wrapper.contains(event.relatedTarget))) {
      setTimeout(() => {
        if (store.afterPaste === block && !wrapper?.contains(document.activeElement)) {
          store.afterPaste = null;
        }
      });
    }
  }

  function frame(node: EditorNode) {
    return (element: HTMLElement) => store.places.registerFrame(node, element);
  }
</script>

<div
  class="nf-run"
  bind:this={wrapper}
  role="presentation"
  onfocusout={left}
  onkeydowncapture={keydown}
  onbeforeinputcapture={beforeinput}
>
  <WritingSurface
    bind:this={surface}
    {lines}
    {label}
    placeholder={blocks.length === 0 ? "Write, or press / to add a block" : undefined}
    onLines={write}
    onPaste={(clip, range) => { pasteRun(store, list, blocks, range, clip, afterBlock); }}
    onCaret={follow}
  />
  {#each blocks as node, line (node.key)}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div
      class="nf-run__frame"
      data-nightfire-frame
      data-nightfire-text
      role="listitem"
      tabindex={store.current === node ? 0 : -1}
      aria-label={store.describe(node)}
      style:top={`${places[line]?.top ?? 0}px`}
      style:height={`${places[line]?.height ?? 0}px`}
      {@attach frame(node)}
    ></div>
  {/each}
</div>
{#each blocks as node (node.key)}
  <Problems {node} named />
{/each}

<style>
  .nf-run {
    position: relative;
  }
  .nf-run__frame {
    border-radius: var(--_nf-radius-sm);
    inset-inline: calc(-1 * var(--_nf-space-1));
    pointer-events: none;
    position: absolute;
  }
  .nf-run__frame:focus {
    background: color-mix(in srgb, var(--_nf-color-selection) 10%, transparent);
    outline: 2px solid var(--_nf-color-focus);
  }
</style>
