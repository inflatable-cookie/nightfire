/** A copy with some items taken out and others put in their place. */
export function spliced<T>(
  items: ReadonlyArray<T>,
  at: number,
  remove: number,
  ...add: ReadonlyArray<T>
): Array<T> {
  return [...items.slice(0, at), ...add, ...items.slice(at + remove)];
}
