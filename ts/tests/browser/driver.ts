import { afterAll, afterEach, beforeAll, expect } from "bun:test";
import { playwright, webview } from "./hands";
import type { Hands, Point } from "./hands";
import type {} from "./page";
import { servePage } from "./serve";

const ENGINES = ["webview", "webkit", "firefox", "chromium"] as const;
type Engine = (typeof ENGINES)[number];

const chosen = ENGINES.find((name) => name === process.env.NIGHTFIRE_ENGINE);
if (!chosen) {
  throw new Error(
    `run this through \`effigy test:browser\`, which names one of ${ENGINES.join(", ")}`
  );
}
export const engine: Engine = chosen;

export type Body = ReadonlyArray<unknown>;
const lesson = (body: Body) => ({ schema: "demo.lesson@1", body });

/** The editor in a real page, driven by real keys and clicks. */
export class Driver {
  #hands: Hands | null = null;
  #clicks: Array<Point & { at: number }> = [];
  #stop: (() => Promise<void>) | null = null;

  /** Starts the engine for a test file, and fails any test in which the page threw. */
  constructor({ phone = false } = {}) {
    beforeAll(async () => {
      const served = await servePage();
      this.#stop = served.stop;
      this.#hands =
        engine === "webview"
          ? await webview(served.url)
          : await playwright(engine, served.url, phone);
      await this.run(async () => {
        while (!document.body.dataset.ready) {
          await new Promise((next) => {
            setTimeout(next, 20);
          });
        }
      });
    }, 60_000);
    afterEach(async () => {
      expect(await this.run(() => window.proof.errors.splice(0))).toEqual([]);
    });
    afterAll(async () => {
      await this.#hands?.close();
      await this.#stop?.();
    });
  }

  get hands(): Hands {
    if (!this.#hands) {
      throw new Error("the engine has not started");
    }
    return this.#hands;
  }

  run<Result>(script: () => Result): Promise<Awaited<Result>>;
  run<Result, Given>(script: (given: Given) => Result, given: Given): Promise<Awaited<Result>>;
  run(script: (given: unknown) => unknown, given?: unknown): Promise<unknown> {
    return this.hands.run(script, given);
  }

  async open(body: Body): Promise<void> {
    await this.run(async (value) => {
      await window.proof.open(value);
    }, lesson(body));
    await this.settle();
  }

  /** Lets the page draw, twice: the editor moves the focus once the first is done. */
  async settle(): Promise<void> {
    await this.run(async () => {
      for (let turn = 0; turn < 2; turn += 1) {
        await new Promise((next) => {
          requestAnimationFrame(next);
        });
      }
      await new Promise((next) => {
        setTimeout(next);
      });
    });
  }

  async press(...keys: ReadonlyArray<string>): Promise<void> {
    for (const key of keys) {
      await this.hands.press(key);
      await this.settle();
    }
  }

  async type(words: string): Promise<void> {
    await this.hands.type(words);
    await this.settle();
  }

  /** Taps the keys of an on-screen keyboard. */
  async tap(...keys: ReadonlyArray<string>): Promise<void> {
    for (const key of keys) {
      await this.hands.tap(key);
      await this.settle();
    }
  }

  /** Notes the code of each key that gets as far as the focused text. */
  async listen(): Promise<void> {
    await this.run(() => {
      window.proof.heard = [];
      document.activeElement?.addEventListener("keydown", (event) => {
        window.proof.heard.push((event as KeyboardEvent).keyCode);
      });
    });
  }

  heard(): Promise<Array<number>> {
    return this.run(() => window.proof.heard);
  }

  async compose(states: ReadonlyArray<string>, text: string): Promise<void> {
    await this.hands.compose(states, text);
    await this.settle();
  }

  /** The saved body is this, once both are in canonical form. */
  async holds(body: Body): Promise<void> {
    const [saved, expected] = await this.run(
      (value) => [window.proof.editor?.content(), window.proof.catalogue.tidyDocument(value)],
      lesson(body)
    );
    expect(saved).toEqual(expected);
  }

  /** The saved document. */
  async shape(): Promise<{ body: Body }> {
    return (await this.run(() => window.proof.editor?.content())) as { body: Body };
  }

  /** What a screen reader calls the focused element. */
  focused(): Promise<string | null> {
    return this.run(() => document.activeElement?.getAttribute("aria-label") ?? null);
  }

  said(): Promise<string> {
    return this.run(
      () => document.querySelector("[data-nightfire-message]")?.textContent?.trim() ?? ""
    );
  }

  /** What the insert menu offers, or null while it is shut. */
  menu(): Promise<Array<string> | null> {
    return this.run(() => {
      const menu = document.querySelector("[role=listbox]");
      const options = [...(menu?.querySelectorAll("[role=option]") ?? [])];
      return menu && options.map((each) => each.textContent.trim());
    });
  }

  /** Focuses a block's frame by the start of its label. */
  async frame(label: string): Promise<void> {
    await this.run((start) => {
      const frames = [...document.querySelectorAll<HTMLElement>("[data-nightfire-frame]")];
      const found = frames.find((frame) => frame.ariaLabel?.startsWith(start));
      if (!found) {
        const labels = frames.map((each) => each.ariaLabel).join("; ");
        throw new Error(`no block called ${start} in ${labels}`);
      }
      getSelection()?.removeAllRanges();
      found.focus();
    }, label);
    await this.settle();
  }

