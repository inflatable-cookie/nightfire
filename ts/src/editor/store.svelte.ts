import { tick } from "svelte";
import type { Cause, NightfireCatalogue } from "../wasm";
import type { Caret } from "./caret";
import { Declarations, humanise, nameOf, ROOT_FIELD } from "./declarations";
import type { FieldData, KindOf, RootData } from "./declarations";
import { blankBlock, blankPart, newId, singular } from "./blank";
import { blocksFrom, clipOf, renameIds } from "./clipboard";
import type { Clip } from "./clipboard";
import { pasteBeside } from "./paste";
import type { ExternalClip } from "./paste";
import { joined, Loader, Opaque, toJson, withValues } from "./nodes.svelte";
import type { EditorNode, FieldValue, NodeState, Piece, Place } from "./nodes.svelte";
import { Places } from "./places";
import {
  blockOf,
  blocksIn,
  countOf,
  depthOf,
  everyBlock,
  heightOf,
  idsIn,
  isUnder,
  listOf,
  listsIn,
  nodeAt,
  parentBlock
} from "./tree";
import type { List } from "./tree";

/** Where to put the focus once a change is on the page. */
export type FocusTarget =
  /** The whole block. */
  | { node: EditorNode; at: "block" }
  /** Its first field, or its last at the very end. */
  | { node: EditorNode; at: "start" | "end" }
  /** A blank writing surface immediately after a pasted block. */
  | { node: EditorNode; at: "after" }
  /** A place in a paragraph's text, in characters. */
  | { node: EditorNode; at: number; field?: string };

export type Problem = { cause: Cause; warning: boolean };

type Patch = { node: EditorNode; before: NodeState; after: NodeState };

type Step = {
  patches: ReadonlyArray<Patch>;
  before: FocusTarget | null;
  after: FocusTarget | null;
  /** Typing in one field is one step while this matches and the time is short. */
  merge: string | null;
  at: number;
};

export type StoreOptions = {
  catalogue: NightfireCatalogue;
  field?: string | Record<string, unknown> | undefined;
  labels?: Readonly<Record<string, string>> | undefined;
  onChange?: (() => void) | undefined;
};

type SetOptions = { merge?: boolean; focus?: FocusTarget };

const MERGE_MS = 1000;
const HISTORY = 500;
/** How long to wait after a change before checking. */
const CHECK_MS = 250;
/** A check of a long document waits this many times as long as the last one took. */
const CHECK_PAUSE = 8;

/**
 * The document being edited, its one undo history, and which block has the focus.
 * Every change is a list of nodes with the state before and after.
 */
export class EditorStore {
  readonly catalogue: NightfireCatalogue;
  readonly declarations: Declarations;
  readonly loader: Loader;
  readonly #options: StoreOptions;
  root: EditorNode | null = $state.raw(null);
  rootData: RootData | null = $state.raw(null);
  /** The one block in the tab order. */
  current: EditorNode | null = $state.raw(null);
  /** A paragraph being edited in text boxes. It stays there until the focus leaves. */
  apart: EditorNode | null = $state.raw(null);
  /** What a screen reader is told, and what the editor shows for a refusal. */
  message = $state.raw("");
  afterPaste: EditorNode | null = $state.raw(null);
  /** The last blocks copied here, for the Paste button. */
  clip: Clip | null = $state.raw(null);
  causes: ReadonlyArray<Cause> = $state.raw([]);
  warnings: ReadonlyArray<Cause> = $state.raw([]);
  /** Counts changes, so an editor can tell its own from anyone else's. */
  version = $state.raw(0);
  #undo: Array<Step> = $state.raw([]);
  #redo: Array<Step> = $state.raw([]);
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** How long the last check took, in milliseconds. */
  #cost = 0;
  /** Where each block is on the page. */
  readonly places = new Places();
  /** The editor on the page. */
  element: HTMLElement | null = null;
  /** The selection in the current writing surface. */
  caret: Caret | null = null;
  /** What is wrong with each block, and what the check only advises. */
  readonly problems: ReadonlyMap<EditorNode, ReadonlyArray<Problem>> = $derived.by(() => {
    const found = new Map<EditorNode, Array<Problem>>();
    for (const [causes, warning] of [
      [this.causes, false],
      [this.warnings, true]
    ] as const) {
      for (const cause of causes) {
        const at = this.at(cause.pointer);
        const node = (at && blockOf(at)) ?? at;
        if (node) {
          found.set(node, [...(found.get(node) ?? []), { cause, warning }]);
        }
      }
    }
    return found;
  });

