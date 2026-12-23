<script lang="ts">
  // Any child field: the document's, a list item's, a cell's or a product block's.
  import AddBlock from "./AddBlock.svelte";
  import BlockFrame from "./BlockFrame.svelte";
  import { getEditor } from "./context";
  import type { EditorNode } from "./nodes.svelte";
  import type { List } from "./tree";
  import { isText, lineOf, RUN_LIMIT, survives } from "./writing";
  import WritingRun from "./WritingRun.svelte";

  type Segment = { key: string; run: Array<EditorNode> } | { key: string; block: EditorNode }
    | { key: string; after: EditorNode };

  let { list, label }: { list: List; label: string } = $props();
  const store = getEditor();

  const blocks = $derived(list.node.nodes(list.field));
  const writes = $derived(
    store.choices(list).some((type) => type.startsWith("paragraph@")) ||
      blocks.some((block) => block.state.type.startsWith("paragraph@"))
  );

  /** A block joins its neighbours only if the writing surface keeps it exactly. */
  function joins(block: EditorNode): boolean {
    return (
      store.apart !== block &&
      block.state.id === undefined &&
      isText(block) &&
      survives(lineOf(block))
    );
  }

  function same(one: Segment, other: Segment): boolean {
    return "run" in one && "run" in other
      ? one.run.length === other.run.length && one.run.every((block, at) => block === other.run[at])
      : ("block" in one && "block" in other && one.block === other.block) ||
        ("after" in one && "after" in other && one.after === other.after);
  }

  // The last segments. One that didn't change is used again, or a letter typed in one
  // paragraph would draw everything beside it.
  let before: ReadonlyArray<Segment> = [];

  const segments = $derived.by(() => {
    const found: Array<Segment> = [];
    let runs = 0;
    for (const block of blocks) {
      if (!joins(block)) {
        found.push({ key: block.key, block });
        if (store.afterPaste === block) {
          found.push({ key: `after ${block.key}`, after: block });
        }
        continue;
      }
      const last = found.at(-1);
      if (last && "run" in last && last.run.length < RUN_LIMIT) {
        last.run.push(block);
      } else {
        // Named by its place, so a surface outlives the paragraphs that come and go.
        found.push({ key: `run ${runs}`, run: [block] });
        runs += 1;
      }
    }
    if (found.length === 0 && writes) {
      found.push({ key: "run 0", run: [] });
    }
    const old = new Map(before.map((segment) => [segment.key, segment]));
    before = found.map((segment) => {
      const last = old.get(segment.key);
      return last && same(last, segment) ? last : segment;
    });
    return before;
  });
</script>

<div class="nf-list" role="list" aria-label={label} data-nightfire-list={list.field}>
  {#each segments as segment (segment.key)}
    {#if "run" in segment}
      <WritingRun {list} blocks={segment.run} {label} />
    {:else if "after" in segment}
      <WritingRun {list} blocks={[]} {label} afterBlock={segment.after} />
    {:else}
      <BlockFrame node={segment.block} />
    {/if}
  {/each}
</div>
{#if (blocks.length === 0 && !writes) || list.node.kind === "root"}
  <AddBlock {list} {label} />
{/if}

<style>
  .nf-list {
    display: grid;
    gap: var(--_nf-space-2);
    grid-template-columns: minmax(0, 1fr);
  }
</style>
