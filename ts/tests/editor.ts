import { flushSync, tick } from "svelte";
import { NightfireEditor } from "../src/editor";
import { loadNightfireWasm } from "../src/wasm";
import demoCatalogue from "./fixtures/demo-catalogue.json";
import { render } from "./render";

const wasm = await loadNightfireWasm();
export const catalogue = wasm.loadCatalogue(demoCatalogue);

type Editor = {
  content(): unknown;
  check(): boolean;
  undo(): boolean;
  redo(): boolean;
  focus(): void;
};

/** Lets the page catch up, and the focus after it. */
export async function settled(): Promise<void> {
  for (let turn = 0; turn < 3; turn += 1) {
    flushSync();
    await tick();
    await Promise.resolve();
  }
}

/** Mounts the real editor over the real checker, as a lesson unless `field` says else. */
export async function edit(value: unknown, props: Record<string, unknown> = {}) {
  const view = render(NightfireEditor, { catalogue, value, ...props });
  const editor = view.component as unknown as Editor;
  await settled();
  const page = {
    ...view,
    editor,
    /** The saved body of a lesson, or the saved field. */
    body(): unknown {
      const saved = editor.content();
      return props.field === undefined ? (saved as { body?: unknown }).body : saved;
    },
    /** What a screen reader calls the focused element. */
    focused(): string | null {
      return document.activeElement?.getAttribute("aria-label") ?? null;
    },
    said(): string {
      return view.container.querySelector("[data-nightfire-message]")?.textContent?.trim() ?? "";
    },
    /** A block's frame, by the start of its label. */
    frame(label: string): HTMLElement {
      const frames = view.container.querySelectorAll<HTMLElement>("[data-nightfire-frame]");
      const found = [...frames].find((frame) => frame.ariaLabel?.startsWith(label));
      if (!found) {
        const labels = [...frames].map((frame) => frame.ariaLabel).join("; ");
        throw new Error(`no block called ${label} in ${labels}`);
      }
      return found;
    },
    /** Puts the caret in a paragraph that starts with these words. */
    async write(words: string, at: number): Promise<void> {
      const line = [...view.container.querySelectorAll(".ProseMirror > *")].find((each) =>
        each.textContent?.startsWith(words)
      );
      const surface = line?.closest<HTMLElement>(".ProseMirror");
      if (!line || !surface) {
        throw new Error(`no paragraph starts with ${words}`);
      }
      surface.focus();
      const text = line.firstChild ?? line;
      // By way of the end, or ProseMirror takes the start for a browser's mistake.
      for (const place of [text.textContent?.length ?? 0, at, at]) {
        document.getSelection()?.collapse(text, text instanceof Text ? place : 0);
        document.dispatchEvent(new Event("selectionchange"));
      }
      await settled();
    },
    async press(keys: string): Promise<void> {
      const steps = keys.split("+");
      const key = steps.pop() ?? "";
      const target = document.activeElement ?? document.body;
      target.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: key === "Slash" ? "/" : key,
          altKey: steps.includes("Alt"),
          shiftKey: steps.includes("Shift"),
          ctrlKey: steps.includes("Ctrl"),
          bubbles: true,
          cancelable: true
        })
      );
      await settled();
    },
    /** Copy, cut or paste, with a clipboard that lasts for the test. */
    async clip(type: "copy" | "cut" | "paste", board: Map<string, string>): Promise<void> {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", {
        value: {
          getData: (kind: string) => board.get(kind) ?? "",
          setData: (kind: string, data: string) => board.set(kind, data)
        }
      });
      // Where a browser sends it when no text is selected.
      document.body.dispatchEvent(event);
      await settled();
    }
  };
  return page;
}

export const lesson = (...body: Array<unknown>) => ({ schema: "demo.lesson@1", body });
