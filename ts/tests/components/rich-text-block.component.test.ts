import { describe, expect, it, mock } from "bun:test";
import { fireEvent, render, waitFor } from "../render";

// ProseMirror reads geometry when it scrolls the selection into view. jsdom has
// no layout, so the Range and Node geometry calls it makes are stubbed.
const emptyRect = {
  top: 0,
  left: 0,
  bottom: 0,
  right: 0,
  width: 0,
  height: 0,
  x: 0,
  y: 0,
  toJSON() {}
};
for (const proto of [Node.prototype, (globalThis as any).Range?.prototype].filter(Boolean)) {
  if (typeof proto.getClientRects !== "function") {
    proto.getClientRects = () => [];
  }
  if (typeof proto.getBoundingClientRect !== "function") {
    proto.getBoundingClientRect = () => emptyRect;
  }
}

import "../../src/editor-registrations";
import { getBlockEditor } from "../../src/editor-registry";
const EditorComponent = getBlockEditor(undefined, "rich_text");

describe("nightfire/rich-text block", () => {
  it("registers the editor", () => {
    expect(EditorComponent).toBeTruthy();
  });

  it("round-trips an edit as ProseMirror document JSON", async () => {
    const onChange = mock();
    const view = render(EditorComponent as any, {
      block: {
        type: "rich_text",
        version: "initial",
        data: {
          document: {
            type: "doc",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Start" }] }]
          }
        }
      },
      onChange
    });

    await waitFor(() =>
      expect(view.container.querySelector('[contenteditable="true"]')).toBeTruthy()
    );
    const editable = view.container.querySelector('[contenteditable="true"]') as HTMLElement;
    expect(editable.textContent).toContain("Start");

    editable.focus();
    editable.textContent = "Start edited";
    await fireEvent.input(editable, { inputType: "insertText", data: "x" });

    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const next = onChange.mock.calls.at(-1)![0];
    expect(next.type).toBe("rich_text");
    expect(next.version).toBe("initial");
    expect(typeof next.data.document).toBe("object");
    expect(next.data.document.type).toBe("doc");
    expect(JSON.stringify(next.data.document)).toContain("Start edited");
  });
});
