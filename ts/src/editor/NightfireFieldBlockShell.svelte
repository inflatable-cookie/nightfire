<script lang="ts">
  import "../styles.css";
  import { BlockEditor } from "@inflatable-cookie/poodle-svelte";
  import { toBlockTypeGroups, toBlockTypes, toEditorBlocks } from "./poodle-block-editor";
  import { createStableId } from "../dom";

  import type { MarkdownEditorContext } from "../markup/markdown-editor-context";
  import type { BlockTypeOption, SchemaDefinition } from "../editor-registry";
  import type { GroupedOptions } from "./grouped-options";
  import type { NightfireSlashCommand } from "../slash-commands";
  import { default as NightfireBlockEditor } from "../NightfireBlockEditor.svelte";
  import { default as NightfireTypeSelect } from "./NightfireTypeSelect.svelte";
  import { default as SlashCommandPalette } from "../SlashCommandPalette.svelte";

  interface Props {
    schema: string;
    isMulti: boolean;
    definition: SchemaDefinition;
    editorTypeOptions: Array<BlockTypeOption>;
    groupedOptions: Array<GroupedOptions> | null;
    singleBlock: any;
    blocks: Array<any>;
    slashState: {
      blockIndex: number;
      start: number;
      end: number;
      query: string;
    } | null;
    filteredSlashCommands: Array<NightfireSlashCommand>;
    onSingleBlockChange: (nextBlock: any) => void;
    onBlocksChange: (nextBlocks: Array<any>) => void;
    onSingleTypeChange: (nextType: string) => void;
    onTypeChange: (index: number, nextType: string) => void;
    onBlockContextChange?: (index: number, context: MarkdownEditorContext) => void;
    onSlashQueryChange: (query: string) => void;
    onSlashCommandSelect: (command: NightfireSlashCommand) => void;
    onCloseSlashPalette: (reason: "outside" | "escape") => void;
    onAddFirstBlock: () => void;
  }

  let {
    schema,
    isMulti,
    definition,
    editorTypeOptions,
    groupedOptions,
    singleBlock,
    blocks,
    slashState,
    filteredSlashCommands,
    onSingleBlockChange,
    onBlocksChange,
    onSingleTypeChange,
    onTypeChange,
    onBlockContextChange = () => {},
    onSlashQueryChange,
    onSlashCommandSelect,
    onCloseSlashPalette,
    onAddFirstBlock,
  }: Props = $props();

  const blockTypes = $derived(toBlockTypes(editorTypeOptions));
  const blockTypeItems = $derived(
    groupedOptions?.length ? toBlockTypeGroups(groupedOptions) : null,
  );

  // Minted once per instance, outside any derived state, so fallback ids stay
  // unique across editors on one page and never change between keystrokes.
  const fallbackIdPrefix = createStableId("nightfire-unsaved-block");

  const shellBlocks = $derived.by(() => {
    if (isMulti) {
      return toEditorBlocks(blocks as Array<any>, {
        fallbackType: definition.defaultType,
        fallbackIdPrefix,
      });
    }

    return toEditorBlocks(
      [
        singleBlock ?? {
          type: definition.defaultType,
          version: "initial",
          data: {},
        },
      ],
      {
        fallbackType: definition.defaultType,
        fallbackIdPrefix,
      },
    );
  });

  function stripSyntheticFallbackId(block: unknown): unknown {
    if (!block || typeof block !== "object" || Array.isArray(block)) {
      return block;
    }
    const record = block as Record<string, unknown>;
    if (
      typeof record.id === "string" &&
      (record.id.startsWith(`${fallbackIdPrefix}-`) ||
        record.id.startsWith("nightfire-unsaved-block-"))
    ) {
      const copy = { ...record };
      delete copy.id;
      return copy;
    }
    return block;
  }

  function handleShellChange(nextBlocks: Array<any>): void {
    const normalisedBlocks = nextBlocks.map((rawBlock) => {
      const block = stripSyntheticFallbackId(rawBlock);
      if (!block || typeof block !== "object") {
        return block;
      }

      // Poodle's BlockEditor uses `content` as its minimal editable payload.
      // Nightfire's markdown editor expects `data.text`. If we don't bridge this,
      // add/type/reorder operations coming from the shell can appear to "wipe"
      // the field because `content` is not part of the Nightfire envelope.
      const record = block as Record<string, unknown>;
      const type = typeof record.type === "string" ? record.type : null;
      const content = typeof record.content === "string" ? record.content : null;

      if (type !== "markdown" || content === null) {
        return block;
      }

      const data =
        record.data !== null && typeof record.data === "object" && !Array.isArray(record.data)
          ? (record.data as Record<string, unknown>)
          : {};

      if (typeof data.text !== "string") {
        return {
          ...record,
          data: {
            ...data,
            text: content,
          },
        };
      }

      return block;
    });

    if (isMulti) {
      onBlocksChange(normalisedBlocks);
      return;
    }

    const incoming = normalisedBlocks[0] ?? null;
    const current = singleBlock;
    const currentType =
      current && typeof current === "object" && typeof (current as { type?: unknown }).type === "string"
        ? (current as { type: string }).type
        : null;
    // Poodle BlockEditor owns markdown `content`. Non-markdown blocks keep their
    // payload in `data`, which a shell snapshot omits, so it would wipe edits the
    // inner NightfireBlockEditor has already made. That editor is the source of truth.
    if (currentType && currentType !== "markdown") {
      const incomingType =
        incoming && typeof incoming === "object" && typeof (incoming as { type?: unknown }).type === "string"
          ? (incoming as { type: string }).type
          : null;
      if (incomingType === currentType) {
        return;
      }
    }

    onSingleBlockChange(incoming);
  }

  function handleTypePickerChange(index: number, nextType: string): void {
    if (isMulti) {
      onTypeChange(index, nextType);
      return;
    }

    onSingleTypeChange(nextType);
  }

  function handleBlockEditorChange(index: number, nextBlock: any): void {
    const currentBlock = isMulti ? blocks[index] : singleBlock;
    const cleanedNext = stripSyntheticFallbackId(nextBlock);
    const nextWithStableId =
      currentBlock &&
      typeof currentBlock === "object" &&
      typeof (currentBlock as { id?: unknown }).id === "string" &&
      (typeof cleanedNext !== "object" ||
        cleanedNext === null ||
        typeof (cleanedNext as { id?: unknown }).id !== "string")
        ? {
            ...(cleanedNext && typeof cleanedNext === "object" ? cleanedNext : {}),
            id: (currentBlock as { id: string }).id,
          }
        : cleanedNext;

    if (isMulti) {
      const nextBlocks = blocks.slice();
      nextBlocks[index] = nextWithStableId;
      onBlocksChange(nextBlocks);
      return;
    }

    onSingleBlockChange(nextWithStableId);
  }
