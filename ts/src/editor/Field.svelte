<script lang="ts">
  import {
    Checkbox,
    NumberInput,
    Select,
    TextInput
  } from "@inflatable-cookie/poodle-svelte";
  import MarkdownEditorSurface from "../markup/MarkdownEditorSurface.svelte";
  import { blankFields } from "./blank";
  import ChildField from "./ChildField.svelte";
  import { targets } from "./clipboard";
  import { getHost } from "./context";
  import { humanise } from "./declarations";
  import Fields from "./Fields.svelte";
  import InlineField from "./InlineField.svelte";
  import MediaField from "./MediaField.svelte";
  import type { EditorNode, FieldValue } from "./nodes.svelte";
  import PartsField from "./PartsField.svelte";

  let { of, name, label }: {
    /** The block, part or variant that has the field. */
    of: EditorNode;
    name: string;
    label?: string | undefined;
  } = $props();

  const host = getHost();
  const store = $derived(host().store);
  const field = $derived(of.field(name));
  const kind = $derived(field?.kind);
  const value = $derived(of.state.values[name]);
  const text = $derived(label ?? store.fieldLabel(of, name));
  /** Long enough to want more than one line on the page. */
  const LONG = 200;

  const option = (word: string) => ({ value: word, label: humanise(word) });
  const none = $derived(field?.required ? [] : [{ value: "", label: "Not set" }]);

  function write(next: FieldValue | undefined, merge = false): void {
    if (next !== value) {
      store.set(of, name, next, { merge });
    }
  }

  function writeText(next: string): void {
    write(next === "" && !field?.required ? undefined : next, true);
  }

  function writeWord(word: string, words: ReadonlyArray<string>, on: boolean): void {
    const chosen = Array.isArray(value) ? value : [];
    write(words.filter((each) => (each === word ? on : chosen.includes(each))));
  }

  function writeVariant(next: string): void {
    if (kind?.kind !== "variants" || (of.nodes(name)[0]?.state.type ?? "") === next) {
      return;
    }
    const chosen = kind.kinds.find((variant) => variant.kind === next);
    write(
      chosen &&
        store.loader.value(kind, {
          kind: next,
          ...blankFields(store.declarations, chosen.fields, store.ids())
        })
    );
  }
</script>

