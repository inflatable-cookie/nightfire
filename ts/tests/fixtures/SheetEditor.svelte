<script lang="ts">
  import { getEditor } from "../../src/editor";
  import type { BlockEditorProps } from "../../src/editor";

  let { block }: BlockEditorProps = $props();
  const store = getEditor();

  function sheetName(): string {
    const raw = block.state.values.workbook;
    const json = raw && typeof raw === "object" && "json" in raw ? raw.json : undefined;
    if (!json || typeof json !== "object" || !("sheets" in json) || !Array.isArray(json.sheets)) {
      return "";
    }
    const [first] = json.sheets as Array<unknown>;
    return first && typeof first === "object" && "name" in first && typeof first.name === "string"
      ? first.name
      : "";
  }

  function write(next: string): void {
    const field = block.field("workbook");
    if (field?.kind.kind !== "opaque") {
      return;
    }
    store.set(
      block,
      "workbook",
      next === "" ? undefined : store.loader.value(field.kind, { sheets: [{ name: next }] }),
      { merge: true }
    );
  }
</script>

<input
  type="text"
  aria-label="Workbook sheet name"
  value={sheetName()}
  oninput={({ currentTarget }) => {
    write(currentTarget.value);
  }}
/>
