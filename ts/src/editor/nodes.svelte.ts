import type {
  InlineBreak,
  InlineLink,
  InlineMath,
  LinkInlinePiece,
  StyledText
} from "../generated/types";
import { isObject, ROOT_FIELD } from "./declarations";
import type { Declarations, FieldData, FieldKind, IdRule, KindOf, RootData } from "./declarations";

/** One piece of a sentence. A block in a sentence is a node. */
export type Piece = string | StyledText | InlineLink | InlineBreak | InlineMath | EditorNode;

/**
 * What a field holds in the editor. Child and part fields are arrays of nodes, a
 * variant is one node, a sentence is an array of pieces, and anything else is its
 * JSON. A field that was never written is absent.
 */
export type FieldValue = EditorNode | ReadonlyArray<Piece> | string | number | boolean | Opaque;

/** JSON another format owns. It is never read as nodes. */
export class Opaque {
  readonly json: unknown;

  constructor(json: unknown) {
    this.json = json;
  }
}

export type NodeState = {
  /** A block's full type, a variant's kind, a document's schema, or "" for a part. */
  readonly type: string;
  readonly id: string | undefined;
  readonly ids: IdRule | undefined;
  readonly fields: ReadonlyArray<FieldData>;
  readonly values: Readonly<Record<string, FieldValue>>;
  /** The JSON of a block the editor can't edit, exactly as it was opened. */
  readonly sealed?: Readonly<Record<string, unknown>>;
};

export type Place = { readonly node: EditorNode; readonly field: string };

let made = 0;

/**
 * A block, part, variant or root. The object is its identity for as long as the
 * editor lives, and `state` is replaced whole, so undo only swaps states back.
 */
export class EditorNode {
  /** For keyed lists. Never saved. */
  readonly key: string;
  readonly kind: "root" | "block" | "part" | "variant";
  state: NodeState = $state.raw({
    type: "",
    id: undefined,
    ids: undefined,
    fields: [],
    values: {}
  });
  /** Where it is, or null for the root. Stale once it is removed. */
  parent: Place | null = $state.raw(null);

  constructor(kind: EditorNode["kind"], state: NodeState) {
    made += 1;
    this.key = `n${made}`;
    this.kind = kind;
    this.state = state;
    this.adopt();
  }

  /** Tells every node it holds where it is. */
  adopt(): void {
    for (const { name } of this.state.fields) {
      for (const node of this.nodes(name)) {
        node.parent = { node: this, field: name };
      }
    }
  }

  /** The nodes one field holds, in order. */
  nodes(field: string): Array<EditorNode> {
    const value = this.state.values[field];
    if (value instanceof EditorNode) {
      return [value];
    }
    return Array.isArray(value)
      ? value.filter((item): item is EditorNode => item instanceof EditorNode)
      : [];
  }

  field(name: string): FieldData | undefined {
    return this.state.fields.find((field) => field.name === name);
  }

  text(name: string): string {
    const value = this.state.values[name];
    return typeof value === "string" ? value : "";
  }

  pieces(name: string): ReadonlyArray<Piece> {
    const value = this.state.values[name];
    return Array.isArray(value) ? (value as ReadonlyArray<Piece>) : [];
  }

  /** The JSON an opaque field holds, or undefined where it is not set. */
  opaque(name: string): unknown {
    const value = this.state.values[name];
    return value instanceof Opaque ? value.json : undefined;
  }
}

/** The state with some fields changed. `undefined` takes a field away. */
export function withValues(
  state: NodeState,
  changes: Readonly<Record<string, FieldValue | undefined>>
): NodeState {
  const values: Record<string, FieldValue> = {};
  for (const [name, value] of Object.entries({ ...state.values, ...changes })) {
    if (value !== undefined) {
      values[name] = value;
    }
  }
  return { ...state, values };
}

/** The content doesn't fit its declaration, so there is no form for it. */
class Unreadable extends Error {}

/** Builds nodes from JSON, and JSON from nodes. */
export class Loader {
  readonly declarations: Declarations;

  constructor(declarations: Declarations) {
    this.declarations = declarations;
  }