{#if field && kind}
  {#if kind.kind === "children"}
    <div class="nf-field nf-field--block">
      {#if name !== "body"}
        <span class="nf-field__label" aria-hidden="true">{text}</span>
      {/if}
      <ChildField {of} {name} label={text} />
    </div>
  {:else if kind.kind === "parts"}
    <PartsField {of} {name} label={text} />
  {:else if kind.kind === "flag"}
    <Checkbox
      label={text}
      checked={value === true}
      onCheckedChange={(on) => { write(on ? true : undefined); }}
    />
  {:else if kind.kind === "set"}
    <fieldset class="nf-field nf-field--set">
      <legend class="nf-field__label">{text}</legend>
      {#each kind.words as word}
        <Checkbox
          label={humanise(word)}
          checked={Array.isArray(value) && value.includes(word)}
          onCheckedChange={(on) => { writeWord(word, kind.words, on); }}
        />
      {/each}
    </fieldset>
  {:else if kind.kind === "variants"}
    {@const chosen = of.nodes(name)[0]}
    <fieldset class="nf-field">
      <legend class="nf-field__label">{text}</legend>
      <Select
        native
        ariaLabel={text}
        value={chosen?.state.type ?? ""}
        options={[...none, ...kind.kinds.map((variant) => option(variant.kind))]}
        onValueChange={writeVariant}
      />
      {#if chosen}<Fields block={chosen} />{/if}
    </fieldset>
  {:else}
    <div class="nf-field" class:nf-field--row={["integer", "choice", "reference"].includes(kind.kind)}>
      <span class="nf-field__label" aria-hidden="true">{text}</span>
      {#if kind.kind === "inline"}
        <InlineField {of} {name} label={text} />
      {:else if kind.kind === "markdown"}
        <MarkdownEditorSurface
          accessibleName={text}
          catalogue={store.catalogue}
          media={host().media}
          maths={host().maths}
          links={host().links}
          value={of.text(name)}
          onChange={writeText}
        />
      {:else if kind.kind === "integer"}
        <NumberInput
          ariaLabel={text}
          value={typeof value === "number" ? value : null}
          placeholder={kind.default === undefined ? undefined : String(kind.default)}
          min={kind.min}
          max={kind.max}
          step={1}
          precision={0}
          onValueChange={(next) => { write(next ?? undefined, true); }}
        />
      {:else if kind.kind === "choice"}
        <Select
          native
          ariaLabel={text}
          value={typeof value === "string" ? value : (kind.default ?? "")}
          options={[...(kind.default === undefined ? none : []), ...kind.words.map(option)]}
          onValueChange={(word) => { write(word === "" ? undefined : word); }}
        />
      {:else if kind.kind === "reference"}
        {@const found = targets(store, field)}
        <Select
          native
          ariaLabel={text}
          value={of.text(name)}
          options={[
            { value: "", label: found.length > 0 ? "Not set" : "Nothing here has an ID yet" },
            ...(of.text(name) !== "" && !found.some(({ id }) => id === of.text(name))
              ? [{ value: of.text(name), label: `${of.text(name)} (missing)` }]
              : []),
            ...found.map((target) => ({ value: target.id, label: target.label }))
          ]}
          onValueChange={(id) => { write(id === "" ? undefined : id); }}
        />
      {:else if kind.kind === "media"}
        <MediaField {of} {name} role={kind.role} label={text} />
      {:else if kind.kind === "opaque"}
        <p class="nf-field__opaque">
          {value === undefined ? "Nothing here yet." : "Kept as it is."}
          This is edited somewhere else.
        </p>
      {:else if kind.kind === "code" || kind.kind === "tex"}
        <textarea
          class="nf-field__code"
          aria-label={text}
          spellcheck="false"
          rows={Math.min(20, Math.max(3, of.text(name).split("\n").length))}
          value={of.text(name)}
          oninput={({ currentTarget }) => { writeText(currentTarget.value); }}
        ></textarea>
        {@const Maths = host().maths}
        {#if kind.kind === "tex" && Maths && of.text(name) !== ""}
          <Maths tex={of.text(name)} display />
        {/if}
      {:else}
        <TextInput
          ariaLabel={text}
          value={of.text(name)}
          type={kind.kind === "plain" && kind.max > LONG && name !== "title" && name !== "label"
            ? "multiline"
            : "text"}
          rows={1}
          onKeyDown={(event) => {
            // Plain text is one line. A line end would only display as a space.
            if (event.key === "Enter") { event.preventDefault(); }
          }}
          onValueChange={(next) => { writeText(next.replaceAll(/\r?\n/g, " ")); }}
        />
      {/if}
    </div>
  {/if}
{/if}

<style>
  .nf-field {
    border: 0;
    display: grid;
    gap: var(--_nf-space-1);
    grid-template-columns: minmax(0, 1fr);
    margin: 0;
    min-width: 0;
    padding: 0;
  }
  .nf-field--row {
    align-items: center;
    display: flex;
    gap: var(--_nf-space-2);
  }
  .nf-field--set {
    display: flex;
    flex-wrap: wrap;
    gap: var(--_nf-space-2);
  }
  .nf-field--block {
    border-inline-start: 2px solid var(--_nf-color-border-subtle);
    padding-inline-start: var(--_nf-space-3);
  }
  .nf-field__label {
    color: var(--_nf-color-text-muted);
    font-size: var(--_nf-font-size-sm);
    font-weight: 600;
    padding: 0;
  }
  .nf-field__opaque {
    margin: 0;
  }
  .nf-field__code {
    background: var(--_nf-color-field-bg);
    border: 1px solid var(--_nf-color-border-subtle);
    border-radius: var(--_nf-radius-control);
    color: inherit;
    font-family: var(--_nf-font-mono);
    font-size: 0.9em;
    padding: var(--_nf-space-2);
    resize: vertical;
    tab-size: 2;
    width: 100%;
  }
</style>
