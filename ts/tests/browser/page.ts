// The page the browser proof drives: the real editor over the real checker.
import { mount, unmount } from "svelte";
import { NightfireEditor } from "../../src/editor";
import { loadNightfireWasm } from "../../src/wasm";
import demoCatalogue from "../fixtures/demo-catalogue.json";
import SheetEditor from "../fixtures/SheetEditor.svelte";

type Editor = {
  content(): unknown;
  check(): boolean;
  undo(): boolean;
  redo(): boolean;
  focus(): void;
};

const wasm = await loadNightfireWasm("/nightfire.wasm");
const catalogue = wasm.loadCatalogue(demoCatalogue);
const target = document.querySelector("main") ?? document.body;
let mounted: Record<string, unknown> | null = null;

const proof = {
  editor: null as Editor | null,
  /** Mounts a fresh editor, with an empty history. */
  async open(value: unknown, props: Record<string, unknown> = {}): Promise<void> {
    if (mounted) {
      await unmount(mounted);
    }
    mounted = mount(NightfireEditor, { target, props: { catalogue, value, ...props } });
    proof.editor = mounted as unknown as Editor;
  },
  /** Mounts a fresh editor with the host-supplied `demo.sheet@1` editor. */
  async openWithSheetEditor(value: unknown): Promise<void> {
    await proof.open(value, { editors: { "demo.sheet@1": SheetEditor } });
  },
  catalogue,
  /** How many keys have been let go. */
  keys: 0,
  /** The codes of the keys the text got, once a test listens. */
  heard: [] as Array<number>,
  /** What the page threw. */
  errors: [] as Array<string>,
  /** Stops the timing of keys. */
  timing: null as AbortController | null
};

export type Proof = typeof proof;

declare global {
  interface Window {
    proof: Proof;
  }
}

window.proof = proof;
addEventListener("keyup", () => (proof.keys += 1), true);
addEventListener("error", (event) => {
  proof.errors.push(event instanceof ErrorEvent ? event.message : "error");
});
addEventListener("unhandledrejection", (event) => {
  proof.errors.push(event instanceof PromiseRejectionEvent ? String(event.reason) : "rejection");
});
document.body.dataset.ready = "true";
