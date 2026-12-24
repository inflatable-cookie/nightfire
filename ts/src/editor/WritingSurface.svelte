<script lang="ts">
  import { RichTextEditor } from "@inflatable-cookie/poodle-svelte/rich-text";
  import { onMount } from "svelte";
  import { readCaret, readTextRange, writeCaret } from "./caret";
  import type { Caret, TextRange } from "./caret";
  import { externalClip } from "./paste";
  import type { ExternalClip } from "./paste";
  import { isComposing } from "./keys";
  import { fromDoc, toDoc } from "./writing";
  import type { Line } from "./writing";

  type Doc = ReturnType<typeof toDoc>;

  interface Props {
    lines: ReadonlyArray<Line>;
    label: string;
    placeholder?: string;
    /** One line of text, with no headings. */
    single?: boolean;
    onLines: (lines: Array<Line>, before: Caret | null, after: Caret | null) => void;
    onPaste: (clip: ExternalClip, range: TextRange) => void;
    onCaret?: (caret: Caret) => void;
  }

  let { lines, label, placeholder, single = false, onLines, onPaste, onCaret }: Props = $props();

  let host: HTMLElement;
  // What the surface shows. A change made elsewhere replaces it; its own doesn't,
  // because that would lose the caret.
  let shown = "";
  let doc = $state.raw<Doc>(toDoc([]));
  let last: Caret | null = null;
  let selecting = $state(false);
  let toolsTop = $state(0);
  let toolsLeft = $state(0);
  let toolsBelow = $state(false);

  $effect.pre(() => {
    const next = JSON.stringify(lines);
    if (next !== shown) {
      shown = next;
      doc = toDoc(lines);
    }
  });

  // Poodle reads the label once, and an item's changes as it moves.
  $effect(() => {
    surface()?.setAttribute("aria-label", label);
  });

  const surface = (): HTMLElement | null => host.querySelector<HTMLElement>(".ProseMirror");

  export function caret(): Caret | null {
    const root = surface();
    return root && readCaret(root);
  }

  /** The element that holds one line. */
  export function lineElement(line: number): HTMLElement | null {
    const element = surface()?.children[line];
    return element instanceof HTMLElement ? element : null;
  }

  /** Puts the caret in a line and tells ProseMirror now, before any key. */
  function say(root: HTMLElement, line: number, at: number): void {
    writeCaret(root, line, at);
    document.dispatchEvent(new Event("selectionchange"));
  }

  export function focusAt(line: number, at: "start" | "end" | number): boolean {
    const root = surface();
    const element = root?.children[line];
    if (!root || !element) {
      return false;
    }
    root.focus();
    const place = at === "start" ? 0 : at === "end" ? Number.POSITIVE_INFINITY : at;
    // ProseMirror keeps its own caret, and reads the page's only when that changes. For
    // a moment after a focus it also takes the very start for a browser's mistake, once.
    // So go to the end and the start first, or the next key to reach the start is lost.
    say(root, root.children.length - 1, Number.POSITIVE_INFINITY);
    say(root, 0, 0);
    say(root, line, place);
    return true;
  }

  function changed(next: Doc): void {
    const after = caret();
    const read = fromDoc(next);
    const kept = single
      ? [{ level: 0, pieces: read.flatMap((line, at) => (at > 0 ? [" ", ...line.pieces] : line.pieces)) }]
      : read;
    shown = JSON.stringify(kept);
    // Anything the surface shows but the content can't hold is shown again without it.
    if (JSON.stringify(fromDoc(toDoc(kept))) !== JSON.stringify(read)) {
      doc = toDoc(kept);
    }
    onLines(kept, last, after);
    last = after;
  }

  // Above the line, unless the sticky block bar leaves no room there. Across,
  // at the selection's left edge, so a toolbar opened below a line does not sit
  // over the start of the line after it.
  function place(now: Caret): void {
    const line = lineElement(now.line);
    if (!line) {
      return;
    }
    const box = line.getBoundingClientRect();
    const hostBox = host.getBoundingClientRect();
    const tbBox = host
      .querySelector<HTMLElement>(".poodle-rich-text-editor__toolbar")
      ?.getBoundingClientRect();
    const bar = host
      .closest("[data-nightfire-editor]")
      ?.querySelector(".nf-bar")
      ?.getBoundingClientRect();
    toolsBelow = bar ? box.top - bar.bottom < (tbBox?.height ?? 0) + 4 : false;
    toolsTop = (toolsBelow ? box.bottom : box.top) - hostBox.top;
    const selection = document.getSelection();
    const selBox =
      selection && selection.rangeCount > 0 ? selection.getRangeAt(0).getBoundingClientRect() : null;
    const left = selBox ? selBox.left - hostBox.left : 0;
    toolsLeft = Math.min(Math.max(left, 0), Math.max(0, hostBox.width - (tbBox?.width ?? 0)));
  }

  function moved(): void {
    const root = surface();
    const now = root?.contains(document.activeElement) ? caret() : null;
    selecting = now !== null && document.getSelection()?.isCollapsed === false;
    if (!now) {
      return;
    }
    last = now;
    place(now);
    onCaret?.(now);
  }

  // Scrolling moves the line under the sticky bar, and each engine names no
  // selection change for it. Resizing re-wraps the toolbar, so re-measure both.
  function placeAgain(): void {
    if (selecting && last) {
      place(last);
    }
  }

  onMount(() => {
    document.addEventListener("selectionchange", moved);
    window.addEventListener("scroll", placeAgain, { capture: true, passive: true });
    window.addEventListener("resize", placeAgain);
    return () => {
      document.removeEventListener("selectionchange", moved);
      window.removeEventListener("scroll", placeAgain, { capture: true });
      window.removeEventListener("resize", placeAgain);
    };
  });

  // When the last composition ended, on the clock events carry.
  let composed = Number.NEGATIVE_INFINITY;

  function keydown(event: KeyboardEvent): void {
    // ProseMirror would take the Enter that ends a composition in WebKit for a new line.
    // It comes after the end but was pressed before it. Every other key is ProseMirror's.
    const spent = isComposing(event) && !event.isComposing && event.timeStamp <= composed;
    if (spent || (single && event.key === "Enter" && !event.isComposing)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function paste(event: ClipboardEvent): void {
    const root = surface();
    if (!root?.contains(event.target as Node) || !event.clipboardData) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const range = readTextRange(root);
    if (range) {
      onPaste(externalClip(event.clipboardData), range);
    }
  }
</script>

<div
  class="nf-writing"
  class:nf-writing--selecting={selecting}
  class:nf-writing--tools-below={toolsBelow}
  style:--nf-tools-top={`${toolsTop}px`}
  style:--nf-tools-left={`${toolsLeft}px`}
  bind:this={host}
  onkeydowncapture={keydown}
  oncompositionendcapture={({ timeStamp }) => { composed = timeStamp; }}
  onpastecapture={paste}
  role="presentation"
>
  <RichTextEditor
    value={doc}
    features={single ? ["formatting", "links"] : ["formatting", "headings", "links"]}
    toolbar={["bold", "italic", "strike", "inline-code", "link"]}
    ariaLabel={label}
    {placeholder}
    onChange={changed}
  />
</div>

<style>
  .nf-writing {
    position: relative;
  }
  .nf-writing :global(.poodle-rich-text-editor) {
    background: transparent;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    min-height: 0;
    overflow: visible;
  }
  .nf-writing :global(.ProseMirror) {
    min-height: 1.5em;
    outline: none;
    padding: 0;
  }
  .nf-writing :global(.ProseMirror > *) {
    margin-block: 0;
    padding-block: var(--_nf-space-1);
  }
  /* The style buttons float over the selection, so nothing moves as they come
     and go. The panel itself takes no clicks, so text it floats over can still
     be clicked between its buttons. */
  .nf-writing :global(.poodle-rich-text-editor__toolbar) {
    background: var(--_nf-color-surface);
    border: 1px solid var(--_nf-color-border-strong);
    border-radius: var(--_nf-radius-control);
    box-shadow: 0 4px 16px var(--_nf-palette-shadow-color);
    box-sizing: border-box;
    inset-block-start: var(--nf-tools-top);
    inset-inline-start: var(--nf-tools-left, 0px);
    max-width: 100%;
    pointer-events: none;
    position: absolute;
    transform: translateY(calc(-100% - 0.25rem));
    visibility: hidden;
    width: max-content;
    z-index: 5;
  }
  .nf-writing :global(.poodle-rich-text-editor__toolbar button),
  .nf-writing :global(.poodle-rich-text-editor__toolbar select),
  .nf-writing :global(.poodle-rich-text-editor__toolbar input),
  .nf-writing :global(.poodle-rich-text-editor__toolbar label) {
    pointer-events: auto;
  }
  /* Below the line when the bar leaves no room above it. The link rule after
     this one keeps the toolbar in flow while an address is being edited. */
  .nf-writing--tools-below :global(.poodle-rich-text-editor__toolbar) {
    transform: translateY(0.25rem);
  }
  .nf-writing--selecting :global(.poodle-rich-text-editor__toolbar),
  .nf-writing :global(.poodle-rich-text-editor__toolbar:focus-within),
  .nf-writing
    :global(
      .poodle-rich-text-editor:has(.poodle-rich-text-editor__link-editor)
        .poodle-rich-text-editor__toolbar
    ) {
    visibility: visible;
  }
  /* While editing a link, keep the toolbar above the address bar so it never covers it. */
  .nf-writing
    :global(
      .poodle-rich-text-editor:has(.poodle-rich-text-editor__link-editor)
        .poodle-rich-text-editor__toolbar
    ) {
    box-shadow: none;
    margin-block-end: var(--_nf-space-1);
    position: static;
    transform: none;
    width: auto;
  }
  .nf-writing :global(.poodle-rich-text-editor__link-editor) {
    display: flex;
    flex-wrap: wrap;
    gap: var(--_nf-space-1);
    margin-block-end: var(--_nf-space-1);
    max-width: 100%;
  }
  .nf-writing :global(.poodle-rich-text-editor__link-input) {
    flex: 1 1 8rem;
    min-inline-size: 0;
  }
</style>
