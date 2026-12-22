import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render, waitFor, within } from "../render";

import "../../src/editor-registrations";
import { getBlockEditor, isBlockContentEmpty } from "../../src/editor-registry";
import { registerMediaSource, unregisterMediaSource } from "../../src/media-source";
import type { MediaSource } from "../../src/media-source";

const EditorComponent = getBlockEditor(undefined, "download_card");

const resolvedByRef: Record<
  string,
  { url: string; filename: string; size?: number; mime?: string }
> = {
  "m-1": {
    url: "https://files.example/trail-map.pdf",
    filename: "trail-map.pdf",
    size: 2 * 1024 * 1024,
    mime: "application/pdf"
  },
  "m-2": {
    url: "https://files.example/checklist.docx",
    filename: "checklist.docx"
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

describe("nightfire/download-card block", () => {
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
      block: { id: "block-1", type: "download_card", data: {} },
      onChange
    });
    const button = within(view.container).getByRole("button", { name: "Choose files" });
    await fireEvent.click(button);
    await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
    await fireEvent.input(
      within(view.container).getByPlaceholderText("Card description (optional)"),
      { target: { value: "text" } }
    );
    expect(onChange.mock.calls.at(-1)![0].id).toBe("block-1");
  });

  it("registers the editor", () => {
    expect(EditorComponent).toBeTruthy();
  });

  it("answers emptiness from the file references alone", () => {
    expect(isBlockContentEmpty({ type: "download_card", data: {} })).toBe(true);
    expect(
      isBlockContentEmpty({ type: "download_card", data: { description: "x", files: [] } })
    ).toBe(true);
    expect(
      isBlockContentEmpty({ type: "download_card", data: { files: [{ media_id: "  " }] } })
    ).toBe(true);
    expect(
      isBlockContentEmpty({ type: "download_card", data: { files: [{ media_id: "m-1" }] } })
    ).toBe(false);
  });

  it("round-trips a multi-file pick, a card description, and a file description", async () => {
    const pick = mock(async () => [{ media_id: "m-1" }, { media_id: "m-2" }]);
    registerMediaSource(stubSource({ pick }));

    const onChange = mock();
    const view = render(EditorComponent as any, {
      block: { type: "download_card", version: "initial", data: {} },
      onChange
    });

    await fireEvent.click(
      await waitFor(() => within(view.container).getByRole("button", { name: /choose files/i }))
    );

    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const afterPick = onChange.mock.calls.at(-1)![0];
    expect(afterPick.type).toBe("download_card");
    expect(afterPick.data.files).toEqual([{ media_id: "m-1" }, { media_id: "m-2" }]);

    // The editor is controlled: the parent feeds each emitted block back
    // before the next interaction, and the rows then show the resolved
    // filename, not just the raw reference.
    let editor = render(EditorComponent as any, { block: afterPick, onChange });
    expect(
      editor.container.querySelector(".underlay-download-card-editor__file-name")!.textContent
    ).toBe("trail-map.pdf");

    await fireEvent.input(
      editor.container.querySelector('input[placeholder="Card description (optional)"]')!,
      { target: { value: "Field guides" } }
    );
    await waitFor(() => expect(onChange.mock.calls.length).toBe(2));

    editor = render(EditorComponent as any, { block: onChange.mock.calls.at(-1)![0], onChange });
    const titleInput = editor.container.querySelector(
      'input[placeholder="File title (optional)"]'
    ) as HTMLInputElement;
    expect(titleInput).toBeTruthy();
    await fireEvent.input(titleInput, { target: { value: "Trail map" } });
    await waitFor(() => expect(onChange.mock.calls.length).toBe(3));

    editor = render(EditorComponent as any, { block: onChange.mock.calls.at(-1)![0], onChange });
    const fileInput = editor.container.querySelector(
      'input[placeholder="File description (optional)"]'
    ) as HTMLInputElement;
    expect(fileInput).toBeTruthy();
    await fireEvent.input(fileInput, { target: { value: "Print before the walk" } });
    await waitFor(() => expect(onChange.mock.calls.length).toBe(4));

    const last = onChange.mock.calls.at(-1)![0];
    expect(last.data).toEqual({
      description: "Field guides",
      files: [
        { media_id: "m-1", title: "Trail map", description: "Print before the walk" },
        { media_id: "m-2" }
      ]
    });
  });

  it("changes nothing when the picker is cancelled and skips duplicates", async () => {
    const pick = mock(async (): Promise<Array<{ media_id: string }> | null> => [
      { media_id: "m-1" }
    ]);
    registerMediaSource(stubSource({ pick }));

    const onChange = mock();
    const view = render(EditorComponent as any, {
      block: { type: "download_card", version: "initial", data: { files: [{ media_id: "m-1" }] } },
      onChange
    });

    const pickButton = await waitFor(() =>
      within(view.container).getByRole("button", { name: /add files/i })
    );

    // Picking the file the card already holds adds nothing.
    await fireEvent.click(pickButton);
    await waitFor(() => expect(pick).toHaveBeenCalledTimes(1));
    expect(onChange).not.toHaveBeenCalled();

    // Cancelling the picker changes nothing.
    pick.mockResolvedValueOnce(null);
    await fireEvent.click(pickButton);
    await waitFor(() => expect(pick).toHaveBeenCalledTimes(2));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("survives the scenario oracle: pick, save, reload and clear a title", async () => {
    // 1. Pick two files, describe the card and one file.
    registerMediaSource(
      stubSource({ pick: async () => [{ media_id: "m-1" }, { media_id: "m-2" }] })
    );

    const onChange = mock();
    let editorView = render(EditorComponent as any, {
      block: { type: "download_card", version: "initial", data: {} },
      onChange
    });
    await fireEvent.click(
      await waitFor(() =>
        within(editorView.container).getByRole("button", { name: /choose files/i })
      )
    );
    await waitFor(() => expect(onChange).toHaveBeenCalled());

    // The parent feeds each emitted block back before the next interaction.
    editorView = render(EditorComponent as any, {
      block: onChange.mock.calls.at(-1)![0],
      onChange
    });
    await fireEvent.input(
      editorView.container.querySelector('input[placeholder="Card description (optional)"]')!,
      { target: { value: "Field guides" } }
    );
    await waitFor(() => expect(onChange.mock.calls.length).toBe(2));

    editorView = render(EditorComponent as any, {
      block: onChange.mock.calls.at(-1)![0],
      onChange
    });
    await fireEvent.input(
      editorView.container.querySelector('input[placeholder="File title (optional)"]')!,
      { target: { value: "Trail map" } }
    );
    await waitFor(() => expect(onChange.mock.calls.length).toBe(3));

    editorView = render(EditorComponent as any, {
      block: onChange.mock.calls.at(-1)![0],
      onChange
    });
    await fireEvent.input(
      editorView.container.querySelector('input[placeholder="File description (optional)"]')!,
      { target: { value: "Print before the walk" } }
    );
    await waitFor(() => expect(onChange.mock.calls.length).toBe(4));

    // 2. Save: the last emitted payload is what the consumer stores.
    const saved = onChange.mock.calls.at(-1)![0];

    const clearChange = mock();
    const clearView = render(EditorComponent as any, { block: saved, onChange: clearChange });
    await fireEvent.input(
      clearView.container.querySelector('input[placeholder="File title (optional)"]')!,
      { target: { value: "" } }
    );
    await waitFor(() => expect(clearChange).toHaveBeenCalled());
    const cleared = clearChange.mock.calls.at(-1)![0];
    expect(cleared.data.files[0]).toEqual({
      media_id: "m-1",
      description: "Print before the walk"
    });
    expect(cleared.data.files[1]).toEqual({ media_id: "m-2" });
  });

  it("falls back to media_id when resolve() throws or omits a URL in DownloadCardEditor", () => {
    registerMediaSource(
      stubSource({
        resolve: () => {
          throw new Error("resolve failed");
        }
      })
    );
    const throwingView = render(EditorComponent as any, {
      block: { type: "download_card", version: "initial", data: { files: [{ media_id: "m-1" }] } },
      onChange: mock()
    });
    expect(
      throwingView.container.querySelector(".underlay-download-card-editor__file-name")!.textContent
    ).toBe("m-1");

    registerMediaSource(
      stubSource({
        resolve: () => ({ url: "", filename: "ignored.pdf" })
      })
    );
    const blankUrlView = render(EditorComponent as any, {
      block: { type: "download_card", version: "initial", data: { files: [{ media_id: "m-2" }] } },
      onChange: mock()
    });
    expect(
      blankUrlView.container.querySelector(".underlay-download-card-editor__file-name")!.textContent
    ).toBe("m-2");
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
      block: { type: "download_card", version: "initial", data: {} },
      onChange
    });
    await fireEvent.click(
      await waitFor(() => within(view.container).getByRole("button", { name: /choose files/i }))
    );
    await waitFor(() => expect(pick).toHaveBeenCalled());

    await cleanup();
    resolvePick([{ media_id: "m-1" }]);
    await waitFor(() => expect(true).toBe(true));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("renders externally authored duplicate media_id entries without crashing", async () => {
    registerMediaSource(stubSource());
    const onChange = mock();
    const view = render(EditorComponent as any, {
      block: {
        type: "download_card",
        version: "initial",
        data: {
          files: [
            { media_id: "m-1", title: "First copy" },
            { media_id: "m-1", title: "Second copy" }
          ]
        }
      },
      onChange
    });

    const rows = view.container.querySelectorAll(".underlay-download-card-editor__file");
    expect(rows).toHaveLength(2);
    const removeButtons = within(view.container).getAllByRole("button", { name: "Remove" });
    await fireEvent.click(removeButtons[0]!);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]![0].data.files).toEqual([
      { media_id: "m-1", title: "Second copy" }
    ]);
  });
});