  /** Clicks in the text at a place given as `On|e`, or drags over one given as `O[n]e`. */
  async at(spot: string): Promise<void> {
    const words = spot.replaceAll(/[|[\]]/g, "");
    const from = await this.#point(words, spot.search(/[|[]/));
    const to = spot.includes("]") ? await this.#point(words, spot.indexOf("]") - 1) : from;
    await this.#click(from, to);
  }

  /** Drags from one place to another. */
  async drag(from: string, to: string): Promise<void> {
    await this.#click(
      await this.#point(from.replace("|", ""), from.indexOf("|")),
      await this.#point(to.replace("|", ""), to.indexOf("|"))
    );
  }

  /** Clicks a control by its name. */
  async click(name: string): Promise<void> {
    await this.#clickOn(name, "button, input, textarea, label, [contenteditable='true']");
  }

  /** Clicks a control inside a named container by its name. */
  async clickIn(container: string, name: string): Promise<void> {
    await this.#clickOn(
      name,
      "button, input, textarea, label, [contenteditable='true']",
      container
    );
  }

  /** Picks an option from a `<select>` by its label and the option's label or value. */
  async select(label: string, option: string): Promise<void> {
    await this.run(
      ([wantedLabel, wantedOption]) => {
        const selects = [...document.querySelectorAll<HTMLSelectElement>("select")];
        const found = selects.find(
          (each) =>
            each.ariaLabel === wantedLabel && each.checkVisibility({ visibilityProperty: true })
        );
        if (!found) {
          throw new Error(`no select called ${wantedLabel}`);
        }
        const match = [...found.options].find(
          (opt) => opt.value === wantedOption || opt.textContent.trim() === wantedOption
        );
        if (!match) {
          const names = [...found.options].map((opt) => `${opt.value}:${opt.textContent.trim()}`);
          throw new Error(`no option ${wantedOption} in ${wantedLabel} (${names.join(", ")})`);
        }
        found.focus();
        found.value = match.value;
        found.dispatchEvent(new Event("input", { bubbles: true }));
        found.dispatchEvent(new Event("change", { bubbles: true }));
      },
      [label, option] as const
    );
    await this.settle();
  }

  /** Clicks a block in the insert menu. */
  async pick(name: string): Promise<void> {
    await this.#clickOn(name, "[role=option]");
  }

  async #clickOn(name: string, kind: string, container?: string): Promise<void> {
    const point = await this.run(
      ([wanted, selector, scope]): Point => {
        const root = scope
          ? [...document.querySelectorAll<HTMLElement>("[aria-label]")].find(
              (each) =>
                each.ariaLabel === scope && each.checkVisibility({ visibilityProperty: true })
            )
          : document;
        if (!root) {
          throw new Error(`no container called ${scope}`);
        }
        const all = [...root.querySelectorAll<HTMLElement>(selector)];
        const found = all.find(
          (each) =>
            (each.ariaLabel ?? each.textContent.trim()) === wanted &&
            each.checkVisibility({ visibilityProperty: true })
        );
        if (!found) {
          throw new Error(
            scope
              ? `nothing to click called ${wanted} in ${scope}`
              : `nothing to click called ${wanted}`
          );
        }
        found.scrollIntoView({ block: "nearest" });
        const box = found.getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      },
      [name, kind, container ?? null] as const
    );
    await this.#click(point);
  }

  /** Copies this from a page that isn't the editor, as another app would. */
  async hold(html: string, words: string): Promise<void> {
    await this.run(
      ([rich, plain]) => {
        document.addEventListener(
          "copy",
          (event) => {
            event.preventDefault();
            event.stopImmediatePropagation();
            event.clipboardData?.setData("text/html", rich);
            event.clipboardData?.setData("text/plain", plain);
          },
          { capture: true, once: true }
        );
      },
      [html, words] as const
    );
    await this.press("Mod+c");
  }

  async #click(from: Point, to = from): Promise<void> {
    // Two clicks in one place soon after each other would select a word.
    const near = this.#clicks.filter(({ x, y }) => Math.hypot(x - from.x, y - from.y) < 20);
    await Bun.sleep(Math.max(0, ...near.map(({ at }) => at + 550 - Date.now())));
    await this.hands.drag(from, to);
    this.#clicks = [...this.#clicks.slice(-9), { ...to, at: Date.now() }];
    await this.settle();
  }

  #point(words: string, at: number): Promise<Point> {
    return this.run(
      ([text, place]): Point => {
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let node = walk.nextNode(); node; node = walk.nextNode()) {
          const line = node.parentElement?.closest(".ProseMirror");
          if (!(node instanceof Text) || node.data !== text || !line) {
            continue;
          }
          node.parentElement?.scrollIntoView({ block: "nearest" });
          const range = document.createRange();
          range.setStart(node, Math.max(0, place - 1));
          range.setEnd(node, Math.max(1, place));
          const box = range.getBoundingClientRect();
          return { x: place === 0 ? box.left + 0.5 : box.right - 0.5, y: box.top + box.height / 2 };
        }
        throw new Error(`no text reads ${text}`);
      },
      [words, at] as const
    );
  }
}
