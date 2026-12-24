// Word identifies list paragraphs by list, level and occurrence. The discarded
// marker also tells us the numbering when the clipboard has no list stylesheet.
import type { StoredFlowBlock, StoredListBlock } from "../generated/types";

type WordItem = {
  key: string;
  level: number;
  ordered: boolean;
  start: number | undefined;
  body: Array<StoredFlowBlock>;
};

export const WORD_MARKER = /(?:^|;)\s*mso-list\s*:\s*ignore\b/i;

export function wordItem(element: Element, numbers: ReadonlyMap<string, number | null>) {
  if (element.localName !== "p") {
    return;
  }
  // Word's case is not fixed, so match the lower-case keys that wordNumbering stores.
  const match = /(?:^|;)\s*mso-list\s*:\s*(l\d+)\s+level([1-9])\s+(lfo\d+)\b/i.exec(
    (element.getAttribute("style") ?? "").toLowerCase()
  );
  if (!match) {
    return;
  }
  const [, list, level, occurrence] = match;
  const marker = [...element.querySelectorAll("[style]")].find((child) =>
    WORD_MARKER.test(child.getAttribute("style") ?? "")
  );
  const mark = marker?.textContent.trim() ?? "";
  const decimal = /^(\d{1,9})[.)]/.exec(mark)?.[1];
  const format = numbers.get(`${list}:level${level}`);
  const ordered = format === undefined ? /^[a-z0-9]+[.)]/i.test(mark) : format !== null;
  return {
    key: `${list}:${occurrence}`,
    level: Number(level),
    ordered,
    start: (decimal ? Number(decimal) : format) ?? undefined
  };
}

export function wordNumbering(root: DocumentFragment): Map<string, number | null> {
  const numbers = new Map<string, number | null>();
  for (const style of root.querySelectorAll("style")) {
    for (const [, key, rules] of style.textContent.matchAll(
      /@list\s+(l\d+:level[1-9])\s*\{([^}]*)\}/gi
    )) {
      if (!key || rules === undefined) {
        continue;
      }
      const format = /mso-level-number-format\s*:\s*([\w-]+)/i.exec(rules)?.[1]?.toLowerCase();
      const start = /mso-level-start-at\s*:\s*(\d{1,9})(?!\d)/i.exec(rules)?.[1];
      numbers.set(key.toLowerCase(), format === "bullet" ? null : Number(start ?? 1));
    }
  }
  return numbers;
}

type WordList = { level: number; ordered: boolean; items: Array<{ body: Array<StoredFlowBlock> }> };

export function wordLists(items: ReadonlyArray<WordItem>): Array<StoredListBlock> {
  const lists: Array<StoredListBlock> = [];
  const open: Array<WordList> = [];
  let key: string | undefined;
  for (const item of items) {
    if (key !== item.key) {
      key = item.key;
      open.length = 0;
    }
    // A paragraph with nothing storable would leave a blank item. Skip it, and keep the open levels.
    if (item.body.length === 0) {
      continue;
    }
    while ((open.at(-1)?.level ?? 0) > item.level) {
      open.pop();
    }
    const last = open.at(-1);
    if (last?.level === item.level && last.ordered === item.ordered) {
      last.items.push({ body: item.body });
      continue;
    }
    if (last?.level === item.level) {
      open.pop();
    }
    const parts = [{ body: item.body }];
    const list: StoredListBlock = {
      type: "list@1",
      ...(item.ordered
        ? { ordered: true, ...(item.start !== undefined ? { start: item.start } : {}) }
        : {}),
      items: parts
    };
    const parent = open.at(-1)?.items.at(-1);
    if (parent) {
      parent.body.push(list);
    } else {
      lists.push(list);
    }
    open.push({ level: item.level, ordered: item.ordered, items: parts });
  }
  return lists;
}
