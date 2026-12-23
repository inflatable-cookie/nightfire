import { describe, expect, it } from "bun:test";
import { Driver, engine } from "./driver";
import type { Body } from "./driver";
import { quote } from "./places";

const page = new Driver();
/** The most blocks a document may hold, and more than one child field may. */
const LIMIT = 20_000;
const FIELD = 1000;
/**
 * Slower than this and typing is felt to lag. `work` is the editor's share, up to the next
 * frame. `drawn` adds the browser's, which lays out and paints however long the page is.
 */
const FELT = { work: 50, drawn: 100 };

const paragraphs = (count: number): Body =>
  Array.from({ length: count }, (_, at) => `Paragraph ${at} is a line of ordinary length.`);

function blocks(count: number): Body {
  if (count <= FIELD) {
    return paragraphs(count);
  }
  const body: Array<unknown> = ["Paragraph 0 is where the typing goes."];
  for (let left = count - 1; left > 0;) {
    const inside = Math.min(left - 1, FIELD);
    body.push(quote(...paragraphs(inside)));
    left -= inside + 1;
  }
  return body;
}

const median = (times: ReadonlyArray<number>) =>
  [...times].sort((a, b) => a - b)[times.length >> 1] ?? Number.NaN;
const shown = (time: number) => `${time.toFixed(1)} ms`;

type Times = { work: Array<number>; drawn: Array<number> };

async function timed(keys: () => Promise<void>): Promise<Times> {
  await page.run(() => {
    performance.clearMeasures();
    window.proof.timing = new AbortController();
    window.addEventListener(
      "keydown",
      () => {
        const start = performance.now();
        requestAnimationFrame(() => {
          performance.measure("work", { start });
          setTimeout(() => performance.measure("drawn", { start }));
        });
      },
      { capture: true, signal: window.proof.timing.signal }
    );
  });
  await keys();
  return page.run(() => {
    window.proof.timing?.abort();
    const [work = [], drawn = []] = ["work", "drawn"].map((name) =>
      performance.getEntriesByName(name).map(({ duration }) => duration)
    );
    return { work, drawn };
  });
}

describe(`${engine}, typing in a long document`, () => {
  it.each([300, 1000, LIMIT])(
    "keeps up at %d blocks",
    async (count) => {
      await page.open(blocks(count));
      const checks = await page.run(() =>
        [1, 2, 3, 4, 5].map(() => {
          const start = performance.now();
          window.proof.editor?.check();
          return performance.now() - start;
        })
      );
      await page.run(() => {
        const first = document.querySelector<HTMLElement>(".ProseMirror");
        first?.focus();
        const text = first?.firstElementChild?.firstChild;
        if (text) {
          getSelection()?.collapse(text, 3);
        }
      });
      await page.settle();
      const typing = await timed(async () => {
        // Pauses long enough for the check to run, so that it is in the count.
        for (let at = 1; at <= 30; at += 1) {
          await page.hands.press("x");
          await Bun.sleep(at % 5 === 0 ? 320 : 60);
        }
        await page.settle();
      });
      const splitting = await timed(async () => {
        await page.press(...Array.from({ length: 7 }, () => "Enter"));
      });
      process.stdout.write(
        `${engine}, ${count} blocks: check ${shown(median(checks))}, ` +
          `key ${shown(median(typing.work))} (worst ${shown(Math.max(...typing.work))}), ` +
          `drawn ${shown(median(typing.drawn))} (worst ${shown(Math.max(...typing.drawn))}), ` +
          `Enter ${shown(median(splitting.work))}, drawn ${shown(median(splitting.drawn))}\n`
      );
      expect(typing.drawn).toHaveLength(30);
      expect(splitting.drawn).toHaveLength(7);
      expect(median(typing.work)).toBeLessThan(FELT.work);
      expect(median(typing.drawn)).toBeLessThan(FELT.drawn);
    },
    60_000
  );
});
