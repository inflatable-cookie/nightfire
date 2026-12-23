import { createContext } from "svelte";
import type { Component } from "svelte";
import type { MathsProps, RendererMedia, LinkAttributes } from "../render/types";
import type { EditorNode } from "./nodes.svelte";
import type { EditorStore } from "./store.svelte";
import type { List } from "./tree";

/** The host's media library. `resolve` is the renderer's own. */
export type EditorMedia = RendererMedia & {
  /**
   * Opens the host's picker, for the role the field declares. Gives the chosen
   * media ID, or null if nothing was chosen.
   */
  pick(options: { role: string }): Promise<string | null>;
};

/** What a product's own block editor is given. */
export type BlockEditorProps = { block: EditorNode };

/** Where the insert menu adds a block, and what it hangs from. */
export type MenuPlace = {
  list: List;
  after: EditorNode | null;
  /** An empty paragraph the new block takes the place of. */
  instead?: EditorNode | undefined;
  anchor: Element | null;
};

export type EditorHost = {
  store: EditorStore;
  media?: EditorMedia | undefined;
  maths?: Component<MathsProps> | undefined;
  links?: ((href: string) => LinkAttributes) | undefined;
  /** A product's own block editors, by full type such as `"acme.tip@2"`. */
  editors?: Readonly<Record<string, Component<BlockEditorProps>>> | undefined;
  openMenu(at: MenuPlace): void;
};

export const [getHost, setHost] = createContext<() => EditorHost>();

/** The store behind the editor a component is inside. */
export function getEditor(): EditorStore {
  return getHost()().store;
}