  /** Null where the root's own fields can't be edited. */
  root(data: RootData, content: unknown): EditorNode | null {
    try {
      const written = data.schema === null ? { [ROOT_FIELD]: content } : content;
      if (!isObject(written)) {
        return null;
      }
      const values = this.#values(data.fields, written, ["schema", "id"]);
      return new EditorNode("root", {
        type: data.schema ?? "",
        id: readId(written),
        ids: data.ids,
        fields: data.fields,
        values
      });
    } catch (error) {
      if (error instanceof Unreadable) {
        return null;
      }
      throw error;
    }
  }

  /** A string is a paragraph. What can't be read is kept whole. */
  block(content: string | Record<string, unknown>): EditorNode {
    if (typeof content === "string") {
      return this.block({ type: "paragraph@1", text: content });
    }
    const type = typeof content.type === "string" ? content.type : "";
    const data = this.declarations.block(type);
    if (data) {
      try {
        const values = this.#values(data.fields, content, ["type", "id"]);
        const id = readId(content);
        return new EditorNode("block", { type, id, ids: data.ids, fields: data.fields, values });
      } catch (error) {
        if (!(error instanceof Unreadable)) {
          throw error;
        }
      }
    }
    return new EditorNode("block", {
      type,
      id: undefined,
      ids: undefined,
      fields: [],
      values: {},
      sealed: content
    });
  }

  /** A string is a part in its short form. */
  part(kind: KindOf<"parts">, content: unknown): EditorNode {
    const written =
      typeof content === "string" && kind.short ? { [kind.short]: [content] } : content;
    if (!isObject(written)) {
      throw new Unreadable();
    }
    return new EditorNode("part", {
      type: "",
      id: readId(written),
      ids: kind.ids,
      fields: kind.fields,
      values: this.#values(kind.fields, written, ["id"])
    });
  }

  /** A field's JSON as the editor holds it. */
  value(kind: FieldKind, content: unknown): FieldValue {
    switch (kind.kind) {
      case "children":
        return array(content).map((item) => this.block(blockJson(item)));
      case "inline":
        return joined(
          (typeof content === "string" ? [content] : array(content)).map((piece) =>
            isObject(piece) && "type" in piece ? this.block(piece) : readPiece(piece)
          )
        );
      case "parts":
        return array(content).map((item) => this.part(kind, item));
      case "variants": {
        const chosen = isObject(content)
          ? kind.kinds.find((variant) => variant.kind === content.kind)
          : undefined;
        if (!chosen || !isObject(content)) {
          throw new Unreadable();
        }
        return new EditorNode("variant", {
          type: chosen.kind,
          id: undefined,
          ids: undefined,
          fields: chosen.fields,
          values: this.#values(chosen.fields, content, ["kind"])
        });
      }
      case "integer":
        if (typeof content !== "number") {
          throw new Unreadable();
        }
        return content;
      case "flag":
        if (typeof content !== "boolean") {
          throw new Unreadable();
        }
        return content;
      case "set":
        return array(content).map(words);
      case "opaque":
        return new Opaque(content);
      default:
        return words(content);
    }
  }

  #values(
    fields: ReadonlyArray<FieldData>,
    content: Record<string, unknown>,
    reserved: ReadonlyArray<string>
  ): Record<string, FieldValue> {
    const values: Record<string, FieldValue> = {};
    for (const [name, value] of Object.entries(content)) {
      if (reserved.includes(name)) {
        continue;
      }
      const field = fields.find((declared) => declared.name === name);
      if (!field) {
        throw new Unreadable();
      }
      values[name] = this.value(field.kind, value);
    }
    return values;
  }
}

/** The JSON of a node, not yet in canonical form. */
export function toJson(node: EditorNode): Record<string, unknown> {
  const { state } = node;
  if (state.sealed) {
    return state.sealed;
  }
  const json: Record<string, unknown> = {};
  if (node.kind === "block") {
    json.type = state.type;
  } else if (node.kind === "variant") {
    json.kind = state.type;
  } else if (node.kind === "root" && state.type !== "") {
    json.schema = state.type;
  }
  if (state.id !== undefined) {
    json.id = state.id;
  }
  for (const { name, kind } of state.fields) {
    const value = state.values[name];
    if (value !== undefined) {
      json[name] = valueJson(kind, value);
    }
  }
  return json;
}

