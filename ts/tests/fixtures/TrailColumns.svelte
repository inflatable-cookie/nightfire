<script lang="ts">
  import { Blocks, Inline } from "@inflatable-cookie/nightfire/renderer";
  import type { BlockProps, RenderBlock } from "@inflatable-cookie/nightfire/renderer";
  import type { Inline as InlineValue } from "@inflatable-cookie/nightfire/format";

  declare module "@inflatable-cookie/nightfire/renderer" {
    interface CustomReadBlocks {
      "demo.columns@1": {
        readonly type: "demo.columns@1";
        readonly id?: string;
        readonly stem: ReadonlyArray<RenderBlock | string>;
        readonly columns: ReadonlyArray<{
          readonly id: string;
          readonly title: InlineValue<RenderBlock>;
          readonly body: ReadonlyArray<RenderBlock | string>;
        }>;
      };
    }
  }

  let { block, attributes }: BlockProps<"demo.columns@1"> = $props();
</script>

<section {...attributes} aria-label="Route choices">
  <Blocks of={block.stem} />
  {#each block.columns as column}
    <section id={column.id} aria-labelledby={`${column.id}-title`}>
      <h2 id={`${column.id}-title`}><Inline of={column.title} /></h2>
      <Blocks of={column.body} />
    </section>
  {/each}
</section>
