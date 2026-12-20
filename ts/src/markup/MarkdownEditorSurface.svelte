<script lang="ts">
  import "../styles.css";
  import { MarkdownEditor } from "@inflatable-cookie/poodle-svelte/markdown";
  import type { Snippet } from "svelte";
  import type { MarkdownEditorContext } from "./markdown-editor-context";
  import { renderSafeMarkdownPreview } from "./markdown-preview";

  interface Props {
    label?: string | null;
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
    onContextChange?: ((context: MarkdownEditorContext) => void) | null;
  }

  let {
    label = null,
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

  function emitContextFromTextarea(textarea: HTMLTextAreaElement | null) {
    if (!textarea) {
      return;
    }

    onContextChange?.({
      value: textarea.value ?? "",
      selectionStart: textarea.selectionStart ?? textarea.value.length,
      selectionEnd: textarea.selectionEnd ?? textarea.selectionStart ?? textarea.value.length
    });
  }

  function handleValueChange(nextValue: string) {
    value = nextValue;
    onChange?.(nextValue);
  }

  function handleTextareaEvent(event: Event) {
    const target = event.target;
    if (!(target instanceof HTMLTextAreaElement)) {
      return;
    }

    emitContextFromTextarea(target);
  }

</script>

<div
  data-nightfire-editor-tokens
  class={`underlay-markdown-editor-root ${className}`.trim()}
  oninput={handleTextareaEvent}
>
  {#snippet editor()}
    <MarkdownEditor
      value={value ?? ""}
      {name}
      ariaLabel={label ?? undefined}
      {required}
      disabled={loading}
      placeholder={placeholder ?? undefined}
      mode={showPreview ? "split" : "edit"}
      minHeight="5em"
      renderHtml={renderSafeMarkdownPreview}
      onValueChange={handleValueChange}
    />
  {/snippet}
  {#if label}
    <!-- The composite editor wraps a toolbar and a textarea, so this is a
         heading-style label, not a <label>: a wrapping label would label every
         one of those controls at once. -->
    <div class="underlay-markdown-editor-label">
      <span class="underlay-markdown-editor-label__text">{label}</span>
      {@render editor()}
    </div>
  {:else}
    {@render editor()}
  {/if}

  {#if hint}
    <div class="underlay-markdown-editor-help">{hint}</div>
  {/if}

  {@render children?.()}
</div>

<style>
  .underlay-markdown-editor-root {
    display: grid;
    gap: var(--_nf-space-2);
  }

  .underlay-markdown-editor-label {
    display: grid;
    gap: var(--_nf-space-1);
  }

  .underlay-markdown-editor-label__text {
    font-weight: 600;
  }

  .underlay-markdown-editor-help {
    color: var(--_nf-color-text-muted);
    font-size: 0.875rem;
  }
</style>
