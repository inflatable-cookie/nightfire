// The 0.x editor vocabulary and its registered capabilities.

export interface CoreBlockCapabilities {
  /** An editor is registered for this type. */
  editor: boolean;
  /** An empty-content checker is registered for this type. */
  emptyChecker: boolean;
}

// `satisfies` keeps the literal keys: `CoreBlockType` is the exact union of the
// declared names, not `string`. A widening annotation would erase that.
export const CORE_BLOCK_TYPES = {
  markdown: { editor: true, emptyChecker: true },
  rich_text: { editor: true, emptyChecker: true },
  // The download card's reference field is `media_id`; an image block should
  // follow that precedent rather than inventing a second reference spelling.
  download_card: { editor: true, emptyChecker: true },
  table: { editor: true, emptyChecker: true },
  item_list: { editor: true, emptyChecker: true },
  image: { editor: true, emptyChecker: true },
  video: { editor: true, emptyChecker: true }
} as const satisfies Readonly<Record<string, CoreBlockCapabilities>>;

export type CoreBlockType = keyof typeof CORE_BLOCK_TYPES;

function isCoreBlockType(key: string): key is CoreBlockType {
  return Object.hasOwn(CORE_BLOCK_TYPES, key);
}

export const CORE_BLOCK_TYPE_NAMES: Array<CoreBlockType> =
  Object.keys(CORE_BLOCK_TYPES).filter(isCoreBlockType);
