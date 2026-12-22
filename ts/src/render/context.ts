import { createContext } from "svelte";
import type { RendererProps } from "./types";

export const [getRenderer, setRenderer] = createContext<() => RendererProps>();
