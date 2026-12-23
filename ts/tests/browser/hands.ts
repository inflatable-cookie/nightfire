import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, firefox, webkit } from "playwright-core";
import type { CDPSession, Page } from "playwright-core";
import { named } from "./accessibility";
import type { Named } from "./accessibility";

export type Point = { x: number; y: number };

/** One browser engine, and the real input it takes. */
export type Hands = {
  run<Result, Given>(script: (given: Given) => Result, given: Given): Promise<Awaited<Result>>;
  /** `Mod+Shift+z`. `Mod` is Command on a Mac. */
  press(key: string): Promise<void>;
  type(words: string): Promise<void>;
  drag(from: Point, to: Point): Promise<void>;
  /** Shows each state of the marked text, then puts in what was chosen. */
  compose(states: ReadonlyArray<string>, chosen: string): Promise<void>;
  /** A key of an on-screen keyboard, which has code 229 whatever it does. */
  tap(key: string): Promise<void>;
  /**
   * The role and name the engine's own accessibility tree gives each visible element
   * that matches. Missing where the engine won't say: Playwright can't ask Firefox, or
   * `webview.swift` its page.
   */
  named?(selector: string): Promise<Array<Named>>;
  close(): Promise<void>;
};

const PLAYWRIGHT = { webkit, firefox, chromium } as const;

/** What the phone's own build of each engine calls itself. WebKit has none on Android. */
const ANDROID: Readonly<Partial<Record<keyof typeof PLAYWRIGHT, string>>> = {
  chromium:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Mobile Safari/537.36",
  firefox: "Mozilla/5.0 (Android 15; Mobile; rv:150.0) Gecko/150.0 Firefox/150.0"
};

export async function playwright(
  name: keyof typeof PLAYWRIGHT,
  url: string,
  phone = false
): Promise<Hands> {
  const browser = await PLAYWRIGHT[name].launch();
  const agent = phone ? ANDROID[name] : undefined;
  const page = await browser.newPage({
    viewport: { width: 1000, height: 900 },
    ...(agent ? { userAgent: agent } : {})
  });
  const cdp = name === "chromium" ? await page.context().newCDPSession(page) : null;
  page.setDefaultTimeout(5000);
  await page.goto(url);
  return {
    run: (script, given) => page.evaluate(script as never, given) as never,
    press: (key) => page.keyboard.press(key.replace("Mod", "ControlOrMeta")),
    type: (words) => page.keyboard.type(words),
    drag: (from, to) => dragMouse(page, from, to),
    compose: (states, chosen) => compose(page, cdp, states, chosen),
    tap: (key) => (cdp ? tap(cdp, key) : page.evaluate(tapInPage, key)),
    ...(name === "firefox" ? {} : { named: (selector) => named(page, cdp, selector) }),
    close: () => browser.close()
  };
}

async function dragMouse(page: Page, from: Point, to: Point): Promise<void> {
  const { mouse } = page;
  await mouse.move(from.x, from.y);
  await mouse.down();
  if (to.x !== from.x || to.y !== from.y) {
    await mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2);
    await mouse.move(to.x, to.y);
  }
  await mouse.up();
}

async function compose(
  page: Page,
  cdp: CDPSession | null,
  states: ReadonlyArray<string>,
  chosen: string
): Promise<void> {
  for (const text of cdp ? states : []) {
    const end = text.length;
    await cdp?.send("Input.imeSetComposition", { text, selectionStart: end, selectionEnd: end });
  }
  // Firefox runs a whole composition for this, Chromium ends the open one, and
  // Playwright's WebKit has no input method, so there it is only an insertion.
  await page.keyboard.insertText(chosen);
}

const NAMELESS = { windowsVirtualKeyCode: 229, key: "Unidentified" };
const COMMANDS: Readonly<Record<string, string>> = {
  Enter: "insertNewline",
  Backspace: "deleteBackward"
};

async function tap(cdp: CDPSession, key: string): Promise<void> {
  const command = COMMANDS[key];
  await cdp.send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    ...NAMELESS,
    ...(command ? { commands: [command] } : {})
  });
  if (!command) {
    await cdp.send("Input.insertText", { text: key });
  }
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...NAMELESS });
}

/** The same events and the same edit, where Playwright has no key without a name. */
function tapInPage(key: string): void {
  const target = document.activeElement;
  const send = (event: Event): boolean => target?.dispatchEvent(event) ?? false;
  const nameless = { key: "Unidentified", keyCode: 229, bubbles: true, cancelable: true };
  send(new KeyboardEvent("keydown", nameless));
  const [inputType, command] =
    key === "Enter"
      ? ["insertParagraph", "insertParagraph"]
      : key === "Backspace"
        ? ["deleteContentBackward", "delete"]
        : ["insertText", "insertText"];
  const data = inputType === "insertText" ? key : null;
  if (send(new InputEvent("beforeinput", { inputType, data, bubbles: true, cancelable: true }))) {
    document.execCommand(command, false, key);
  }
  send(new KeyboardEvent("keyup", nameless));
}

