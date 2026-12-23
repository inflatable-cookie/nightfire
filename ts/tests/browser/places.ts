import type { Body, Driver } from "./driver";

export const quote = (...body: Body) => ({ type: "quote@1", body });
export const list = (...items: Body) => ({ type: "list@1", items });
export const tip = (...body: Body) => ({ type: "demo.tip@2", tone: "note", body });
export const styled = (...text: Body) => ({ type: "paragraph@1", text });
export const rule = { type: "rule@1" };

const PLACES = [
  { place: "at the top level", depth: 1, wrap: (body: Body): Body => body },
  {
    place: "in a list in a quote in a table cell",
    depth: 4,
    wrap: (body: Body): Body => [
      { type: "table@1", rows: [{ cells: [{ body: [quote(list({ body }))] }, "Beside"] }] }
    ]
  }
] as const;

/** The same blocks at the top of a lesson, and deep inside others. */
export function places(page: Driver) {
  return PLACES.map(({ place, depth, wrap }) => ({
    place,
    depth,
    open: (...body: Body) => page.open(wrap(body)),
    holds: (...body: Body) => page.holds(wrap(body))
  }));
}