function valueJson(kind: FieldKind, value: FieldValue): unknown {
  if (value instanceof EditorNode) {
    return toJson(value);
  }
  if (value instanceof Opaque) {
    return value.json;
  }
  if (Array.isArray(value)) {
    const items = value.map((item: unknown) => (item instanceof EditorNode ? toJson(item) : item));
    if (kind.kind === "inline" && items.every((item) => typeof item === "string")) {
      return items.join("");
    }
    return items;
  }
  return value;
}

/** Joins neighbours in the same styles and leaves out empty text, as `tidy` does. */
export function joined<Kind extends Piece>(
  pieces: ReadonlyArray<Kind>
): Array<Kind | string | StyledText> {
  const kept: Array<Kind | string | StyledText> = [];
  for (const piece of pieces) {
    const words = wordsOf(piece);
    if (words === null) {
      kept.push(piece);
      continue;
    }
    if (words === "") {
      continue;
    }
    const styles = stylesOf(piece);
    const last = kept.at(-1);
    const before = last === undefined ? null : wordsOf(last);
    if (last !== undefined && before !== null && stylesOf(last).join() === styles.join()) {
      kept[kept.length - 1] = styled(before + words, styles);
    } else {
      kept.push(styled(words, styles));
    }
  }
  return kept;
}

export const STYLES = [
  "strong",
  "emphasis",
  "strike",
  "code",
  "superscript",
  "subscript"
] as const satisfies ReadonlyArray<StyledText["styles"][number]>;

/** Text in the given styles, plain where there are none. */
export function styled(text: string, styles: StyledText["styles"]): string | StyledText {
  const ordered = STYLES.filter((style) => styles.includes(style));
  return ordered.length === 0 ? text : { text, styles: ordered };
}

/** A piece's words if it is only text, or null. */
export function wordsOf(piece: Piece): string | null {
  if (typeof piece === "string") {
    return piece;
  }
  return !(piece instanceof EditorNode) && "styles" in piece ? piece.text : null;
}

export function stylesOf(piece: Piece): StyledText["styles"] {
  return typeof piece !== "string" && !(piece instanceof EditorNode) && "styles" in piece
    ? piece.styles
    : [];
}

/** Whether a piece can be part of a link's words. */
export function isInLink(piece: Piece): piece is LinkInlinePiece {
  return typeof piece === "string" || !(piece instanceof EditorNode || "link" in piece);
}

/** Rebuilt with its keys in one order, so two equal pieces are equal as text. */
function readPiece(piece: unknown): Exclude<Piece, EditorNode> {
  if (typeof piece === "string") {
    return piece;
  }
  if (isObject(piece)) {
    const { text, styles, link, math } = piece;
    if (hasOnly(piece, ["text", "styles"]) && typeof text === "string" && Array.isArray(styles)) {
      const known = STYLES.filter((style) => styles.includes(style));
      if (known.length === styles.length) {
        return styled(text, known);
      }
    }
    if (hasOnly(piece, ["link", "text"]) && typeof link === "string") {
      if (typeof text === "string") {
        return { link, text };
      }
      const inside = array(text).map(readPiece);
      if (inside.every(isInLink)) {
        return { link, text: joined(inside) };
      }
    }
    if (hasOnly(piece, ["break"]) && piece.break === true) {
      return { break: true };
    }
    if (hasOnly(piece, ["math"]) && typeof math === "string") {
      return { math };
    }
  }
  throw new Unreadable();
}

function hasOnly(piece: Record<string, unknown>, names: ReadonlyArray<string>): boolean {
  const keys = Object.keys(piece);
  return keys.length === names.length && names.every((name) => Object.hasOwn(piece, name));
}

function readId(content: Record<string, unknown>): string | undefined {
  return content.id === undefined ? undefined : words(content.id);
}

function array(content: unknown): Array<unknown> {
  if (!Array.isArray(content)) {
    throw new Unreadable();
  }
  return content;
}

function blockJson(content: unknown): string | Record<string, unknown> {
  if (typeof content !== "string" && !isObject(content)) {
    throw new Unreadable();
  }
  return content;
}

function words(content: unknown): string {
  if (typeof content !== "string") {
    throw new Unreadable();
  }
  return content;
}
