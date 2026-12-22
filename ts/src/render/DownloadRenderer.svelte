<script lang="ts">
  import { plainText, resolveMedia } from "./addresses";
  import { getRenderer } from "./context";
  import type { BlockProps } from "./types";

  let { block, attributes }: BlockProps<"download@1"> = $props();
  const context = getRenderer();

  function fileSize(bytes: number | undefined): string | undefined {
    if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {return;}
    const units = ["B", "KB", "MB", "GB", "TB"];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit += 1;
    }
    const rounded = unit === 0 ? Math.round(value) : Math.round(value * 10) / 10;
    return `${rounded} ${units[unit]}`;
  }
</script>

<div {...attributes}>
  {#if block.description}<p>{plainText(block.description)}</p>{/if}
  <ul>
    {#each block.files as file}
      {@const media = resolveMedia(context().media, file.media)}
      {@const size = fileSize(media?.size)}
      <li id={file.id} data-nightfire-unresolved={media ? undefined : file.media}
        data-file-size={media?.size} data-file-mime={media?.mime}>
        {#if file.title}<p>{plainText(file.title)}</p>{/if}
        {#if media}
          <a href={media.url} download={media.filename}>{plainText(media.filename)}</a>
          {#if media.mime}<span>{media.mime}</span>{/if}
          {#if size}<span>{size}</span>{/if}
        {/if}
        {#if file.description}<p>{plainText(file.description)}</p>{/if}
      </li>
    {/each}
  </ul>
</div>
