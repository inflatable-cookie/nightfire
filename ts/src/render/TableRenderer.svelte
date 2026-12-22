<script lang="ts">
  import Blocks from "./Blocks.svelte";
  import Inline from "./Inline.svelte";
  import type { ReadTableBlock } from "../generated/types";
  import type { BlockProps } from "./types";

  let { block, attributes }: BlockProps<"table@1"> = $props();

  // HTML has one leading head group. A rowspan cannot cross a row group.
  function headLength(rows: ReadTableBlock["rows"]): number {
    let coveredThrough = 0;
    let count = 0;
    for (const [index, row] of rows.entries()) {
      if (row.cells.some((cell) => typeof cell === "string" || !cell.header)) {
        return coveredThrough > index ? 0 : count;
      }
      if (row.cells.length === 0 && coveredThrough <= index) {break;}
      count += 1;
      for (const cell of row.cells) {
        if (typeof cell !== "string") {
          coveredThrough = Math.max(coveredThrough, index + (cell.rowspan ?? 1));
        }
      }
    }
    return count;
  }

  type Cell = Exclude<ReadTableBlock["rows"][number]["cells"][number], string>;

  function cellValue(cell: string | Cell): Omit<Cell, "body"> & { body?: string | Cell["body"] } {
    return typeof cell === "string" ? { body: cell } : cell;
  }

  const head = $derived(headLength(block.rows));
</script>

{#snippet rows(values: ReadTableBlock["rows"])}
  {#each values as row}
    <tr id={row.id}>
      {#each row.cells as value}
        {@const cell = cellValue(value)}
        {@const only = Array.isArray(cell.body) && cell.body.length === 1 ? cell.body[0] : undefined}
        <svelte:element
          this={cell.header ? "th" : "td"}
          id={cell.id}
          scope={cell.header === "column" ? "col" : cell.header}
          colspan={cell.colspan}
          rowspan={cell.rowspan}
          data-align={cell.align}
          data-valign={cell.valign}
          data-border-top={cell.borders?.includes("top") || undefined}
          data-border-right={cell.borders?.includes("right") || undefined}
          data-border-bottom={cell.borders?.includes("bottom") || undefined}
          data-border-left={cell.borders?.includes("left") || undefined}
          style:text-align={cell.align}
          style:vertical-align={cell.valign}
        >
          <Blocks of={cell.body} compact={typeof cell.body === "string" || typeof only === "string" || only?.type === "paragraph@1"} />
        </svelte:element>
      {/each}
    </tr>
  {/each}
{/snippet}

<table {...attributes}>
  {#if block.caption}<caption><Inline of={block.caption} /></caption>{/if}
  {#if head}<thead>{@render rows(block.rows.slice(0, head))}</thead>{/if}
  {#if head < block.rows.length}<tbody>{@render rows(block.rows.slice(head))}</tbody>{/if}
</table>
