import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render, waitFor, within } from "../render";

import "../../src/editor-registrations";
import { getBlockEditor, isBlockContentEmpty } from "../../src/editor-registry";
import { MediaKind, registerMediaSource, unregisterMediaSource } from "../../src/media-source";
import type { MediaSource, ResolvedMedia } from "../../src/media-source";
import { createRichTextImageRequest } from "../../src/rich-text/images";

const EditorComponent = getBlockEditor(undefined, "image");

const resolvedByRef: Record<string, ResolvedMedia> = {
  "img-1": {
    url: "https://files.example/hero.jpg",
    filename: "hero.jpg",
    width: 1600,
    height: 900,
    title: "Library title"
  },
  "img-2": {
    url: "https://files.example/icon.png",
    filename: "icon.png"
  }
};

function stubSource(overrides: Partial<MediaSource> = {}): MediaSource {
  return {
    pick: async () => null,
    resolve: (reference) => resolvedByRef[reference.media_id] ?? null,
    ...overrides
  };
}

afterEach(() => {
  unregisterMediaSource();
});

describe("nightfire/image block", () => {
  it("recovers from a rejected picker and keeps the block id", async () => {
    registerMediaSource(
      stubSource({
        pick: async () => {
          throw new Error("unavailable");
        }
      })
    );
    const onChange = mock();
    const view = render(EditorComponent as any, {
      block: { id: "block-1", type: "image", data: {} },
      onChange
    });
    const button = within(view.container).getByRole("button", { name: "Choose image" });
    await fireEvent.click(button);
    await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
    await fireEvent.input(within(view.container).getByPlaceholderText("Alt text"), {
      target: { value: "text" }
    });
    expect(onChange.mock.calls.at(-1)![0].id).toBe("block-1");
  });

  it("registers the editor", () => {
    expect(EditorComponent).toBeTruthy();
  });

  it("answers emptiness from the reference alone", () => {
    expect(isBlockContentEmpty({ type: "image", data: {} })).toBe(true);
    expect(isBlockContentEmpty({ type: "image", data: { alt: "x" } })).toBe(true);
    expect(isBlockContentEmpty({ type: "image", data: { media_id: "  " } })).toBe(true);
    expect(isBlockContentEmpty({ type: "image", data: { media_id: "img-1" } })).toBe(false);
  });

  it("round-trips a single image pick with alt text next to the picker", async () => {
    const pick = mock(async () => [{ media_id: "img-1" }]);
    registerMediaSource(stubSource({ pick }));

    const onChange = mock();
    const view = render(EditorComponent as any, {
      block: { type: "image", version: "initial", data: {} },
      onChange
    });

    await fireEvent.click(
      await waitFor(() => within(view.container).getByRole("button", { name: /choose image/i }))
    );

    await waitFor(() => expect(onChange).toHaveBeenCalled());
    // The picker is asked for a single image, not an open multi-pick.
    expect(pick).toHaveBeenCalledWith({ multiple: false, filterKind: MediaKind.Image });
    const afterPick = onChange.mock.calls.at(-1)![0];
    expect(afterPick.type).toBe("image");
    // A URL is never stored: the reference round-trips alone.
    expect(afterPick.data).toEqual({ media_id: "img-1" });
    expect(JSON.stringify(afterPick)).not.toContain("https://files.example");

    // The parent feeds the emitted block back; the row shows the resolved
    // filename and the alt field sits next to the picker.
    const editor = render(EditorComponent as any, { block: afterPick, onChange });
    expect(editor.container.querySelector(".underlay-image-editor__file-name")!.textContent).toBe(
      "hero.jpg"
    );
    const altInput = editor.container.querySelector(
      'input[placeholder="Alt text"]'
    ) as HTMLInputElement;
    expect(altInput).toBeTruthy();
    await fireEvent.input(altInput, { target: { value: "A hero shot" } });
    await waitFor(() => expect(onChange.mock.calls.length).toBe(2));
    expect(onChange.mock.calls.at(-1)![0].data).toEqual({
      media_id: "img-1",
      alt: "A hero shot"
    });
  });

  it("changes nothing when the picker is cancelled", async () => {
    registerMediaSource(stubSource({ pick: async () => null }));

    const onChange = mock();
    const view = render(EditorComponent as any, {
      block: { type: "image", version: "initial", data: {} },
      onChange
    });

    await fireEvent.click(
      await waitFor(() => within(view.container).getByRole("button", { name: /choose image/i }))
    );
    await waitFor(() =>
      expect(within(view.container).getByRole("button", { name: /choose image/i })).toBeTruthy()
    );
    expect(onChange).not.toHaveBeenCalled();
  });

  it("supplies the rich-text host function only with a source registered", async () => {
    unregisterMediaSource();
    expect(createRichTextImageRequest()).toBeNull();

    registerMediaSource(stubSource({ pick: async () => [{ media_id: "img-1" }] }));
    const request = createRichTextImageRequest();
    expect(request).not.toBeNull();

    const input = await request!();
    expect(input).toEqual({
      src: "https://files.example/hero.jpg",
      alt: "",
      title: "Library title"
    });

    registerMediaSource(stubSource({ pick: async () => null }));
    expect(await createRichTextImageRequest()!()).toBeNull();

    registerMediaSource(stubSource({ pick: async () => [{ media_id: "unknown" }] }));
    expect(await createRichTextImageRequest()!()).toBeNull();

    registerMediaSource(
      stubSource({
        pick: async () => {
          throw new Error("picker failed");
        }
      })
    );
    expect(await createRichTextImageRequest()!()).toBeNull();

    registerMediaSource(
      stubSource({
        pick: async () => [{ media_id: "img-1" }],
        resolve: () => {
          throw new Error("resolve failed");
        }
      })
    );
    expect(await createRichTextImageRequest()!()).toBeNull();

    registerMediaSource(
      stubSource({
        pick: async () => [{ media_id: "img-1" }],
        resolve: () => ({ url: "   ", filename: "blank.jpg" })
      })
    );
    expect(await createRichTextImageRequest()!()).toBeNull();
  });

  it("falls back to media_id when resolve() throws or omits a URL in ImageEditor", () => {
    registerMediaSource(
      stubSource({
        resolve: () => {
          throw new Error("resolve failed");
        }
      })
    );
    const throwingView = render(EditorComponent as any, {
      block: { type: "image", version: "initial", data: { media_id: "img-1" } },
      onChange: mock()
    });
    expect(
      throwingView.container.querySelector(".underlay-image-editor__file-name")!.textContent
    ).toBe("img-1");

    registerMediaSource(
      stubSource({
        resolve: () => ({ url: "   ", filename: "ignored.jpg" })
      })
    );
    const blankUrlView = render(EditorComponent as any, {
      block: { type: "image", version: "initial", data: { media_id: "img-2" } },
      onChange: mock()
    });
    expect(
      blankUrlView.container.querySelector(".underlay-image-editor__file-name")!.textContent
    ).toBe("img-2");
  });

  it("never emits after unmount while the picker is pending", async () => {
    let resolvePick!: (value: Array<{ media_id: string }> | null) => void;
    const pick = mock(
      () =>
        new Promise<Array<{ media_id: string }> | null>((resolve) => {
          resolvePick = resolve;
        })
    );
    registerMediaSource(stubSource({ pick }));

    const onChange = mock();
    const view = render(EditorComponent as any, {
      block: { type: "image", version: "initial", data: {} },
      onChange
    });
    await fireEvent.click(
      await waitFor(() => within(view.container).getByRole("button", { name: /choose image/i }))
    );
    await waitFor(() => expect(pick).toHaveBeenCalled());

    await cleanup();
    resolvePick([{ media_id: "img-1" }]);
    await waitFor(() => expect(true).toBe(true));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("drops invalid out-of-enum sizing when editing other fields in ImageEditor", async () => {
    const onChange = mock();
    const view = render(EditorComponent as any, {
      block: {
        type: "image",
        version: "initial",
        data: { media_id: "img-1", alt: "Initial", sizing: "1200px" }
      },
      onChange
    });

    await fireEvent.input(within(view.container).getByPlaceholderText("Alt text"), {
      target: { value: "Updated" }
    });

    const emitted = onChange.mock.calls.at(-1)![0] as { data: Record<string, unknown> };
    expect(emitted.data.alt).toBe("Updated");
    expect(emitted.data.sizing).toBeUndefined();
    expect("sizing" in emitted.data).toBe(false);
  });
});
