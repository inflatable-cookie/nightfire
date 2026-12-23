import { describe, expect, it } from "bun:test";
import type { Piece } from "../../src/editor/nodes.svelte";
import { fromDoc, pair, slice, survives, toDoc, toggleStyle } from "../../src/editor/writing";
import type { Line } from "../../src/editor/writing";

const line = (...pieces: Array<Piece>): Line => ({ level: 0, pieces });

const of = (...words: Array<string>) => words.map((word) => line(word));

describe("the writing surface's document", () => {
  it("gives back every sentence it takes", () => {
    const taken = [
      line(),
      line("Plain"),
      { level: 3, pieces: ["Heading"] },
      line("a ", { text: "b", styles: ["strong", "emphasis"] }, { text: "c", styles: ["code"] }),
      line({ link: "https://example.com", text: "Go" }, { break: true }, "on"),
      line({ link: "#top", text: ["Up ", { text: "there", styles: ["strong"] }] }),
      line({ link: "/a", text: "a" }, { link: "/b", text: "b" })
    ];
    for (const each of taken) {
      expect(survives(each), JSON.stringify(each)).toBe(true);
      expect(fromDoc(toDoc([each]))).toEqual([each]);
    }
  });

  it("turns away what it would change", () => {
    const refused = [
      line({ text: "2", styles: ["superscript"] }),
      line({ math: "x" }),
      line({ text: "a", styles: ["strong", "code"] }),
      line({ link: "media:guide", text: "File" }),
      line({ link: "/a", text: [{ text: "a", styles: ["code"] }] }),
      // Two links to one place would come back as one.
      line({ link: "/a", text: "a" }, { link: "/a", text: "b" }),
      line("a\nb")
    ];
    for (const each of refused) {
      expect(survives(each), JSON.stringify(each)).toBe(false);
    }
  });
});

describe("places in a sentence", () => {
  const pieces: Array<Piece> = ["ab", { math: "x" }, { link: "/a", text: "cd" }, "ef"];

  it("cuts words and links, and never a chip", () => {
    expect(slice(pieces, 1, 4)).toEqual(["b", { math: "x" }, { link: "/a", text: "c" }]);
    expect([...slice(pieces, 0, 3), ...slice(pieces, 3)]).toEqual(pieces);
  });

  it("styles a range, and clears it when all of it has the style", () => {
    const strong = toggleStyle(["abcd"], 1, 3, "strong");
    expect(strong).toEqual(["a", { text: "bc", styles: ["strong"] }, "d"]);
    expect(toggleStyle(strong, 1, 3, "strong")).toEqual(["abcd"]);
    const raised = toggleStyle(["abcd"], 1, 3, "superscript");
    expect(toggleStyle(raised, 1, 3, "subscript")).toEqual([
      "a",
      { text: "bc", styles: ["subscript"] },
      "d"
    ]);
  });
});

describe("matching new lines to old blocks", () => {
  it.each([
    ["typing", of("a", "b", "c"), of("a", "bx", "c"), [0, 1, 2]],
    ["a split", of("a", "bc", "d"), of("a", "b", "c", "d"), [0, 1, null, 2]],
    ["a join", of("a", "b", "c"), of("ab", "c"), [0, 2]],
    ["a paste", of("a", "d"), of("a", "b", "c", "d"), [0, null, null, 1]],
    ["nothing left", of("a"), [], []]
  ])("%s", (_name, before, after, expected) => {
    expect(pair(before, after)).toEqual(expected);
  });
});
