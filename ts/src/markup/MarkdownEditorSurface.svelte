<script lang="ts">
  import "../styles.css";
  import { IconButton } from "@inflatable-cookie/poodle-svelte";
  import { tick } from "svelte";
  import type { Component, Snippet } from "svelte";
  import NightfireRenderer from "../NightfireRenderer.svelte";
  import type { LinkAttributes, MathsProps, RendererMedia } from "../render/types";
  import type { NightfireCatalogue } from "../wasm";

  type Context = { value: string; selectionStart: number; selectionEnd: number };

  interface Props {
    /** Parses the preview. Without one there is no preview. */
    catalogue?: NightfireCatalogue | null;
    media?: RendererMedia;
    maths?: Component<MathsProps>;
    links?: (href: string) => LinkAttributes;
    label?: string | null;
    /** Names the field for a screen reader where no label shows. */
    accessibleName?: string | null;
    hint?: string | null;
    name?: string | null;
    value?: string | null;
    required?: boolean;
    loading?: boolean;
    showPreview?: boolean;
    className?: string;
    children?: Snippet | null;
    placeholder?: string | null;
    onChange?: ((next: string) => void) | null;
    onContextChange?: ((context: Context) => void) | null;
  }

  let {
    catalogue = null,
    media,
    maths,
    links,
    label = null,
    accessibleName = null,
    hint = null,
    name = null,
    value = $bindable(null),
    required = false,
    loading = false,
    showPreview = true,
    className = "",
    children = null,
    placeholder = null,
    onChange = null,
    onContextChange = null
  }: Props = $props();

  let textarea: HTMLTextAreaElement;
  const source = $derived(value ?? "");
  const preview = $derived(
    catalogue && showPreview && source !== "" ? catalogue.parseMarkdown(source) : null
  );

  function write(next: string): void {
    value = next;
    onChange?.(next);
    onContextChange?.({
      value: next,
      selectionStart: textarea.selectionStart,
      selectionEnd: textarea.selectionEnd
    });
  }

  type Tool = { icon: string; label: string; before: string; after: string; lines?: boolean };
  const TOOLS: ReadonlyArray<Tool> = [
    { icon: "bold", label: "Bold", before: "**", after: "**" },
    { icon: "italic", label: "Italic", before: "*", after: "*" },
    { icon: "code", label: "Code", before: "`", after: "`" },
    { icon: "link", label: "Link", before: "[", after: "](https://)" },
    { icon: "heading", label: "Heading", before: "## ", after: "", lines: true },
    { icon: "list", label: "List", before: "- ", after: "", lines: true },
    { icon: "quote", label: "Quote", before: "> ", after: "", lines: true }
  ];

  async function use(tool: Tool): Promise<void> {
    const { selectionEnd } = textarea;
    let { selectionStart } = textarea;
    if (tool.lines) {
      selectionStart = source.lastIndexOf("\n", selectionStart - 1) + 1;
    }
    const chosen = source.slice(selectionStart, selectionEnd);
    const put = tool.lines
      ? chosen.split("\n").map((line) => tool.before + line).join("\n")
      : tool.before + chosen + tool.after;
    write(source.slice(0, selectionStart) + put + source.slice(selectionEnd));
    await tick();
    textarea.focus();
    const start = selectionStart + (tool.lines ? put.length : tool.before.length);
    textarea.setSelectionRange(start, start + (tool.lines ? 0 : chosen.length));
  }
</script>

<div data-nightfire-editor-tokens class={`nf-markdown ${className}`.trim()}>
  {#if label}
    <!-- The buttons share the label's space, so it can't be a <label> round them all. -->
    <span class="nf-markdown__label" aria-hidden="true">{label}</span>
  {/if}
  <div class="nf-markdown__editor">
    <div class="nf-markdown__tools" role="group" aria-label="Markdown">
      {#each TOOLS as tool (tool.label)}
        <IconButton
          icon={tool.icon}
          ariaLabel={tool.label}
          size="sm"
          variant="ghost"
          disabled={loading}
          onClick={() => use(tool)}
        />
      {/each}
    </div>
    <textarea
      bind:this={textarea}
      value={source}
      {name}
      {required}
      disabled={loading}
      placeholder={placeholder ?? undefined}
      aria-label={label ?? accessibleName ?? undefined}
      rows={Math.min(24, Math.max(4, source.split("\n").length + 1))}
      oninput={({ currentTarget }) => { write(currentTarget.value); }}
    ></textarea>
  </div>

  {#if preview?.ok}
    <div class="nf-markdown__preview" role="group" aria-label="Preview">
      <NightfireRenderer reading={preview.reading} {media} {maths} {links} />
    </div>
  {:else if preview}
    <ul class="nf-markdown__preview" role="status">
      {#each preview.refusal.causes as cause}
        <li>{cause.detail ?? cause.code}</li>
      {/each}
    </ul>
  {/if}

  {#if hint}
    <div class="nf-markdown__hint">{hint}</div>
  {/if}

  {@render children?.()}
</div>

<style>
  .nf-markdown {
    display: grid;
    gap: var(--_nf-space-2);
    grid-template-columns: minmax(0, 1fr);
  }
  .nf-markdown__label {
    font-weight: 600;
  }
  .nf-markdown__editor {
    border: 1px solid var(--_nf-color-border-strong);
    border-radius: var(--_nf-radius-control);
    overflow: hidden;
  }
  .nf-markdown__editor:focus-within {
    border-color: var(--_nf-color-focus);
  }
  .nf-markdown__tools {
    background: var(--_nf-color-surface-secondary);
    border-block-end: 1px solid var(--_nf-color-border-subtle);
    display: flex;
    flex-wrap: wrap;
  }
  textarea {
    background: transparent;
    border: 0;
    box-sizing: border-box;
    color: inherit;
    display: block;
    font-family: var(--_nf-font-mono);
    font-size: 0.9em;
    outline: none;
    padding: var(--_nf-space-2) var(--_nf-space-3);
    resize: vertical;
    width: 100%;
  }
  .nf-markdown__preview {
    border: 1px solid var(--_nf-color-border-subtle);
    border-radius: var(--_nf-radius-control);
    margin: 0;
    overflow-x: auto;
    padding: var(--_nf-space-2) var(--_nf-space-3);
  }
  ul.nf-markdown__preview {
    padding-inline-start: var(--_nf-space-3);
    list-style: none;
  }
  .nf-markdown__hint {
    color: var(--_nf-color-text-muted);
    font-size: 0.875rem;
  }
</style>