  constructor(options: StoreOptions) {
    this.#options = options;
    this.catalogue = options.catalogue;
    this.declarations = Declarations.of(options.catalogue);
    this.loader = new Loader(this.declarations);
  }

  /** Replaces everything, and forgets the history. */
  open(content: unknown): void {
    const { field } = this.#options;
    const opened =
      field === undefined
        ? this.catalogue.openDocument(content)
        : this.catalogue.openField(field, content);
    this.#undo = [];
    this.#redo = [];
    this.current = null;
    this.afterPaste = null;
    if (!opened.ok) {
      this.root = null;
      this.causes = opened.refusal.causes;
      this.warnings = [];
      return;
    }
    this.rootData = this.declarations.root(opened.current, field);
    this.root = this.rootData && this.loader.root(this.rootData, opened.current);
    this.causes = opened.causes;
    this.warnings = opened.warnings;
    this.current = this.root && (blocksIn(this.root)[0] ?? null);
    this.version += 1;
  }

  /** The content in its one canonical form, whatever is still wrong with it. */
  content(): unknown {
    const { root } = this;
    if (!root) {
      return undefined;
    }
    const { field } = this.#options;
    return field === undefined
      ? this.catalogue.tidyDocument(toJson(root))
      : this.catalogue.tidyField(field, toJson(root).root);
  }

