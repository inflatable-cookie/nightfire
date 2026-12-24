/** A selection in a writing surface: a line, and places in its text. */
export type Caret = { line: number; from: number; to: number };

export type TextRange = Caret & { endLine: number };

const isBreak = (node: Node): boolean =>
  node instanceof HTMLBRElement && !node.classList.contains("ProseMirror-trailingBreak");

/** What the surface shows but nobody wrote, such as the words in an empty field. */
const isShown = (node: Node): boolean =>
  node instanceof HTMLElement && node.getAttribute("contenteditable") === "false";

/** How many characters lie before a point. A line break counts as one. */
function measure(line: Node, container: Node, offset: number): number {
  let total = 0;
  let done = false;
  const visit = (node: Node): void => {
    if (done || isShown(node)) {
      return;
    }
    if (node === container && node.nodeType === Node.TEXT_NODE) {
      total += offset;
      done = true;
      return;
    }
    if (node.nodeType === Node.TEXT_NODE) {
      total += node.textContent?.length ?? 0;
    } else if (isBreak(node)) {
      total += 1;
    }
    const children = [...node.childNodes];
    for (const [index, child] of children.entries()) {
      if (node === container && index === offset) {
        break;
      }
      visit(child);
    }
    if (node === container) {
      done = true;
    }
  };
  visit(line);
  return total;
}

/** Where both ends of a selection are, even across lines. */
export function readTextRange(root: HTMLElement): TextRange | null {
  const selection = root.ownerDocument.getSelection();
  if (!selection || selection.rangeCount === 0) {
    return null;
  }
  const range = selection.getRangeAt(0);
  const lines = [...root.children];
  const line = lines.findIndex((element) => element.contains(range.startContainer));
  const endLine = lines.findIndex((element) => element.contains(range.endContainer));
  const first = lines[line];
  const last = lines[endLine];
  return first && last
    ? {
        line,
        endLine,
        from: measure(first, range.startContainer, range.startOffset),
        to: measure(last, range.endContainer, range.endOffset)
      }
    : null;
}

/** Where the selection is inside `root`, whose children are its lines. */
export function readCaret(root: HTMLElement): Caret | null {
  const selection = root.ownerDocument.getSelection();
  if (!selection || selection.rangeCount === 0) {
    return null;
  }
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer)) {
    return null;
  }
  const lines = [...root.children];
  const line = lines.findIndex((element) => element.contains(range.startContainer));
  const element = lines[line];
  if (!element) {
    return null;
  }
  const from = measure(element, range.startContainer, range.startOffset);
  const to = element.contains(range.endContainer)
    ? measure(element, range.endContainer, range.endOffset)
    : measure(element, element, element.childNodes.length);
  return { line, from, to };
}

/** Puts the caret in a line of `root`. */
export function writeCaret(root: HTMLElement, line: number, at: number): void {
  const element = root.children[line];
  const selection = root.ownerDocument.getSelection();
  if (!element || !selection) {
    return;
  }
  let left = at;
  const find = (node: Node): [Node, number] | null => {
    for (const [index, child] of [...node.childNodes].entries()) {
      if (isShown(child)) {
        continue;
      }
      if (child.nodeType === Node.TEXT_NODE) {
        const size = child.textContent?.length ?? 0;
        if (left <= size) {
          return [child, left];
        }
        left -= size;
      } else if (isBreak(child)) {
        if (left === 0) {
          return [node, index];
        }
        left -= 1;
      } else {
        const found = find(child);
        if (found) {
          return found;
        }
      }
    }
    return null;
  };
  const last = element.lastChild instanceof HTMLBRElement ? 0 : element.childNodes.length;
  const [node, offset] = find(element) ?? [element, last];
  selection.collapse(node, offset);
}