</script>

{#if isMulti && shellBlocks.length === 0}
  <div data-nightfire-editor-tokens class="underlay-nightfire-field__empty">
    <button
      type="button"
      class="underlay-nightfire-field__multi-add"
      onclick={onAddFirstBlock}
    >
      + Add block
    </button>
  </div>
{:else}
  <BlockEditor
    blocks={shellBlocks}
    blockTypes={blockTypes}
    blockTypeItems={blockTypeItems}
    mode={isMulti ? "multi" : "single"}
    onChange={handleShellChange}
  >
    {#snippet typePicker({ block, index })}
      <NightfireTypeSelect
        value={block?.type ?? definition.defaultType ?? editorTypeOptions[0]?.type}
        onChange={(value) => handleTypePickerChange(index, value)}
        {groupedOptions}
        typeOptions={editorTypeOptions}
        variant="ghost"
        menuMinWidth="10rem"
      />
    {/snippet}

    {#snippet block({ block, index })}
      <div
        data-nightfire-editor-tokens
        class="underlay-nightfire-field__block-content"
        data-nightfire-block-card
        data-block-index={index}
      >
        <NightfireBlockEditor
          {schema}
          block={block}
          definition={definition}
          typeOptions={editorTypeOptions}
          onChange={(next) => handleBlockEditorChange(index, next)}
          onContextChange={(context) => onBlockContextChange(index, context)}
        />

        {#if isMulti && slashState?.blockIndex === index}
          <div class="underlay-nightfire-field__multi-slash-palette">
            <SlashCommandPalette
              commands={filteredSlashCommands}
              query={slashState?.query ?? ""}
              onQueryChange={onSlashQueryChange}
              onSelect={onSlashCommandSelect}
              onClose={onCloseSlashPalette}
            />
          </div>
        {/if}
      </div>
    {/snippet}
  </BlockEditor>
{/if}

<style>
  .underlay-nightfire-field__block-content {
    display: grid;
    gap: var(--_nf-space-2);
  }

  .underlay-nightfire-field__empty {
    display: flex;
    justify-content: flex-start;
  }

  .underlay-nightfire-field__multi-slash-palette {
    margin: 0 var(--_nf-space-2) var(--_nf-space-2);
  }

  .underlay-nightfire-field__multi-add {
    font-size: calc(1em * var(--_nf-font-scale-xxs));
    padding: var(--_nf-button-chip-padding-block)
      var(--_nf-button-chip-padding-inline);
    border-radius: var(--_nf-radius-pill);
    border: 1px solid var(--_nf-color-border-strong);
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
</style>
