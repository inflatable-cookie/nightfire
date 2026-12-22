import type { Component } from "svelte";
import type { ReadBlockByType, ReadingForm } from "../generated/types";
import type { ResolvedMedia } from "../media-source";

export type RenderBlock = { readonly type: string; readonly id?: string };

// Consumers augment this interface with their own reading-form block types.
// eslint-disable-next-line typescript/no-empty-object-type
export interface CustomReadBlocks {}

type BlockByType = ReadBlockByType & CustomReadBlocks;

export type BlockProps<Type extends string = string> = {
  block: Type extends keyof BlockByType ? BlockByType[Type] : RenderBlock & { readonly type: Type };
  attributes: { "data-nightfire-block": string; id?: string };
  compact?: boolean;
};

export type Renderers = Readonly<{
  [Type in keyof BlockByType]?: Component<BlockProps<Type>>;
}> &
  Readonly<Record<string, Component<never>>>;

export type RendererMedia = { resolve(id: string): ResolvedMedia | null };
export type MathsProps = { tex: string; display: boolean };
export type LinkAttributes = { target?: string; rel?: string };
export type RenderProblem = { code: "missing_renderer"; block: RenderBlock };

export type RendererProps = {
  reading: ReadingForm;
  renderers?: Renderers;
  media?: RendererMedia;
  maths?: Component<MathsProps>;
  links?: (href: string) => LinkAttributes;
  onProblem?: (problem: RenderProblem) => void;
};