const KEYS: Readonly<Record<string, readonly [code: number, characters: string]>> = {
  Enter: [36, "\r"],
  Tab: [48, "\t"],
  Backspace: [51, "\u007f"],
  Delete: [117, "\uf728"],
  Escape: [53, "\u001b"],
  ArrowLeft: [123, "\uf702"],
  ArrowRight: [124, "\uf703"],
  ArrowDown: [125, "\uf701"],
  ArrowUp: [126, "\uf700"],
  "/": [44, "/"],
  a: [0, "a"],
  b: [11, "b"],
  c: [8, "c"],
  d: [2, "d"],
  i: [34, "i"],
  v: [9, "v"],
  x: [7, "x"],
  z: [6, "z"]
};

/** The Mac's own WebKit, which a Tauri app runs in. See `webview.swift`. */
export async function webview(url: string): Promise<Hands> {
  const folder = await mkdtemp(join(tmpdir(), "nightfire-webview-"));
  const program = join(folder, "webview");
  const built = Bun.spawnSync(
    ["swiftc", "-O", "-o", program, join(import.meta.dir, "webview.swift")],
    { stdout: "inherit", stderr: "inherit" }
  );
  if (built.exitCode !== 0) {
    throw new Error("webview.swift did not build");
  }
  const child = Bun.spawn([program], { stdin: "pipe", stdout: "pipe", stderr: "inherit" });
  const answers = lines(child.stdout);
  const send = async (command: Record<string, unknown>): Promise<unknown> => {
    void child.stdin.write(`${JSON.stringify(command)}\n`);
    await child.stdin.flush();
    const { value, done } = await answers.next();
    if (done) {
      throw new Error("the web view ended");
    }
    const answer = JSON.parse(value) as { value?: unknown; error?: string };
    if (answer.error !== undefined) {
      throw new Error(answer.error);
    }
    return answer.value;
  };
  await send({ load: url });
  let sent = 0;
  // WebKit answers for a key before the page has it, so wait to see each one let go.
  const press = async (command: Record<string, unknown>): Promise<void> => {
    sent += 1;
    await send(command);
  };
  const caughtUp = async (): Promise<void> => {
    await send({
      run: `const end = Date.now() + 5000;
        while (window.proof.keys < ${sent}) {
          if (Date.now() > end) throw new Error("the page missed a key");
          await new Promise((next) => setTimeout(next, 1));
        }`
    });
  };
  return {
    run: async (script, given) =>
      (await send({
        run: `return await (${script.toString()})(${JSON.stringify(given) ?? "undefined"})`
      })) as never,
    press: async (key) => {
      const modifiers = key.split("+");
      const [code, characters] = KEYS[modifiers.pop() ?? ""] ?? [0, ""];
      await press({ key: code, characters, modifiers });
      await caughtUp();
    },
    type: async (words) => {
      for (const characters of words) {
        await press({ key: KEYS[characters]?.[0] ?? 0, characters });
      }
      await caughtUp();
    },
    drag: async (from, to) => {
      await send(from);
      // A hidden window can't be dragged in. Shift and a click select the same text.
      if (to.x !== from.x || to.y !== from.y) {
        await send({ ...to, modifiers: ["Shift"] });
      }
    },
    compose: async (states, chosen) => {
      for (const mark of states) {
        await press({ key: 0, characters: "a", mark });
      }
      // Enter chooses, and WebKit still tells the page about that key.
      await press({ key: 36, characters: "\r", insert: chosen });
      await caughtUp();
    },
    tap: async (key) => {
      // WebKit cannot perform insertNewline in a single-line input, so give it the
      // same nameless edit the other engines emit there.
      if (
        key === "Enter" &&
        (await send({ run: "return document.activeElement instanceof HTMLInputElement" }))
      ) {
        sent += 1;
        await send({ run: `await (${tapInPage.toString()})(${JSON.stringify(key)})` });
        await caughtUp();
        return;
      }
      const command = { Enter: "insertNewline:", Backspace: "deleteBackward:" }[key];
      await press({ key: 0, characters: "a", ...(command ? { command } : { insert: key }) });
      await caughtUp();
    },
    close: async () => {
      child.kill();
      await child.exited;
      await rm(folder, { recursive: true });
    }
  };
}

async function* lines(stream: ReadableStream<Uint8Array>): AsyncGenerator<string, void> {
  const decoder = new TextDecoder();
  let held = "";
  for await (const chunk of stream) {
    const parts = (held + decoder.decode(chunk, { stream: true })).split("\n");
    held = parts.pop() ?? "";
    yield* parts;
  }
}
