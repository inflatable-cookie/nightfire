<script lang="ts">
  // A sentence as a row of text boxes, with everything that isn't plain text as a
  // chip between them.
  import { IconButton } from "@inflatable-cookie/poodle-svelte";
  import { tick } from "svelte";
  import type { StyledText } from "../generated/types";
  import BlockFrame from "./BlockFrame.svelte";
  import { getHost } from "./context";
  import { isComposing } from "./keys";
  import { EditorNode, STYLES, joined, styled, stylesOf, wordsOf } from "./nodes.svelte";
  import type { Piece } from "./nodes.svelte";
  import { externalClip, pasteInline, pasteRun } from "./paste";
  import { listOf } from "./tree";
  import type { List } from "./tree";
  import { isText, length, plainWords, slice, toggleStyle } from "./writing";
  import { joinBefore, keyBehind, splitParagraph } from "./text-actions";
  import type { Key } from "./text-actions";

  type Style = StyledText["styles"][number];
  /** A box or chip. An empty box stands where text could go between two chips. */
  type Slot = { piece: Piece; at: number; empty: boolean };

  let { list, label, onHold }: {
    list: List;
    label: string;
    onHold?: (held: boolean) => void;
  } = $props();

  const host = getHost();
  const store = $derived(host().store);
  let row: HTMLElement;

  const pieces = $derived(store.items(list));
  const slots = $derived.by(() => {
    const found: Array<Slot> = [];
    let open = true;
    for (const [at, piece] of pieces.entries()) {
      const words = wordsOf(piece) !== null;
      if (!words && open) {
        found.push({ piece: "", at, empty: true });
      }
      found.push({ piece, at, empty: false });
      open = !words;
    }
    if (open) {
      found.push({ piece: "", at: pieces.length, empty: true });
    }
    return found;
  });

  const NAMES: Record<Style, string> = {
    strong: "Bold",
    emphasis: "Italic",
    strike: "Strike",
    code: "Code",
    superscript: "Raised",
    subscript: "Lowered"
  };

  // The selection in the last box used, counted along the whole sentence.
  let chosen = $state<{ from: number; to: number }>({ from: 0, to: 0 });
  const outer = $derived(listOf(list.node));
  const inlineBlocks = $derived(store.choices(list));

  function save(next: ReadonlyArray<Piece>, merge = false): void {
    store.set(list.node, list.field, joined(next), { merge });
  }

  function startOf(at: number): number {
    return length(pieces.slice(0, at));
  }

  function put(slot: Slot, piece: Piece | null, merge = false): void {
    const next = [...pieces];
    next.splice(slot.at, slot.empty ? 0 : 1, ...(piece === null ? [] : [piece]));
    save(next, merge);
  }

  function note(box: HTMLTextAreaElement): void {
    const start = Number(box.dataset.start);
    chosen = { from: start + box.selectionStart, to: start + box.selectionEnd };
    store.caret = { line: 0, ...chosen };
  }

  /** Puts the caret at a place in the sentence, or selects from `since` to there. */
  export async function focusAt(at: "start" | "end" | number, since?: number): Promise<void> {
    await tick();
    const boxes = [...row.querySelectorAll<HTMLTextAreaElement>("textarea[data-start]")];
    const place = at === "start" ? 0 : at === "end" ? Number.POSITIVE_INFINITY : at;
    const box =
      boxes.find((each) => place <= Number(each.dataset.start) + each.value.length) ?? boxes.at(-1);
    // Taking the focus replaces this.
    const { caret } = store;
    if (box) {
      box.focus();
      const start = Number(box.dataset.start);
      const inside = (value: number) => Math.max(0, Math.min(box.value.length, value - start));
      // Keeps a selection made in the writing surface, to style it here.
      const from = since ?? (caret && caret.to === place ? caret.from : place);
      box.setSelectionRange(inside(from), inside(place));
      // WebKit sends no event for a caret put somewhere, only for a selection.
      note(box);
    }
  }

  function toggle(style: Style): void {
    const { from, to } = chosen;
    if (from === to) {
      // With nothing selected, the whole box changes.
      const slot = slots.find(
        ({ at, empty, piece }) =>
          !empty && wordsOf(piece) !== null && from <= startOf(at) + length([piece])
      );
      if (slot) {
        const start = startOf(slot.at);
        save(toggleStyle(pieces, start, start + length([slot.piece]), style));
      }
    } else {
      save(toggleStyle(pieces, from, to, style));
    }
    void focusAt(to, from);
  }

  function add(piece: Piece): void {
    const { from, to } = chosen;
    save([...slice(pieces, 0, from), piece, ...slice(pieces, to)]);
    if (piece instanceof EditorNode) {
      store.focus({ node: piece, at: "start" });
    } else {
      void focusChip(piece);
    }
  }

  async function focusChip(piece: Piece): Promise<void> {
    await tick();
    const at = pieces.indexOf(piece);
    const chip = row.querySelector<HTMLElement>(`[data-chip="${at}"]`);
    (chip?.querySelector<HTMLElement>("input") ?? chip?.querySelector("button"))?.focus();
  }

  function link(): void {
    const { from, to } = chosen;
    const inside = slice(pieces, from, to).filter((piece) => wordsOf(piece) !== null);
    const text = inside.length > 0 ? plainWords(inside) : "link";
    add({ link: "", text });
  }

  /** Moves a chip past the words beside it, one piece at a time. */
  function shift(slot: Slot, by: -1 | 1): void {
    const to = slot.at + by;
    if (to < 0 || to >= pieces.length) {
      store.say(by < 0 ? "Already first" : "Already last");
      return;
    }
    const { piece } = slot;
    const next = [...pieces];
    next.splice(slot.at, 1);
    next.splice(to, 0, piece);
    save(next);
    void focusChip(piece);
  }

  function dropChip(slot: Slot): void {
    const at = startOf(slot.at);
    put(slot, null);
    void focusAt(at);
  }

  /** An edit one key makes, whether a keyboard named it or the browser only said what it does. */
  function act(event: Event, key: Key, box: HTMLTextAreaElement, slot: Slot): boolean {
    const { selectionStart: from, selectionEnd: to, value } = box;
    const start = startOf(slot.at);
    if (key.key === "Enter") {
      event.preventDefault();
      splitParagraph(store, list, start + from, start + to);
      return true;
    }
    if (key.key === "Backspace" && to === 0) {
      if (start === 0 && isText(list.node) && outer) {
        if (joinBefore(store, outer, list.node)) {
          event.preventDefault();
          event.stopPropagation();
          return true;
        }
        return false;
      }
      if (start > 0) {
        event.preventDefault();
        event.stopPropagation();
        save([...slice(pieces, 0, start - 1), ...slice(pieces, start)]);
        void focusAt(start - 1);
        return true;
      }
      return false;
    }
    if (key.key === "Delete" && from === value.length && start + from < length(pieces)) {
      event.preventDefault();
      const at = start + from;
      save([...slice(pieces, 0, at), ...slice(pieces, at + 1)]);
      void focusAt(at);
      return true;
    }
    return false;
  }

  function keydown(event: KeyboardEvent, slot: Slot): void {
    const box = event.currentTarget;
    if (!(box instanceof HTMLTextAreaElement) || isComposing(event)) {
      return;
    }
    if (act(event, event, box, slot)) {
      return;
    }
    const { selectionStart: from, selectionEnd: to, value } = box;
    const start = startOf(slot.at);
    if (event.key === "ArrowLeft" && to === 0 && start > 0 && !event.altKey) {
      event.preventDefault();
      void focusAt(start - 1);
    } else if (event.key === "ArrowRight" && from === value.length && !event.altKey) {
      if (start + value.length < length(pieces)) {
        event.preventDefault();
        void focusAt(start + value.length + 1);
      }
    }
  }

  function beforeinput(event: InputEvent, slot: Slot): void {
    const box = event.currentTarget;
    const key = keyBehind(event);
    if (!(box instanceof HTMLTextAreaElement) || !key) {
      return;
    }
    act(event, key, box, slot);
  }

  function paste(event: ClipboardEvent, slot: Slot): void {
    const box = event.currentTarget;
    if (!(box instanceof HTMLTextAreaElement) || !event.clipboardData) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const clip = externalClip(event.clipboardData);
    const start = startOf(slot.at);
    const from = start + box.selectionStart;
    const to = start + box.selectionEnd;
    const outer = isText(list.node) ? listOf(list.node) : null;
    if (outer?.kind.kind === "children") {
      pasteRun(store, outer, [list.node], { line: 0, endLine: 0, from, to }, clip);
    } else {
      pasteInline(store, list, clip, from, to);
    }
  }

  /** A button leaves the focus where it is. WebKit would give it to the block. */
  function keepFocus(event: MouseEvent): void {
    if (event.target instanceof Element && event.target.closest("button")) {
      event.preventDefault();
    }
  }

  function nameChip(piece: Piece): string {
    if (typeof piece === "string" || piece instanceof EditorNode || "styles" in piece) {
      return "Piece";
    }
    return "math" in piece ? "Maths" : "link" in piece ? "Link" : "Line break";
  }

  function chipKeys(event: KeyboardEvent, slot: Slot): void {
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      event.stopPropagation();
      shift(slot, event.key === "ArrowUp" ? -1 : 1);
    }
  }

  /** Lets go once the focus is really elsewhere. A change takes it out and puts it back. */
  function left(event: FocusEvent): void {
    if (!(event.relatedTarget instanceof Node) || !row.contains(event.relatedTarget)) {
      setTimeout(() => {
        if (row && !row.contains(document.activeElement)) {
          onHold?.(false);
        }
      });
    }
  }

  function enter(at: "start" | "end" | number): boolean {
    void focusAt(at);
    return true;
  }

  $effect(() => {
    const own = store.places.registerEntry(list.node, enter, list.field);
    // A caption is not the way into its image, but a paragraph is only its words.
    const block = isText(list.node) ? store.places.registerEntry(list.node, enter) : undefined;
    return () => { own(); block?.(); };
  });
