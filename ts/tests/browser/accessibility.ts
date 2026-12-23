import type { CDPSession, Page } from "playwright-core";

export type Named = { role: string; name: string; html: string };

const MARK = "data-proof-at";

/** Asks the engine, not the page, what assistive technology is told. */
export async function named(
  page: Page,
  cdp: CDPSession | null,
  selector: string
): Promise<Array<Named>> {
  const found = await page.evaluate(
    ([wanted, mark]) =>
      [...document.querySelectorAll(wanted)]
        .filter((each) => each.checkVisibility({ visibilityProperty: true }))
        .map((each, at) => {
          const html = each.outerHTML.slice(0, 120);
          each.setAttribute(mark, String(at));
          return html;
        }),
    [selector, MARK] as const
  );
  const ask = cdp ? chromium(cdp) : webkit(page);
  const answers: Array<Named> = [];
  for (const [at, html] of found.entries()) {
    answers.push({ ...(await ask(`document.querySelector('[${MARK}="${at}"]')`)), html });
  }
  await page.evaluate((mark) => {
    for (const each of document.querySelectorAll(`[${mark}]`)) {
      each.removeAttribute(mark);
    }
  }, MARK);
  return answers;
}

type Ask = (expression: string) => Promise<{ role: string; name: string }>;

function chromium(cdp: CDPSession): Ask {
  return async (expression) => {
    const { result } = await cdp.send("Runtime.evaluate", { expression });
    const { nodes } = await cdp.send("Accessibility.getPartialAXTree", {
      objectId: result.objectId ?? "",
      fetchRelatives: false
    });
    const [node] = nodes;
    return node && !node.ignored
      ? { role: String(node.role?.value), name: String(node.name?.value ?? "") }
      : { role: "ignored", name: "" };
  };
}

type WebKitSession = { send(method: string, given: unknown): Promise<Record<string, unknown>> };
type WebKitPage = {
  delegate: { _session: WebKitSession };
  mainFrame(): {
    mainContext(): Promise<{
      evaluateHandle(expression: string): Promise<{ _objectId: string }>;
    }>;
  };
};

/** Playwright has no public way to ask WebKit, so this reaches the session it holds. */
function webkit(page: Page): Ask {
  const { _connection } = page as unknown as { _connection: { toImpl(of: Page): WebKitPage } };
  const inside = _connection.toImpl(page);
  const session = inside.delegate._session;
  const ready = session.send("DOM.getDocument", {});
  return async (expression) => {
    await ready;
    const context = await inside.mainFrame().mainContext();
    const { _objectId: objectId } = await context.evaluateHandle(expression);
    const { nodeId } = await session.send("DOM.requestNode", { objectId });
    const { properties } = (await session.send("DOM.getAccessibilityPropertiesForNode", {
      nodeId
    })) as { properties: { ignored?: boolean; label?: string; role?: string } };
    return properties.ignored
      ? { role: "ignored", name: "" }
      : { role: properties.role ?? "", name: properties.label ?? "" };
  };
}
