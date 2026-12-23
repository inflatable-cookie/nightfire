import type { NightfireCatalogue } from "../wasm";

/** What a field holds, as `catalogue.json` says it. */
export type FieldKind =
  | { kind: "plain" | "code" | "tex" | "markdown"; min: number; max: number }
  | ({ kind: "inline" } & Accepting)
  | ({ kind: "children" } & Accepting)
  | { kind: "integer"; min: number; max: number; default?: number }
  | { kind: "flag" | "link" | "opaque" }
  | { kind: "choice"; words: ReadonlyArray<string>; default?: string }
  | { kind: "set"; words: ReadonlyArray<string>; min: number }
  | { kind: "media"; role: string }
  | { kind: "reference"; target: ReferenceTarget }
  | {
      kind: "parts";
      fields: ReadonlyArray<FieldData>;
      ids?: IdRule;
      min: number;
      max: number;
      short?: string;
    }
  | { kind: "variants"; kinds: ReadonlyArray<{ kind: string; fields: ReadonlyArray<FieldData> }> };

type Accepting = { accepts: ReadonlyArray<string>; min: number; max: number };

export type KindOf<Name extends FieldKind["kind"]> = Extract<FieldKind, { kind: Name }>;

type ReferenceTarget = { block: string } | { part: { owner: string; path: string } };

export type IdRule = { required?: boolean; format?: string };

export type FieldData = { name: string; required?: boolean; kind: FieldKind };

export type BlockData = {
  version: number;
  groups?: ReadonlyArray<string>;
  ids?: IdRule;
  fields: ReadonlyArray<FieldData>;
};

type Narrowing = { allow?: ReadonlyArray<string>; max_depth?: number };

type DocumentData = Narrowing & {
  version: number;
  ids?: IdRule;
  fields: ReadonlyArray<FieldData>;
};

type HostFieldData = Narrowing & { kind: FieldKind };

type CatalogueFile = {
  blocks: Record<string, BlockData>;
  documents?: Record<string, DocumentData>;
  fields?: Record<string, HostFieldData>;
};

/** What an editor's root is: a whole document, or one field a host stores. */
export type RootData = {
  /** The document's schema, or null for a field. */
  schema: string | null;
  fields: ReadonlyArray<FieldData>;
  ids: IdRule | undefined;
  allow: ReadonlyArray<string> | undefined;
  maxDepth: number;
};

/** The one field of a root that is a field itself. */
export const ROOT_FIELD = "root";

const MAX_DEPTH = 32;

const files = new WeakMap<NightfireCatalogue, Declarations>();

/** A catalogue's declarations, as editors ask about them. */
export class Declarations {
  readonly #file: CatalogueFile;

  private constructor(file: CatalogueFile) {
    this.#file = file;
  }

  static of(catalogue: NightfireCatalogue): Declarations {
    let found = files.get(catalogue);
    if (!found) {
      const file: unknown = JSON.parse(catalogue.generate().catalogueJson);
      if (!isCatalogueFile(file)) {
        throw new Error("the catalogue has no blocks");
      }
      found = new Declarations(file);
      files.set(catalogue, found);
    }
    return found;
  }

  /** The declaration behind a full type, if the editor can read that version. */
  block(type: string): BlockData | undefined {
    const [name = "", version] = type.split("@");
    const data = Object.hasOwn(this.#file.blocks, name) ? this.#file.blocks[name] : undefined;
    return data && String(data.version) === version ? data : undefined;
  }

  /** Whether the catalogue has a block of this name, at any version. */
  knows(name: string): boolean {
    return Object.hasOwn(this.#file.blocks, name);
  }

  /** The full type of a block's current version. */
  current(name: string): string {
    return `${name}@${this.#file.blocks[name]?.version ?? 1}`;
  }

  /** The root's declaration, or null where the catalogue has none. */
  root(content: unknown, field?: string | Record<string, unknown>): RootData | null {
    if (field === undefined) {
      const schema = isObject(content) ? content.schema : undefined;
      if (typeof schema !== "string") {
        return null;
      }
      const [name = "", version] = schema.split("@");
      const documents = this.#file.documents ?? {};
      const data = Object.hasOwn(documents, name) ? documents[name] : undefined;
      return data && String(data.version) === version
        ? {
            schema,
            fields: data.fields,
            ids: data.ids,
            allow: data.allow,
            maxDepth: Math.min(MAX_DEPTH, data.max_depth ?? MAX_DEPTH)
          }
        : null;
    }
    const data = typeof field === "string" ? this.#file.fields?.[field] : field;
    return data && isHostField(data)
      ? {
          schema: null,
          fields: [{ name: ROOT_FIELD, required: true, kind: data.kind }],
          ids: undefined,
          allow: data.allow,
          maxDepth: Math.min(MAX_DEPTH, data.max_depth ?? MAX_DEPTH)
        }
      : null;
  }

  /** Whether a list of names and groups takes a block. */
  takes(accepts: ReadonlyArray<string>, type: string): boolean {
    const [name = ""] = type.split("@");
    const groups = this.#file.blocks[name]?.groups ?? [];
    return accepts.some((word) => word === name || groups.includes(word));
  }

  /** Every block a field takes, Nightfire's own first. */
  choices(accepts: ReadonlyArray<string>, root: RootData): Array<string> {
    return Object.keys(this.#file.blocks)
      .filter((name) => this.takes(accepts, name) && this.allowed(root, name))
      .sort((a, b) => order(a) - order(b) || a.localeCompare(b))
      .map((name) => this.current(name));
  }

  /** Whether the whole document has room for this type. */
  allowed(root: RootData, type: string): boolean {
    return root.allow === undefined || this.takes(root.allow, type);
  }
}

const STARTERS = [
  "paragraph",
  "heading",
  "list",
  "table",
  "quote",
  "image",
  "video",
  "download",
  "code",
  "math",
  "markdown",
  "rule"
];

/** A product's blocks come after Nightfire's. */
function order(name: string): number {
  const index = STARTERS.indexOf(name);
  return index === -1 ? STARTERS.length : index;
}

// Rust wrote or read both of these, so the shape is only named here.
function isCatalogueFile(file: unknown): file is CatalogueFile {
  return isObject(file) && isObject(file.blocks);
}

function isHostField(field: HostFieldData | Record<string, unknown>): field is HostFieldData {
  return isObject(field.kind);
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** A block's name without its version. */
export function nameOf(type: string): string {
  return type.split("@")[0] ?? type;
}

/** Words for a name nobody has labelled: `acme.two_columns` is "Two columns". */
export function humanise(name: string): string {
  const words = (name.split(".").at(-1) ?? name).replaceAll(/[_-]+/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
