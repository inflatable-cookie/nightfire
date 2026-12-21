<script lang="ts">
  import "../styles.css";
  import { RichTextEditor as PoodleRichTextEditor, RICH_TEXT_FEATURES } from '@inflatable-cookie/poodle-svelte/rich-text';
import type { ProseMirrorDocumentJSON } from '@inflatable-cookie/poodle-svelte/rich-text';
  import { createRichTextImageRequest } from "./images";

  type RichTextBlock = {
    id?: string;
    type?: string;
    version?: string;
    data?: {
      document?: unknown;
    };
  };

  interface Props {
    block: RichTextBlock;
    onChange?: (next: RichTextBlock) => void;
  }

  let { block, onChange = () => {} }: Props = $props();

  // An absent or malformed document starts from an empty ProseMirror document
  // rather than handing the engine an invalid value.
  function emptyDocument(): ProseMirrorDocumentJSON {
    return { type: "doc", content: [{ type: "paragraph" }] };
  }

  function asDocument(value: unknown): ProseMirrorDocumentJSON {
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      (value as { type?: unknown }).type === "doc"
    ) {
      return value as ProseMirrorDocumentJSON;
    }
    return emptyDocument();
  }

  const document = $derived(asDocument(block?.data?.document));

  // Read once at mount: registration happens at the consumer's boundary,
  // before any editor renders. A null host function is Poodle's own signal
  // to leave the image insert command out of the toolbar.
  const requestImage = createRichTextImageRequest();

  function handleChange(next: ProseMirrorDocumentJSON) {
    onChange({
      ...(block?.id !== undefined ? { id: block.id } : {}),
      type: block?.type ?? "rich_text",
      version: block?.version ?? "initial",
      data: { document: next }
    });
  }
</script>

<div data-nightfire-editor-tokens class="nightfire-rich-text-editor">
  <PoodleRichTextEditor
    value={document}
    features={RICH_TEXT_FEATURES}
    requestImage={requestImage}
    placeholder="Write rich text..."
    onChange={handleChange}
  />
</div>

<style>
  .nightfire-rich-text-editor :global(.poodle-rich-text-editor__heading-select .poodle-select__trigger:focus-visible) {
    outline: 2px solid var(--_nf-color-focus);
    outline-offset: 2px;
  }
</style>