  /** Checks now, and shows what is wrong beside each block. */
  check(): boolean {
    clearTimeout(this.#timer);
    const started = performance.now();
    const content = this.content();
    if (content === undefined) {
      return false;
    }
    const { field } = this.#options;
    const opened =
      field === undefined
        ? this.catalogue.openDocument(content)
        : this.catalogue.openField(field, content);
    // Every block looks at these, so leave them alone while they say the same.
    this.causes = kept(this.causes, opened.ok ? opened.causes : opened.refusal.causes);
    this.warnings = kept(this.warnings, opened.ok ? opened.warnings : []);
    this.#cost = performance.now() - started;
    return this.causes.length === 0;
  }

  /** Shows what the server refused. Its pointers are into the content it was sent. */
  show(causes: ReadonlyArray<Cause>): void {
    clearTimeout(this.#timer);
    this.causes = causes;
  }

  /** Says something, again if it was the last thing said. */
  say(message: string): void {
    this.message = this.message === message ? `${message}\u00a0` : message;
  }

  close(): void {
    clearTimeout(this.#timer);
  }

  // ---- Changes and undo ----

  get canUndo(): boolean {
    return this.#undo.length > 0;
  }

  get canRedo(): boolean {
    return this.#redo.length > 0;
  }

  /**
   * Makes one undoable change. `next` gives the new state of each changed node;
   * `merge` names a field whose edits run together while someone types.
   */
  change(
    next: ReadonlyMap<EditorNode, NodeState>,
    options: {
      focus?: FocusTarget | null;
      from?: FocusTarget | null;
      merge?: string;
      /** The change came from the field with the focus, which shows it already. */
      typed?: boolean;
    } = {}
  ): void {
    const patches = [...next].map(([node, after]) => ({ node, before: node.state, after }));
    if (patches.length === 0) {
      return;
    }
    const { merge = null } = options;
    const now = Date.now();
    const last = this.#undo.at(-1);
    const from =
      options.from ?? (this.current ? ({ node: this.current, at: "block" } as const) : null);
    const step: Step = { patches, before: from, after: options.focus ?? from, merge, at: now };
    const joins =
      merge !== null &&
      last?.merge === merge &&
      now - last.at < MERGE_MS &&
      this.#redo.length === 0;
    if (joins && last) {
      const merged = [
        ...last.patches.map((patch) => ({ ...patch, after: next.get(patch.node) ?? patch.after })),
        ...patches.filter(({ node }) => !last.patches.some((patch) => patch.node === node))
      ];
      this.#undo = [...this.#undo.slice(0, -1), { ...step, patches: merged, before: last.before }];
    } else {
      this.#undo = [...this.#undo, step].slice(-HISTORY);
    }
    this.#redo = [];
    const typed = options.typed ?? merge !== null;
    const back = typed ? null : this.#leave();
    this.#apply(patches, "after");
    if (options.focus) {
      this.focus(options.focus);
    } else {
      back?.();
    }
  }

  /** Says where the last change left the caret, where the page has moved it already. */
  settle(target: FocusTarget | null): void {
    const last = this.#undo.at(-1);
    if (target && last) {
      this.#undo = [...this.#undo.slice(0, -1), { ...last, after: target }];
      this.select(blockOf(target.node));
    }
  }

  undo(): boolean {
    const step = this.#undo.at(-1);
    if (!step) {
      return false;
    }
    this.#undo = this.#undo.slice(0, -1);
    this.#redo = [...this.#redo, step];
    this.#replay(step, "before");
    return true;
  }

  redo(): boolean {
    const step = this.#redo.at(-1);
    if (!step) {
      return false;
    }
    this.#redo = this.#redo.slice(0, -1);
    this.#undo = [...this.#undo, { ...step, merge: null }];
    this.#replay(step, "after");
    return true;
  }

  /**
   * Takes the focus out before blocks move. A browser fires blur in the middle of
   * moving the element that has it, when nothing may change yet.
   */
  #leave(): () => void {
    const active = typeof document === "undefined" ? null : document.activeElement;
    if (!(active instanceof HTMLElement) || !this.element?.contains(active)) {
      return () => undefined;
    }
    active.blur();
    return () => {
      void tick().then(() => {
        if (active.isConnected) {
          active.focus();
        } else if (this.current) {
          this.#focusNow({ node: this.current, at: "block" });
        }
      });
    };
  }

  /** Edits a paragraph in text boxes, which can hold what the writing surface can't. */
  standAlone(node: EditorNode): void {
    const at = this.caret?.to ?? "end";
    this.#leave();
    this.current = node;
    this.apart = node;
    this.focus({ node, at });
  }

  #replay(step: Step, side: "before" | "after"): void {
    this.#leave();
    this.#apply(step.patches, side);
    const target = step[side];
    const first = step.patches[0]?.node;
    this.say(side === "before" ? "Undone" : "Redone");
    if (target && this.isHere(target.node)) {
      this.focus(target);
    } else {
      const block = (first && this.isHere(first) ? blockOf(first) : null) ?? this.first();
      const [list] = this.root ? listsIn(this.root) : [];
      if (block) {
        this.focusBlock(block);
      } else if (list) {
        this.enterEmpty(list);
      }
    }
  }

  #apply(patches: ReadonlyArray<Patch>, side: "before" | "after"): void {
    for (const patch of patches) {
      patch.node.state = patch[side];
    }
    // Adopt last, so a node that moved ends up with the parent that holds it.
    for (const patch of patches) {
      patch.node.adopt();
    }
    if (this.afterPaste && !this.isHere(this.afterPaste)) {
      this.afterPaste = null;
    }
    this.version += 1;
    if (!this.current || !this.isHere(this.current)) {
      this.current = this.first();
    }
    clearTimeout(this.#timer);
    // At the block limit a check takes longer than a letter, so it waits for a real pause.
    this.#timer = setTimeout(
      () => {
        this.check();
      },
      Math.max(CHECK_MS, this.#cost * CHECK_PAUSE)
    );
    this.#options.onChange?.();
  }

  /** Sets one field, as part of the typing in it. */
  set(
    node: EditorNode,
    field: string,
    value: FieldValue | undefined,
    options: SetOptions = {}
  ): void {
    const { merge = false, ...rest } = options;
    this.change(
      new Map([[node, withValues(node.state, { [field]: value })]]),
      merge ? { ...rest, merge: `${node.key}.${field}` } : rest
    );
  }

  /** Sets an opaque field to raw JSON, or removes it with `undefined`. */
  setOpaque(node: EditorNode, field: string, json: unknown, options: SetOptions = {}): void {
    this.set(node, field, json === undefined ? undefined : new Opaque(json), options);
  }

  setId(node: EditorNode, id: string | undefined): void {
    this.change(new Map([[node, { ...node.state, id }]]), { merge: `${node.key}#id` });
  }

  // ---- The tree ----

  /** Whether a node is still in the document. */
  isHere(node: EditorNode): boolean {
    return isUnder(this.root, node);
  }

  /** The blocks beside this one, in every field of the same parent. */
  level(node: EditorNode): Array<EditorNode> {
    const parent = parentBlock(node) ?? this.root;
    return parent ? blocksIn(parent) : [];
  }

  first(): EditorNode | null {
    return (this.root && blocksIn(this.root)[0]) ?? null;
  }

  /** The block before or after this one as the page reads, at any level. */
  beside(node: EditorNode, by: -1 | 1): EditorNode | null {
    const all = this.root ? everyBlock(this.root) : [];
    return all[all.indexOf(node) + by] ?? null;
  }

  /** The node a pointer names, or the nearest one that holds it. */
  at(pointer: string): EditorNode | null {
    const steps = pointer
      .split("/")
      .slice(1)
      .map((step) => step.replaceAll("~1", "/").replaceAll("~0", "~"));
    if (this.rootData?.schema === null) {
      steps.unshift(ROOT_FIELD);
    }
    return this.root && nodeAt(this.root, steps);
  }

  ids(): Set<string> {
    return idsIn(this.root);
  }

  label(node: EditorNode): string {
    const name = nameOf(node.state.type);
    const known = name === "" ? "Block" : this.typeLabel(name);
    const level = name === "heading" ? node.state.values.level : undefined;
    return typeof level === "number" ? `${known} ${level}` : known;
  }

  typeLabel(type: string): string {
    const name = nameOf(type);
    return this.#options.labels?.[name] ?? humanise(name);
  }

  fieldLabel(owner: EditorNode, field: string): string {
    const block = blockOf(owner);
    const name = block ? nameOf(block.state.type) : nameOf(this.rootData?.schema ?? "");
    return this.#options.labels?.[`${name}.${field}`] ?? humanise(field);
  }

  /** "Tip, 2 of 5, level 3". */
  describe(node: EditorNode): string {
    const { at, of } = countOf(node);
    return `${this.label(node)}, ${at} of ${of}, level ${depthOf(node)}`;
  }

  // ---- What may go where ----

  /** Why a block can't go into a field, or null if it can. */
  refusal(
    list: List,
    block: EditorNode,
    options: { moving?: boolean; replacing?: number } = {}
  ): string | null {
    const { rootData } = this;
    const name = this.label(block);
    if (!rootData || !this.#takes(rootData, list, block)) {
      return `${name} can't go here.`;
    }
    const held = list.node.state.values[list.field];
    const count = Array.isArray(held) ? held.length : 0;
    const same =
      options.moving && block.parent?.node === list.node && block.parent.field === list.field;
    if (!same && count - (options.replacing ?? 0) >= list.kind.max) {
      return "This place is full.";
    }
    if (depthOf(list.node) + heightOf(block) > rootData.maxDepth) {
      return `${name} would be nested too deep here.`;
    }
    return null;
  }

  /**
   * Nobody knows where an unknown block belongs, so one from a child field can go in
   * any other. It can't be saved there either.
   */
  #takes(root: RootData, list: List, block: EditorNode): boolean {
    const name = nameOf(block.state.type);
    return this.declarations.knows(name)
      ? this.declarations.takes(list.kind.accepts, name) && this.#allowedInside(root, block)
      : list.kind.kind === (listOf(block)?.kind.kind ?? "children");
  }

