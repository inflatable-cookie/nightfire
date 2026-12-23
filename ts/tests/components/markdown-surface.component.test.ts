import { describe, expect, it, mock } from "bun:test";
import { MarkdownEditorSurface } from "../../src/markdown";
import { catalogue, settled } from "../editor";
import { fireEvent, render } from "../render";

function open(props: Record<string, unknown>) {
  const view = render(MarkdownEditorSurface, { catalogue, label: "Notes", ...props });
  return { ...view, box: view.getByLabelText<HTMLTextAreaElement>("Notes") };
}

describe("MarkdownEditorSurface", () => {
  it("previews what the checker reads, as elements", () => {
    const { container } = open({
      value: "**Mind** the <img src=x onerror=alert(1)> gulls\n\n[Go](javascript:alert(1))"
    });
    expect(container.querySelector("img, script, a[href^='javascript']")).toBeNull();
    const good = open({ value: "**Mind** the gulls" });
    expect(good.container.querySelector("strong")?.textContent).toBe("Mind");
  });

  it("says why there is no preview", () => {
    const { container } = open({ value: "<b>raw</b>" });
    expect(container.querySelector("[role=status], [data-nightfire-block]")).not.toBeNull();
    expect(container.querySelector("b")).toBeNull();
  });

  it("is a plain field without a catalogue", async () => {
    const onChange = mock();
    const { box, container } = open({ catalogue: null, value: "**a**", onChange });
    expect(container.querySelector("strong")).toBeNull();
    await fireEvent.input(box, { target: { value: "b" } });
    expect(onChange).toHaveBeenCalledWith("b");
  });

  it("puts marks round the selection, and at the start of the line", async () => {
    const onChange = mock();
    const { box, getByRole } = open({ value: "one two", onChange });
    await settled();
    box.setSelectionRange(4, 7);
    await fireEvent.click(getByRole("button", { name: "Bold" }));
    await settled();
    expect(box.value).toBe("one **two**");
    expect([box.selectionStart, box.selectionEnd]).toEqual([6, 9]);
    await fireEvent.click(getByRole("button", { name: "List" }));
    await settled();
    expect(onChange).toHaveBeenLastCalledWith("- one **two**");
  });
});