</script>

<div
  class="nf-pieces"
  role="group"
  aria-label={label}
  bind:this={row}
  onfocusin={() => { onHold?.(true); }}
  onfocusout={left}
>
  <div class="nf-pieces__row">
    {#each slots as slot, index (slot.piece instanceof EditorNode ? slot.piece.key : `${index}`)}
      {@const words = wordsOf(slot.piece)}
      {#if words !== null}
        <textarea
          class="nf-pieces__text"
          class:nf-pieces__text--empty={words === ""}
          data-start={startOf(slot.at)}
          data-styles={stylesOf(slot.piece).join(" ")}
          aria-label={[label, ...stylesOf(slot.piece).map((style) => NAMES[style])].join(", ")}
          rows="1"
          cols={Math.max(1, words.length + 1)}
          value={words}
          oninput={({ currentTarget }) => {
            put(slot, styled(currentTarget.value.replaceAll("\n", " "), stylesOf(slot.piece)), true);
            note(currentTarget);
          }}
          onselect={({ currentTarget }) => { note(currentTarget); }}
          onkeyup={({ currentTarget }) => { note(currentTarget); }}
          onpointerup={({ currentTarget }) => { note(currentTarget); }}
          onfocus={({ currentTarget }) => { note(currentTarget); }}
          onkeydown={(event) => { keydown(event, slot); }}
          onbeforeinput={(event) => { beforeinput(event, slot); }}
          onpaste={(event) => { paste(event, slot); }}
        ></textarea>
      {:else if slot.piece instanceof EditorNode}
        <BlockFrame node={slot.piece} inline />
      {:else if typeof slot.piece !== "string"}
        {@const piece = slot.piece}
        {@const chip = nameChip(piece)}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <span
          class="nf-pieces__chip"
          role="group"
          aria-label={chip}
          data-chip={slot.at}
          onmousedown={keepFocus}
          onkeydown={(event) => { chipKeys(event, slot); }}
        >
          {#if "math" in piece}
            <input
              aria-label="Maths, as TeX"
              placeholder="TeX"
              size={Math.max(4, piece.math.length)}
              value={piece.math}
              oninput={({ currentTarget }) => { put(slot, { math: currentTarget.value }, true); }}
            />
            {@const Maths = host().maths}
            {#if Maths && piece.math}<Maths tex={piece.math} display={false} />{/if}
          {:else if "link" in piece}
            {#if typeof piece.text === "string"}
              <input
                aria-label="Link text"
                size={Math.max(4, piece.text.length)}
                value={piece.text}
                oninput={({ currentTarget }) => {
                  put(slot, { link: piece.link, text: currentTarget.value }, true);
                }}
              />
            {:else}
              <span>{plainWords(piece.text)}</span>
            {/if}
            <input
              aria-label="Link address"
              placeholder="https://"
              size={Math.max(8, piece.link.length)}
              value={piece.link}
              oninput={({ currentTarget }) => {
                put(slot, { link: currentTarget.value, text: piece.text }, true);
              }}
            />
          {:else}
            <span aria-hidden="true">↵</span>
          {/if}
          <IconButton icon="arrow-left" ariaLabel={`Move ${chip.toLowerCase()} left`} size="xs" variant="ghost"
            onClick={() => { shift(slot, -1); }} />
          <IconButton icon="arrow-right" ariaLabel={`Move ${chip.toLowerCase()} right`} size="xs" variant="ghost"
            onClick={() => { shift(slot, 1); }} />
          <IconButton icon="x" ariaLabel={`Remove ${chip.toLowerCase()}`} size="xs" variant="ghost"
            onClick={() => { dropChip(slot); }} />
        </span>
      {/if}
    {/each}
  </div>
  <div class="nf-pieces__tools" role="group" aria-label="Styles and pieces">
    {#each STYLES as style}
      <button type="button" onmousedown={(event) => { event.preventDefault(); }}
        onclick={() => { toggle(style); }}>{NAMES[style]}</button>
    {/each}
    <button type="button" onmousedown={(event) => { event.preventDefault(); }}
      onclick={link}>Link</button>
    <button type="button" onmousedown={(event) => { event.preventDefault(); }}
      onclick={() => { add({ math: "" }); }}>Maths</button>
    <button type="button" onmousedown={(event) => { event.preventDefault(); }}
      onclick={() => { add({ break: true }); }}>Line break</button>
    {#each inlineBlocks as type}
      <button type="button" onmousedown={(event) => { event.preventDefault(); }}
        onclick={() => { add(store.create(type)); }}>{store.typeLabel(type)}</button>
    {/each}
  </div>
</div>

<style>
  .nf-pieces {
    border: 1px solid var(--_nf-color-border-subtle);
    border-radius: var(--_nf-radius-control);
    display: grid;
  }
  .nf-pieces:focus-within {
    border-color: var(--_nf-color-focus);
  }
  .nf-pieces__row {
    align-items: center;
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    padding: var(--_nf-space-1);
  }
  .nf-pieces__text {
    background: transparent;
    border: 0;
    border-radius: var(--_nf-radius-sm);
    color: inherit;
    field-sizing: content;
    font: inherit;
    max-width: 100%;
    min-width: 0.75ch;
    outline: none;
    padding: 0.15em 1px;
    resize: none;
  }
  .nf-pieces__text:focus {
    background: var(--_nf-color-field-bg);
  }
  .nf-pieces__text--empty {
    border-inline-start: 1px dashed var(--_nf-color-border-subtle);
  }
  .nf-pieces__text[data-styles~="strong"] {
    font-weight: 700;
  }
  .nf-pieces__text[data-styles~="emphasis"] {
    font-style: italic;
  }
  .nf-pieces__text[data-styles~="strike"] {
    text-decoration: line-through;
  }
  .nf-pieces__text[data-styles~="code"] {
    font-family: var(--_nf-font-mono);
  }
  .nf-pieces__text:is([data-styles~="superscript"], [data-styles~="subscript"]) {
    font-size: 0.75em;
  }
  .nf-pieces__text[data-styles~="superscript"] {
    transform: translateY(-0.4em);
  }
  .nf-pieces__text[data-styles~="subscript"] {
    transform: translateY(0.4em);
  }
  .nf-pieces__chip {
    align-items: center;
    background: var(--_nf-color-field-bg);
    border: 1px solid var(--_nf-color-border-subtle);
    border-radius: var(--_nf-radius-control);
    display: inline-flex;
    gap: 2px;
    padding-inline: var(--_nf-space-1);
  }
  .nf-pieces__chip input {
    background: var(--_nf-color-surface);
    border: 1px solid var(--_nf-color-border-subtle);
    border-radius: var(--_nf-radius-sm);
    color: inherit;
    font: inherit;
    font-family: var(--_nf-font-mono);
    font-size: 0.85em;
  }
  .nf-pieces__tools {
    border-block-start: 1px solid var(--_nf-color-border-subtle);
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    padding: 2px;
    visibility: hidden;
  }
  .nf-pieces:focus-within .nf-pieces__tools {
    visibility: visible;
  }
  .nf-pieces__tools button {
    background: none;
    border: 0;
    border-radius: var(--_nf-radius-sm);
    color: inherit;
    cursor: pointer;
    font: inherit;
    font-size: var(--_nf-font-size-sm);
    padding: 0.2em 0.5em;
  }
  .nf-pieces__tools button:hover {
    background: var(--_nf-color-field-bg);
  }
</style>
