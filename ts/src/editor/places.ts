import type { EditorNode } from "./nodes.svelte";
import { blocksIn } from "./tree";
import type { List } from "./tree";

type Entry = (at: "start" | "end" | number) => boolean;

/** Where each block is on the page, and what in it can take the focus. */
export class Places {
  readonly #frames = new Map<EditorNode, HTMLElement>();
  readonly #entries = new Map<EditorNode, Map<string, Entry>>();
  readonly #empty = new Map<EditorNode, Map<string, () => boolean>>();

  /** A block's frame says where it is on the page. Call the result to forget it. */
  registerFrame(node: EditorNode, element: HTMLElement): () => void {
    this.#frames.set(node, element);
    return () => {
      if (this.#frames.get(node) === element) {
        this.#frames.delete(node);
      }
    };
  }

  /** A field that can take the focus for a block. */
  registerEntry(node: EditorNode, entry: Entry, field = ""): () => void {
    const fields = this.#entries.get(node) ?? new Map<string, Entry>();
    this.#entries.set(node, fields.set(field, entry));
    return () => {
      if (fields.get(field) === entry) {
        fields.delete(field);
        if (fields.size === 0) {
          this.#entries.delete(node);
        }
      }
    };
  }

  registerEmpty(list: List, entry: () => boolean): () => void {
    const fields = this.#empty.get(list.node) ?? new Map<string, () => boolean>();
    this.#empty.set(list.node, fields.set(list.field, entry));
    return () => {
      if (fields.get(list.field) === entry) {
        fields.delete(list.field);
      }
    };
  }

  frame(node: EditorNode): HTMLElement | undefined {
    return this.#frames.get(node);
  }

  /** The block a frame on the page belongs to. */
  nodeOf(element: Element | null): EditorNode | null {
    const frame = element?.closest("[data-nightfire-frame]");
    for (const [node, found] of this.#frames) {
      if (found === frame) {
        return node;
      }
    }
    return null;
  }

  enterEmpty(list: List): void {
    this.#empty.get(list.node)?.get(list.field)?.();
  }

  /** Tries the block's own field, then its first control, then its first child. */
  enter(node: EditorNode, at: "start" | "end" | number, field = ""): boolean {
    if (this.#entries.get(node)?.get(field)?.(at)) {
      return true;
    }
    const frame = this.#frames.get(node);
    // Editable fields come in document order; buttons only when there is no field to write in.
    for (const kind of ["[contenteditable='true'], input, textarea, select", "button"]) {
      const controls = frame?.querySelectorAll<HTMLElement>(
        `[data-nightfire-fields] :is(${kind}):not([disabled])`
      );
      const own = [...(controls ?? [])].find(
        (control) => control.closest("[data-nightfire-frame]") === frame
      );
      if (own) {
        own.focus();
        return true;
      }
    }
    const [child] = blocksIn(node);
    return child !== undefined && this.enter(child, at);
  }
}
