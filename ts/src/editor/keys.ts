import type { EditorNode } from "./nodes.svelte";
import type { EditorStore } from "./store.svelte";
import { isText } from "./writing";
import { blocksIn, parentBlock } from "./tree";

const isMac = (): boolean =>
  typeof navigator !== "undefined" && /Mac|iP(hone|ad|od)/.test(navigator.platform);

function withMod(event: KeyboardEvent): boolean {
  return (
    (isMac() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) && !event.altKey
  );
}

const INPUT_METHOD = 229;

/**
 * Whether an input method has this key. WebKit ends a composition before it sends the
 * key that ended it, so there only the code says the key is spent.
 */
export function isComposing(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === INPUT_METHOD;
}

/** Undo and redo, wherever the focus is. */
export function historyKey(store: EditorStore, event: KeyboardEvent): boolean {
  const key = event.key.toLowerCase();
  if (!withMod(event) || (key !== "z" && key !== "y")) {
    return false;
  }
  if (key === "y" || event.shiftKey) {
    store.redo();
  } else {
    store.undo();
  }
  // Handled even with nothing left, or a field would undo what the document can't.
  return true;
}

const ARROWS: Readonly<Record<string, -1 | 1>> = { ArrowUp: -1, ArrowDown: 1 };

/** A key pressed on a whole block. */
export function blockKey(
  store: EditorStore,
  block: EditorNode,
  event: KeyboardEvent,
  openMenu: (instead: EditorNode | undefined) => void
): boolean {
  const { key } = event;
  const arrow = ARROWS[key];
  if (withMod(event)) {
    // Copy, cut and paste arrive as clipboard events, which can reach other apps.
    if (key.toLowerCase() !== "d" || event.shiftKey) {
      return false;
    }
    store.duplicate(block);
    return true;
  }
  if (event.ctrlKey || event.metaKey) {
    return false;
  }
  if (event.altKey) {
    if (!arrow) {
      return false;
    }
    if (event.shiftKey) {
      store.step(block, arrow);
    } else {
      store.move(block, arrow);
    }
    return true;
  }
  if (arrow) {
    const level = store.level(block);
    store.focusBlock(level[level.indexOf(block) + arrow] ?? null);
    return true;
  }
  switch (key) {
    case "ArrowLeft":
    case "Escape": {
      const parent = parentBlock(block);
      store.focusBlock(parent);
      // At the top, Escape is the host's: it may close what the editor is in.
      return parent !== null || key === "ArrowLeft";
    }
    case "ArrowRight":
      store.focusBlock(blocksIn(block)[0] ?? null);
      return true;
    case "Enter":
      if (!block.state.sealed) {
        store.focus({ node: block, at: isText(block) ? "end" : "start" });
      }
      return true;
    case "/":
      openMenu(isText(block) && block.pieces("text").length === 0 ? block : undefined);
      return true;
    case "Backspace":
    case "Delete":
      store.remove(block);
      return true;
    default:
      return false;
  }
}

/** A key pressed in a field, once the field has had its turn. */
export function fieldKey(store: EditorStore, event: KeyboardEvent): boolean {
  const { current } = store;
  if (!current || event.ctrlKey || event.metaKey) {
    return false;
  }
  const { target } = event;
  const inBar = target instanceof Element && target.closest("[role=toolbar]") !== null;
  if (event.key === "Escape" && !event.altKey && !event.shiftKey) {
    store.focusBlock(current);
    return true;
  }
  const arrow = ARROWS[event.key];
  if (event.altKey && arrow && !event.shiftKey && !inBar) {
    store.move(current, arrow, isText(current) ? (store.caret?.to ?? "end") : "start");
    return true;
  }
  return false;
}
