import { beforeEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, render, screen, waitFor, within } from "../render";

import NightfireEditorHarness from "../fixtures/NightfireEditorHarness.svelte";

describe("nightfire/NightfireEditor slash commands", () => {
  beforeEach(() => {
    mock.clearAllMocks();
  });

  it("dismisses on an outside press and leaves focus on the target", async () => {
    const view = render(NightfireEditorHarness, {
      modeOverride: "multi",
      slashCommands: { enabled: true }
    });
    const textarea = view.container.querySelector("textarea") as HTMLTextAreaElement;
    textarea.value = "/download";
    textarea.selectionStart = textarea.selectionEnd = textarea.value.length;
    await fireEvent.input(textarea);
    const dialog = await screen.findByRole("dialog", { name: "Slash commands" });
    await fireEvent.pointerDown(within(dialog).getByLabelText("Filter commands"));
    expect(screen.queryByRole("dialog", { name: "Slash commands" })).toBeTruthy();
    const target = document.createElement("button");
    document.body.append(target);
    await fireEvent.pointerDown(target);
    target.focus();
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Slash commands" })).toBeNull()
    );
    expect(document.activeElement).toBe(target);
    target.remove();
  });

  it("keeps the palette closed when its source textarea is refocused", async () => {
    const view = render(NightfireEditorHarness, {
      modeOverride: "multi",
      slashCommands: { enabled: true }
    });
    let textarea = view.container.querySelector("textarea") as HTMLTextAreaElement;
    textarea.value = "/download";
    textarea.selectionStart = textarea.selectionEnd = textarea.value.length;
    await fireEvent.input(textarea);
    await screen.findByRole("dialog", { name: "Slash commands" });
    textarea = view.container.querySelector("textarea") as HTMLTextAreaElement;
    await fireEvent.pointerDown(textarea);
    textarea.focus();
    expect(screen.queryByRole("dialog", { name: "Slash commands" })).toBeNull();
    expect(document.activeElement).toBe(textarea);
  });

  it("keeps a dismissed match closed until its text changes", async () => {
    const view = render(NightfireEditorHarness, {
      modeOverride: "multi",
      slashCommands: { enabled: true }
    });
    async function input(value: string) {
      const textarea = view.container.querySelector("textarea") as HTMLTextAreaElement;
      textarea.value = value;
      textarea.selectionStart = textarea.selectionEnd = value.length;
      await fireEvent.input(textarea);
    }
    await input("/download");
    const dialog = await screen.findByRole("dialog", { name: "Slash commands" });
    await fireEvent.keyDown(within(dialog).getByLabelText("Filter commands"), { key: "Escape" });
    await waitFor(() =>
      expect(document.activeElement).toBe(view.container.querySelector("textarea"))
    );
    await input("/download");
    expect(screen.queryByRole("dialog", { name: "Slash commands" })).toBeNull();
    await input("/heading");
    expect(await screen.findByRole("dialog", { name: "Slash commands" })).toBeTruthy();
    await fireEvent.pointerDown(document.body);
    await input("");
    await input("/heading");
    expect(await screen.findByRole("dialog", { name: "Slash commands" })).toBeTruthy();
  });

  it("opens a different match later in the same block", async () => {
    const view = render(NightfireEditorHarness, {
      modeOverride: "multi",
      slashCommands: { enabled: true }
    });
    const input = async (value: string) => {
      const textarea = view.container.querySelector("textarea")!;
      textarea.value = value;
      textarea.selectionStart = textarea.selectionEnd = value.length;
      await fireEvent.input(textarea);
    };
    await input("/heading");
    await screen.findByRole("dialog", { name: "Slash commands" });
    await fireEvent.pointerDown(document.body);
    await input("/heading /download");
    const dialog = await screen.findByRole("dialog", { name: "Slash commands" });
    expect(within(dialog).getByRole("option", { name: /download/i })).toBeTruthy();
  });

  it("opens a match in a different block after dismissal", async () => {
    const view = render(NightfireEditorHarness, {
      modeOverride: "multi",
      slashCommands: { enabled: true },
      initialValue: {
        schema: "example:content/markup",
        blocks: [
          { id: "first", type: "markdown", version: "initial", data: { text: "" } },
          { id: "second", type: "markdown", version: "initial", data: { text: "" } }
        ]
      }
    });
    const typeSlash = async (index: number) => {
      const textarea = view.container.querySelectorAll("textarea")[index]!;
      textarea.value = "/heading";
      textarea.selectionStart = textarea.selectionEnd = textarea.value.length;
      await fireEvent.input(textarea);
    };
    await typeSlash(0);
    await screen.findByRole("dialog", { name: "Slash commands" });
    await fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog", { name: "Slash commands" })).toBeNull();
    await typeSlash(1);
    expect(await screen.findByRole("dialog", { name: "Slash commands" })).toBeTruthy();
  });

  it("stays inert by default", async () => {
    const view = render(NightfireEditorHarness);
    const textarea = view.container.querySelector("textarea") as HTMLTextAreaElement;

    textarea.value = "/download";
    textarea.selectionStart = textarea.value.length;
    textarea.selectionEnd = textarea.value.length;
    await fireEvent.input(textarea);

    expect(screen.queryByRole("dialog", { name: "Slash commands" })).toBeNull();
  });

  it("opens the slash palette and inserts a new block below the active markdown block", async () => {
    const view = render(NightfireEditorHarness, {
      modeOverride: "multi",
      slashCommands: {
        enabled: true
      }
    });
    const textarea = view.container.querySelector("textarea") as HTMLTextAreaElement;

    textarea.value = "/download";
    textarea.selectionStart = textarea.value.length;
    textarea.selectionEnd = textarea.value.length;
    await fireEvent.input(textarea);

    const dialog = await screen.findByRole("dialog", { name: "Slash commands" });
    expect(dialog).toBeTruthy();

    await fireEvent.click(within(dialog).getByRole("option", { name: /download/i }));

    await waitFor(() => {
      const payload = JSON.parse(screen.getByTestId("nightfire-value").textContent ?? "{}");
      expect(payload.blocks).toHaveLength(2);
      expect(payload.blocks[0].data.text).toBe("");
      expect(payload.blocks[1].type).toBe("download_card");
    });
  });

  it("keeps the id of the block the slash command was typed into", async () => {
    const view = render(NightfireEditorHarness, {
      modeOverride: "multi",
      slashCommands: { enabled: true },
      initialValue: {
        schema: "example:content/markup",
        blocks: [{ id: "nf_typed", type: "markdown", version: "initial", data: { text: "" } }]
      }
    });
    const textarea = view.container.querySelector("textarea") as HTMLTextAreaElement;

    textarea.value = "/download";
    textarea.selectionStart = textarea.value.length;
    textarea.selectionEnd = textarea.value.length;
    await fireEvent.input(textarea);

    const dialog = await screen.findByRole("dialog", { name: "Slash commands" });
    await fireEvent.click(within(dialog).getByRole("option", { name: /download/i }));

    await waitFor(() => {
      const payload = JSON.parse(screen.getByTestId("nightfire-value").textContent ?? "{}");
      expect(payload.blocks[0].id).toBe("nf_typed");
      expect(payload.blocks[1].id).toMatch(/^nf_/);
    });
  });

  it("focuses the block card in the editor that inserted it, not a sibling editor", async () => {
    const firstEditor = render(NightfireEditorHarness, {
      modeOverride: "multi",
      slashCommands: { enabled: true },
      initialValue: {
        schema: "example:content/markup",
        blocks: [
          { id: "nf_first_a", type: "markdown", version: "initial", data: { text: "First" } },
          { id: "nf_first_b", type: "markdown", version: "initial", data: { text: "Second" } }
        ]
      }
    });
    const secondEditor = render(NightfireEditorHarness, {
      modeOverride: "multi",
      slashCommands: { enabled: true },
      initialValue: {
        schema: "example:content/markup",
        blocks: [
          { id: "nf_second_a", type: "markdown", version: "initial", data: { text: "/download" } },
          { id: "nf_second_b", type: "markdown", version: "initial", data: { text: "Other" } }
        ]
      }
    });

    const textarea = secondEditor.container.querySelector("textarea") as HTMLTextAreaElement;
    textarea.selectionStart = textarea.value.length;
    textarea.selectionEnd = textarea.value.length;
    await fireEvent.input(textarea);

    const dialog = await within(secondEditor.container).findByRole("dialog", {
      name: "Slash commands"
    });
    await fireEvent.click(within(dialog).getByRole("option", { name: /download/i }));

    await waitFor(() => {
      const insertedCard = secondEditor.container.querySelector(
        "[data-nightfire-block-card][data-block-index='1']"
      ) as HTMLElement;
      expect(insertedCard.contains(document.activeElement)).toBe(true);
    });
    expect(firstEditor.container.contains(document.activeElement)).toBe(false);
  });

  it("focuses the editing control rather than a toolbar button when inserting a markdown block", async () => {
    const view = render(NightfireEditorHarness, {
      modeOverride: "multi",
      slashCommands: { enabled: true }
    });
    const textarea = view.container.querySelector("textarea") as HTMLTextAreaElement;

    textarea.value = "/markdown";
    textarea.selectionStart = textarea.value.length;
    textarea.selectionEnd = textarea.value.length;
    await fireEvent.input(textarea);

    const dialog = await screen.findByRole("dialog", { name: "Slash commands" });
    await fireEvent.click(within(dialog).getByRole("option", { name: /markdown/i }));

    await waitFor(() => {
      const insertedCard = view.container.querySelector(
        "[data-nightfire-block-card][data-block-index='1']"
      ) as HTMLElement;
      const insertedTextarea = insertedCard?.querySelector("textarea");
      expect(insertedTextarea).toBeTruthy();
      expect(document.activeElement).toBe(insertedTextarea);
    });
  });

  it("closes the palette when a block is reordered away from the slash index", async () => {
    const view = render(NightfireEditorHarness, {
      modeOverride: "multi",
      slashCommands: { enabled: true },
      initialValue: {
        schema: "example:content/markup",
        blocks: [
          { id: "nf_first", type: "markdown", version: "initial", data: { text: "/down" } },
          { id: "nf_second", type: "markdown", version: "initial", data: { text: "Other" } }
        ]
      }
    });
    const textarea = view.container.querySelector("textarea") as HTMLTextAreaElement;
    textarea.selectionStart = textarea.value.length;
    textarea.selectionEnd = textarea.value.length;
    await fireEvent.input(textarea);

    await screen.findByRole("dialog", { name: "Slash commands" });

    const moveDown = view.container.querySelector<HTMLElement>('button[aria-label="Move down"]');
    expect(moveDown).toBeTruthy();
    await fireEvent.click(moveDown!);

    expect(screen.queryByRole("dialog", { name: "Slash commands" })).toBeNull();
  });

  it("closes the palette when the block type changes", async () => {
    const view = render(NightfireEditorHarness, {
      modeOverride: "multi",
      slashCommands: { enabled: true },
      initialValue: {
        schema: "example:content/markup",
        blocks: [
          { id: "nf_typed_markdown", type: "markdown", version: "initial", data: { text: "/d" } }
        ]
      }
    });
    const textarea = view.container.querySelector("textarea") as HTMLTextAreaElement;
    textarea.selectionStart = textarea.value.length;
    textarea.selectionEnd = textarea.value.length;
    await fireEvent.input(textarea);

    await screen.findByRole("dialog", { name: "Slash commands" });

    const typeSelect = view.container.querySelector("select") as HTMLSelectElement;
    await fireEvent.change(typeSelect, { target: { value: "download_card" } });

    expect(screen.queryByRole("dialog", { name: "Slash commands" })).toBeNull();
  });
});