  #allowedInside(root: RootData, block: EditorNode): boolean {
    return (
      this.declarations.allowed(root, block.state.type) &&
      blocksIn(block).every(
        (inner) =>
          !this.declarations.knows(nameOf(inner.state.type)) || this.#allowedInside(root, inner)
      )
    );
  }

  /** The block types a field takes, whether or not it is full. */
  typesFor(list: List): Array<string> {
    return this.rootData ? this.declarations.choices(list.kind.accepts, this.rootData) : [];
  }

  /** The block types that can be added to a field now. */
  choices(list: List): Array<string> {
    const { rootData } = this;
    const held = list.node.state.values[list.field];
    const count = Array.isArray(held) ? held.length : 0;
    if (!rootData || count >= list.kind.max || depthOf(list.node) >= rootData.maxDepth) {
      return [];
    }
    return this.declarations
      .choices(list.kind.accepts, rootData)
      .filter((type) => this.#fits(type, depthOf(list.node) + 1, rootData, new Set()));
  }

  /** Whether a new block and what it must hold stay inside the depth limit. */
  #fits(type: string, depth: number, root: RootData, open: Set<string>): boolean {
    if (depth > root.maxDepth || open.has(type)) {
      return false;
    }
    const data = this.declarations.block(type);
    const inside = new Set(open).add(type);
    const need = (fields: ReadonlyArray<FieldData>): boolean =>
      fields.every((field) => {
        if (!field.required) {
          return true;
        }
        if (field.kind.kind === "parts") {
          return field.kind.min === 0 || need(field.kind.fields);
        }
        return (
          field.kind.kind !== "children" ||
          field.kind.min === 0 ||
          this.declarations
            .choices(field.kind.accepts, root)
            .some((inner) => this.#fits(inner, depth + 1, root, inside))
        );
      });
    return data !== undefined && need(data.fields);
  }

  // ---- Block actions ----

  /** A new block, with whatever its declaration needs to start from. */
  create(type: string): EditorNode {
    const blank = blankBlock(this.declarations, type, this.ids());
    return this.loader.block(nameOf(type) === "heading" ? { ...blank, level: 2 } : blank);
  }

  /** A new part for a field, such as a list item. */
  createPart(kind: KindOf<"parts">, name: string): EditorNode {
    const blank = blankPart(this.declarations, kind.fields, kind.ids, singular(name), this.ids());
    return this.loader.part(kind, blank);
  }

  /** Adds blocks at a position, and puts the focus in the first. */
  insert(
    list: List,
    index: number,
    blocks: ReadonlyArray<EditorNode>,
    at: "block" | "start" = "start"
  ): void {
    const [first] = blocks;
    if (!first) {
      return;
    }
    this.change(new Map([[list.node, this.#spliced(list, index, 0, blocks)]]), {
      focus: { node: first, at }
    });
    this.say(`${this.describe(first)}, added`);
  }

  /** Swaps a block for another in the same place. */
  replace(node: EditorNode, block: EditorNode): void {
    const list = listOf(node);
    if (list) {
      const index = this.items(list).indexOf(node);
      this.change(new Map([[list.node, this.#spliced(list, index, 1, [block])]]), {
        focus: { node: block, at: "start" }
      });
      this.say(`${this.describe(block)}, added`);
    }
  }

  remove(node: EditorNode): void {
    const list = listOf(node);
    if (!list) {
      return;
    }
    const name = this.label(node);
    const beside = list.node.nodes(list.field);
    const at = beside.indexOf(node);
    const next = beside[at + 1] ?? beside[at - 1] ?? parentBlock(node);
    this.change(
      new Map([[list.node, this.#spliced(list, this.items(list).indexOf(node), 1, [])]]),
      next ? { focus: { node: next, at: "block" } } : {}
    );
    if (!next) {
      this.enterEmpty(list);
    }
    this.say(`${name} deleted`);
  }

  /** The array behind a child field or sentence. */
  items(list: List): ReadonlyArray<Piece> {
    return list.node.pieces(list.field);
  }

  #spliced(
    list: List,
    index: number,
    remove: number,
    add: ReadonlyArray<EditorNode>,
    state = list.node.state
  ): NodeState {
    const value = state.values[list.field];
    const items = Array.isArray(value) ? [...(value as ReadonlyArray<Piece>)] : [];
    items.splice(index, remove, ...add);
    return withValues(state, {
      [list.field]: list.kind.kind === "inline" ? joined(items) : items
    });
  }

  /** Whether a block can move one place, and what stops it. */
  canMove(node: EditorNode, by: -1 | 1): boolean {
    const row = this.#row(node);
    const to = row ? row.items.indexOf(row.item) + by : -1;
    return row !== null && to >= 0 && to < row.items.length;
  }

  /** What moves when a block does: a block alone in a list item takes the item along. */
  #row(node: EditorNode): (Place & { item: EditorNode; items: ReadonlyArray<Piece> }) | null {
    const list = listOf(node);
    if (!list) {
      return null;
    }
    const items = this.items(list);
    const item = list.node;
    const around = item.parent;
    if (items.length === 1 && around && nameOf(around.node.state.type) === "list") {
      return { ...around, item, items: around.node.pieces(around.field) };
    }
    return { node: list.node, field: list.field, item: node, items };
  }

  /** Moves a block one place up or down in its field. */
  move(node: EditorNode, by: -1 | 1, at: FocusTarget["at"] = "block"): boolean {
    const row = this.#row(node);
    if (!row || !this.canMove(node, by)) {
      this.say(by < 0 ? "Already first" : "Already last");
      return false;
    }
    const items = [...row.items];
    const from = items.indexOf(row.item);
    items.splice(from, 1);
    items.splice(from + by, 0, row.item);
    const after = withValues(row.node.state, {
      [row.field]: row.item === node ? joined(items) : items
    });
    this.change(new Map([[row.node, after]]), {
      from: { node, at },
      focus: { node, at }
    });
    this.say(`${this.describe(node)}, moved ${by < 0 ? "up" : "down"}`);
    return true;
  }

  /**
   * Where a step across levels would put a block: into the block beside it if that
   * accepts it, otherwise out beside its parent.
   */
  across(
    node: EditorNode,
    by: -1 | 1
  ): { list: List; index: number; into: EditorNode | null } | null {
    const list = listOf(node);
    if (!list) {
      return null;
    }
    const beside = list.node.nodes(list.field);
    const neighbour = beside[beside.indexOf(node) + by];
    if (neighbour) {
      const places = listsIn(neighbour);
      if (by < 0) {
        places.reverse();
      }
      const inner = places.find((place) => this.refusal(place, node) === null);
      if (inner) {
        const index = by < 0 ? this.items(inner).length : 0;
        return { list: inner, index, into: neighbour };
      }
    }
    // Past anything between that would not take it, such as a list item.
    const parent = parentBlock(node);
    const outer = parent && listOf(parent);
    if (!parent || !outer || this.refusal(outer, node, { moving: true }) !== null) {
      return null;
    }
    return { list: outer, index: this.items(outer).indexOf(parent) + (by < 0 ? 0 : 1), into: null };
  }

  /** Moves a block into the one beside it, or out of its parent. */
  step(node: EditorNode, by: -1 | 1): boolean {
    const from = listOf(node);
    const to = this.across(node, by);
    if (!from || !to) {
      this.say(`${this.label(node)} can't move in or out here`);
      return false;
    }
    const states = new Map([
      [from.node, this.#spliced(from, this.items(from).indexOf(node), 1, [])]
    ]);
    states.set(
      to.list.node,
      this.#spliced(to.list, to.index, 0, [node], states.get(to.list.node) ?? to.list.node.state)
    );
    this.change(states, { focus: { node, at: "block" } });
    const where = to.into ? `moved into ${this.label(to.into)}` : "moved out";
    this.say(`${this.describe(node)}, ${where}`);
    return true;
  }

  /** Adds a copy after a block. */
  duplicate(node: EditorNode): void {
    const list = listOf(node);
    if (list) {
      this.#paste(list, this.items(list).indexOf(node) + 1, clipOf(node), node);
    }
  }

  copy(node: EditorNode): Clip {
    this.clip = clipOf(node);
    this.say(`${this.label(node)} copied`);
    return this.clip;
  }

  cut(node: EditorNode): Clip {
    this.clip = clipOf(node);
    this.remove(node);
    this.say(`${this.label(node)} cut`);
    return this.clip;
  }

  /** Puts a copy on the system clipboard too, where a button made it. */
  share(clip: Clip): void {
    void navigator.clipboard?.writeText(clip.words).catch(() => undefined);
  }

  /** Pastes after a block, or into the document where it is empty. */
  paste(clip: Partial<Clip> & ExternalClip, after: EditorNode | null = this.current): boolean {
    const list = after ? listOf(after) : this.root && (listsIn(this.root)[0] ?? null);
    if (!list) {
      return false;
    }
    const index = after ? this.items(list).indexOf(after) + 1 : this.items(list).length;
    return clip.blocks
      ? this.#paste(list, index, clip, null)
      : pasteBeside(this, list, index, clip);
  }

  #paste(list: List, index: number, clip: Partial<Clip>, copied: EditorNode | null): boolean {
    const blocks = blocksFrom(this, clip);
    const [first] = blocks;
    if (!first) {
      this.say("There is nothing to paste");
      return false;
    }
    const room = list.kind.max - this.items(list).length;
    // A copy beside its original is as welcome as the original was.
    const reason =
      blocks.length > room
        ? "This place is full."
        : copied
          ? null
          : blocks.map((block) => this.refusal(list, block)).find((why) => why !== null);
    if (reason) {
      this.say(`${reason} It is still on the clipboard.`);
      return false;
    }
    renameIds(blocks, this.ids());
    this.insert(list, index, blocks, "block");
    this.say(`${this.describe(first)}, ${copied ? "duplicated" : "pasted"}`);
    return true;
  }

  // ---- IDs ----

  giveId(node: EditorNode): void {
    this.setId(node, newId(nameOf(node.state.type) || "item", this.ids()));
  }

  // ---- Focus ----

  /** Puts the focus in an empty child field. */
  enterEmpty(list: List): void {
    this.select(blockOf(list.node));
    void tick().then(() => {
      this.places.enterEmpty(list);
    });
  }

  /** Makes a block the current one, without moving the focus. */
  select(block: EditorNode | null): void {
    if (block && block !== this.current) {
      this.current = block;
    }
    if (this.apart && this.apart !== this.current) {
      this.apart = null;
    }
  }

  /** Puts the focus somewhere once the page has caught up. */
  focus(target: FocusTarget): void {
    this.select(blockOf(target.node));
    this.afterPaste = target.at === "after" ? target.node : null;
    void tick().then(() => {
      if (this.isHere(target.node)) {
        this.#focusNow(target);
      }
    });
  }

  focusBlock(node: EditorNode | null): void {
    if (node) {
      this.focus({ node, at: "block" });
    }
  }

  #focusNow(target: FocusTarget): void {
    const { node, at } = target;
    if (at === "after") {
      const list = listOf(node);
      if (list && this.afterPaste === node) {
        this.places.enterEmpty(list);
      }
      return;
    }
    if (
      at !== "block" &&
      this.places.enter(node, at, "field" in target ? target.field : undefined)
    ) {
      return;
    }
    const block = blockOf(node);
    if (block) {
      // Browsers send copy and paste to the last selected text, whatever has the focus.
      this.element?.ownerDocument.getSelection()?.removeAllRanges();
      this.places.frame(block)?.focus();
    }
  }
}

function kept(before: ReadonlyArray<Cause>, now: ReadonlyArray<Cause>): ReadonlyArray<Cause> {
  return JSON.stringify(before) === JSON.stringify(now) ? before : now;
}
