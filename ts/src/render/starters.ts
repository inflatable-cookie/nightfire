import type { Component } from "svelte";
import type { ReadBlockByType } from "../generated/types";
import DownloadRenderer from "./DownloadRenderer.svelte";
import ImageRenderer from "./ImageRenderer.svelte";
import ListRenderer from "./ListRenderer.svelte";
import TableRenderer from "./TableRenderer.svelte";
import TextRenderer from "./TextRenderer.svelte";
import VideoRenderer from "./VideoRenderer.svelte";
import type { BlockProps, Renderers } from "./types";

const starters = {
  "code@1": TextRenderer,
  "download@1": DownloadRenderer,
  "heading@1": TextRenderer,
  "image@1": ImageRenderer,
  "list@1": ListRenderer,
  "markdown@1": TextRenderer,
  "math@1": TextRenderer,
  "paragraph@1": TextRenderer,
  "quote@1": TextRenderer,
  "rule@1": TextRenderer,
  "table@1": TableRenderer,
  "video@1": VideoRenderer
} satisfies { [Type in keyof ReadBlockByType]: Component<BlockProps<Type>> };

export const starterRenderers = new Map<string, Component<never>>(Object.entries(starters));

export function assertRenderers(
  catalogue: { readonly blocks: Readonly<Record<string, { readonly version: number }>> },
  renderers: Renderers
): void {
  const missing = Object.entries(catalogue.blocks)
    .map(([name, { version }]) => `${name}@${version}`)
    .filter(
      (type) => !(Object.hasOwn(renderers, type) && renderers[type]) && !starterRenderers.has(type)
    );
  if (missing.length) {
    throw new Error(`Missing Nightfire renderers: ${missing.sort().join(", ")}`);
  }
}
