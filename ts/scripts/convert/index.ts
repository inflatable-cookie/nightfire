import type { NightfireCatalogue } from "../../src/wasm";
import { convertMarkdown } from "./markdown";
import { hasValue, path, record, Report } from "./report";
import type { RecordValue } from "./report";
import { convertRichText } from "./rich-text";
import { readSource } from "./source";
import { convertVideo } from "./video";

type Destination = { schema: string } | { field: string; shape: "blocks" | "markdown" };
type Location = { pointer: string; schema: string };
type BlockTools = Location & { blocks(value: unknown, pointer: string): Array<unknown> };

export type ConversionRules = {
  schemas: Readonly<Record<string, Destination>>;
  maths: "typeset" | "literal";
  accept?: { by: string; codes: ReadonlyArray<string> };
  keepId?(id: string, location: Location): boolean;
  media?(address: string, location: Location): string | undefined;
  links?(address: string, location: Location): { target?: string; rel?: string };
  block?(block: RecordValue, tools: BlockTools): ReadonlyArray<unknown> | undefined;
  inlineNode?(node: RecordValue, location: Location): unknown;
  validate?(
    converted: unknown,
    destination: Destination
  ): ReadonlyArray<{
    code: string;
    pointer: string;
    detail: string;
    suggestion: unknown;
  }>;
};

const permittedLosses = new Set([
  "rich_empty",
  "rich_heading",
  "rich_link_title",
  "rich_link_options",
  "rich_list_type",
  "table_section",
  "table_width",
  "list_title",
  "list_intro",
  "list_variant",
  "video_address"
]);
const tex = { kind: { kind: "tex", min: 0, max: 262_144 } };

function array(value: unknown, pointer: string, report: Report): ReadonlyArray<unknown> {
  if (Array.isArray(value)) {
    return value;
  }
  report.issue("expected_array", pointer, "Expected an array.", "Supply the array.");
  return [];
}

function fields(value: RecordValue, keys: ReadonlyArray<string>): RecordValue {
  return Object.fromEntries(
    keys.filter((key) => hasValue(value[key]) && value[key] !== "").map((key) => [key, value[key]])
  );
}

function strong(text: string) {
  return { type: "paragraph@1", text: [{ text, styles: ["strong"] }] };
}

function tableWidth(rows: Array<RecordValue>, pointer: string, report: Report): void {
  // Locate cells in the same columns as the starter check. Pad to the widest
  // row as a suggested layout, preserving every stored span and row.
  const covered: Array<number> = [];
  const placements: Array<{ cells: Array<unknown>; last: number; occupied: Array<boolean> }> = [];
  let width = 0;
  for (const [rowIndex, row] of rows.entries()) {
    const cells = Array.isArray(row.cells) ? (row.cells as Array<unknown>) : [];
    let column = 0;
    for (const cell of cells) {
      const settings = record(cell) ?? {};
      const across = settings.colspan ?? 1;
      const down = settings.rowspan ?? 1;
      if (
        typeof across !== "number" ||
        !Number.isInteger(across) ||
        across < 1 ||
        across > 1000 ||
        typeof down !== "number" ||
        !Number.isInteger(down) ||
        down < 1 ||
        down > 1000
      ) {
        return;
      } // The starter check locates invalid spans.
      while ((covered[column] ?? 0) > rowIndex) {
        column += 1;
      }
      if (column + across > 1000) {
        return;
      }
      for (let slot = column; slot < column + across; slot += 1) {
        if ((covered[slot] ?? 0) > rowIndex) {
          return;
        }
        covered[slot] = rowIndex + down;
      }
      column += across;
    }
    const occupied = covered.map((end) => end > rowIndex);
    width = Math.max(width, occupied.lastIndexOf(true) + 1);
    placements.push({ cells, last: column, occupied });
  }
  placements.forEach(({ cells, last, occupied }, rowIndex) => {
    const suggestion = [...cells];
    for (let column = last; column < width; column += 1) {
      if (!occupied[column]) {
        suggestion.push({});
      }
    }
    if (suggestion.length === cells.length) {
      return;
    }
    report.issue(
      "table_width",
      path(pointer, rowIndex),
      "This row is narrower than the widest row.",
      { cells: suggestion }
    );
    const row = rows[rowIndex];
    if (row) {
      row.cells = suggestion;
    }
  });
}

function preferShort(blocks: Array<unknown>): RecordValue {
  return blocks.length ? { body: blocks } : {};
}

function redundantSections(rows: ReadonlyArray<RecordValue>): boolean {
  const firstBody = rows.findIndex((row) => row.section === "body");
  if (firstBody <= 0) {
    return false;
  }
  let coveredThrough = 0;
  return rows.every((row, index) => {
    if (!Array.isArray(row.cells)) {
      return false;
    }
    const cells = (row.cells as Array<unknown>).map(record);
    if (index >= firstBody) {
      return row.section === "body" && cells.every((cell) => cell && !cell.header);
    }
    if (
      row.section !== "header" ||
      (cells.length === 0 && coveredThrough <= index) ||
      !cells.every((cell) => cell?.header === "column")
    ) {
      return false;
    }
    // The renderer moves the whole header into the body if a span crosses
    // the group boundary. Rows fully covered by header cells can stay.
    for (const cell of cells) {
      const span = cell?.rowspan ?? 1;
      if (typeof span !== "number" || index + span > firstBody) {
        return false;
      }
      coveredThrough = Math.max(coveredThrough, index + span);
    }
    return true;
  });
}

class Conversion {
  readonly report = new Report();

  constructor(
    readonly catalogue: NightfireCatalogue,
    readonly rules: ConversionRules,
    readonly schema: string
  ) {}

  media = (address: string, pointer: string): string | undefined =>
    this.rules.media?.(address, { pointer, schema: this.schema }) ??
    /^media:\/\/([a-zA-Z0-9._-]{1,128})$/.exec(address)?.[1];

  markdown(text: unknown, pointer: string, cell = false) {
    if (typeof text !== "string") {
      this.report.issue(
        "markdown_text",
        pointer,
        "Expected Markdown source text.",
        "Supply the text."
      );
      return { stored: "", blocks: [] };
    }
    return convertMarkdown(
      this.catalogue,
      text,
      this.rules.maths,
      cell,
      pointer,
      this.report,
      (address) => this.media(address, pointer)
    );
  }

  blocks = (value: unknown, pointer: string): Array<unknown> =>
    array(value, pointer, this.report).flatMap((block, index) =>
      this.block(block, path(pointer, index))
    );

  table(data: RecordValue, pointer: string): RecordValue {
    const rowsAt = pointer + "/rows";
    const source = array(data.rows, rowsAt, this.report).map((raw) => record(raw) ?? {});
    const rows = source.map((row, rowIndex) => {
      const at = path(rowsAt, rowIndex);
      this.report.unknownFields(row, ["cells", "section"], at);
      const cells = array(row.cells, at + "/cells", this.report);
      const header = cells.every((value) => record(value)?.is_header === true) ? "column" : "row";
      return {
        cells: cells.map((rawCell, cellIndex) => {
          const cellAt = at + "/cells/" + cellIndex;
          const cell = record(rawCell) ?? {};
          this.report.unknownFields(
            cell,
            [
              "markdown",
              "is_header",
              "colspan",
              "rowspan",
              "horizontal_align",
              "vertical_align",
              "borders"
            ],
            cellAt
          );
          if (hasValue(cell.is_header) && typeof cell.is_header !== "boolean") {
            this.report.issue(
              "table_header",
              cellAt + "/is_header",
              "Expected a Boolean header setting.",
              "Choose whether this cell is a header."
            );
          }
          const borders = record(cell.borders) ?? {};
          const edges = ["top", "right", "bottom", "left"];
          this.report.unknownFields(borders, edges, cellAt + "/borders");
          if (
            (hasValue(cell.borders) && !record(cell.borders)) ||
            Object.values(borders).some((edge) => typeof edge !== "boolean")
          ) {
            this.report.issue(
              "table_borders",
              cellAt + "/borders",
              "Expected Boolean border settings.",
              "Choose the visible edges."
            );
          }
          const parsed = this.markdown(cell.markdown, cellAt + "/markdown", true);
          return {
            ...preferShort([...parsed.blocks]),
            ...fields(cell, ["colspan", "rowspan"]),
            header: cell.is_header === true ? header : undefined,
            align: cell.horizontal_align ?? undefined,
            valign: cell.vertical_align ?? undefined,
            borders: edges.filter((edge) => borders[edge] === true)
          };
        })
      };
    });
    tableWidth(rows, rowsAt, this.report);
    // Padding a header row adds data cells and can move it out of the header.
    if (
      redundantSections(rows.map((row, index) => ({ ...row, section: source[index]?.section })))
    ) {
      this.report.drop("table.section", rows.length);
    } else {
      source.forEach((row, index) => {
        if (Object.hasOwn(row, "section")) {
          this.report.issue(
            "table_section",
            path(rowsAt, index) + "/section",
            "The named row group does not match the automatic group.",
            "Use the automatic header group."
          );
        }
      });
    }
    return { type: "table@1", ...fields(data, ["caption"]), rows };
  }

  list(data: RecordValue, pointer: string): Array<unknown> {
    const previous: Array<unknown> = [];
    if (typeof data.title === "string" && data.title) {
      const title = strong(data.title);
      this.report.issue("list_title", pointer + "/title", "The list has a title.", title);
      previous.push(title);
    }
    if (typeof data.intro === "string" && data.intro) {
      this.report.issue(
        "list_intro",
        pointer + "/intro",
        "The stored intro was not shown.",
        data.intro
      );
      previous.push(data.intro);
    }
    const ordered =
      typeof data.variant === "string" && /order|number|step|sequence/i.test(data.variant);
    if (hasValue(data.variant) && data.variant !== "") {
      this.report.issue("list_variant", pointer + "/variant", "The variant may carry styling.", {
        ordered
      });
    }
    const items = array(data.items, pointer + "/items", this.report).map((raw, index) => {
      const at = pointer + "/items/" + index;
      const item = record(raw) ?? {};
      this.report.unknownFields(item, ["title", "body"], at);
      const body = this.blocks(item.body, at + "/body");
      if (typeof item.title === "string" && item.title) {
        const title = strong(item.title);
        this.report.issue("list_title", at + "/title", "The item has a title.", title);
        body.unshift(title);
      }
      return preferShort(body);
    });
    return [...previous, { type: "list@1", ordered, loose: true, items }];
  }

  rich(data: RecordValue, pointer: string): Array<unknown> {
    return convertRichText(data.document, pointer, {
      report: this.report,
      media: this.media,
      links: (address, at) =>
        this.rules.links?.(address, { pointer: at, schema: this.schema }) ?? {},
      inlineNode: (node, at) => this.rules.inlineNode?.(node, { pointer: at, schema: this.schema }),
      tex: (value, at) => {
        const result = this.catalogue.checkField(tex, value);
        if (result.ok) {
          for (const warning of result.warnings) {
            this.report.warn(warning, at);
          }
        }
      },
      table: (rows, at) => tableWidth(rows, at, this.report)
    });
  }

  block(value: unknown, pointer: string): ReadonlyArray<unknown> {
    const block = record(value);
    if (!block) {
      this.report.issue(
        "block_shape",
        pointer,
        "Expected a 0.x block object.",
        "Supply the block."
      );
      return [];
    }
    const custom = this.rules.block?.(block, { pointer, schema: this.schema, blocks: this.blocks });
    if (custom !== undefined) {
      return custom;
    }

    const data = record(block.data);
    if (typeof block.type !== "string" || block.version !== "initial" || !data) {
      this.report.issue(
        "block_envelope",
        pointer,
        "No mapping for this type, version or payload.",
        "Supply a host mapping for this block."
      );
      return [];
    }
    this.report.unknownFields(block, ["id", "hash", "type", "version", "data"], pointer);
    const at = pointer + "/data";
    const known = (...keys: Array<string>) => this.report.unknownFields(data, keys, at);
    let result: Array<unknown>;
    switch (block.type) {
      case "markdown":
        known("text");
        result = [{ type: "markdown@1", text: this.markdown(data.text, at + "/text").stored }];
        break;
      case "rich_text":
        known("document");
        result = this.rich(data, at + "/document");
        break;
      case "table":
        known("caption", "rows");
        result = [this.table(data, at)];
        break;
      case "item_list":
        known("title", "intro", "variant", "items");
        result = this.list(data, at);
        break;
      case "image":
        known("media_id", "alt", "title", "caption", "sizing");
        if (!data.media_id) {
          this.report.issue(
            "missing_media",
            at + "/media_id",
            "The image has no media ID.",
            "Supply its media ID."
          );
        }
        result = [
          {
            type: "image@1",
            media: data.media_id,
            size: data.sizing ?? undefined,
            ...fields(data, ["alt", "title", "caption"])
          }
        ];
        break;
      case "video":
        known("embed", "title", "caption");
        result = [
          {
            type: "video@1",
            ...convertVideo(data.embed, at + "/embed", this.report),
            ...fields(data, ["title", "caption"])
          }
        ];
        break;
      case "download_card": {
        known("files");
        const files = array(data.files, at + "/files", this.report).map((raw, index) => {
          const file = record(raw) ?? {};
          this.report.unknownFields(
            file,
            ["media_id", "title", "description"],
            path(at + "/files", index)
          );
          return { media: file.media_id, ...fields(file, ["title", "description"]) };
        });
        if (!files.length) {
          this.report.issue(
            "download_empty",
            at + "/files",
            "The download has no files.",
            "Supply at least one file."
          );
        }
        result = [{ type: "download@1", files }];
        break;
      }
      default:
        this.report.issue(
          "unknown_block",
          pointer,
          "No mapping for " + block.type + ".",
          "Declare and map this block."
        );
        return [];
    }

    if (Object.hasOwn(block, "hash")) {
      this.report.drop("block.hash");
    }
    if (typeof block.id === "string" && block.id) {
      const keep =
        this.rules.keepId?.(block.id, { pointer, schema: this.schema }) ??
        !block.id.startsWith("nf_");
      if (keep) {
        const only = record(result[0]);
        if (result.length === 1 && only) {
          only.id = block.id;
        } else {
          this.report.issue(
            "block_id",
            pointer + "/id",
            "The block splices into several blocks or none.",
            "Move the ID to its new reference target."
          );
        }
      } else {
        this.report.drop("block.id");
      }
    }
    return result;
  }
}

export function convertInput(
  bytes: Uint8Array,
  catalogue: NightfireCatalogue,
  rules: ConversionRules
) {
  const source = readSource(bytes, catalogue);
  if (source.review !== undefined) {
    return source;
  }
  const input = record(source.value);
  const schema = input?.schema;
  const destination =
    typeof schema === "string" && Object.hasOwn(rules.schemas, schema)
      ? rules.schemas[schema]
      : undefined;
  if (!input || typeof schema !== "string" || !destination) {
    return {
      review: [
        {
          code: "envelope_schema",
          pointer: "/schema",
          detail: "No destination for this 0.x schema.",
          suggestion: "Supply a destination declaration and a blocks array."
        }
      ]
    };
  }
  const conversion = new Conversion(catalogue, rules, schema);
  const { report } = conversion;
  report.unknownFields(input, ["schema", "blocks"], "");
  let candidate: unknown;
  if ("schema" in destination) {
    const body = conversion.blocks(input.blocks, "/blocks");
    candidate = { schema: destination.schema, body };
  } else if (destination.shape === "markdown") {
    const blocks = array(input.blocks, "/blocks", report);
    const converted = conversion.blocks(blocks, "/blocks");
    const only = record(converted[0]);
    if (blocks.length === 0) {
      candidate = "";
    } else if (
      blocks.length === 1 &&
      converted.length === 1 &&
      only?.type === "markdown@1" &&
      !only.id
    ) {
      candidate = only.text;
    } else {
      candidate = "";
      report.issue(
        "markdown_field",
        "/blocks",
        "This field holds only one Markdown value.",
        "Choose a block field or supply one Markdown value."
      );
    }
  } else {
    candidate = conversion.blocks(input.blocks, "/blocks");
  }

  const tidied =
    "schema" in destination
      ? catalogue.tidyDocument(candidate)
      : catalogue.tidyField(destination.field, candidate);
  const checked =
    "schema" in destination
      ? catalogue.checkDocument(tidied)
      : catalogue.checkField(destination.field, tidied);
  if (!checked.ok) {
    for (const cause of checked.refusal.causes) {
      report.issue(
        cause.code,
        cause.pointer,
        cause.detail ?? "The destination refused this value.",
        "Fix the source or update the destination declaration."
      );
    }
    if (checked.refusal.truncated) {
      report.issue(
        "destination_truncated",
        "",
        "The destination has additional refusals.",
        "Fix the reported issues and rerun."
      );
    }
  } else {
    for (const issue of rules.validate?.(checked.current, destination) ?? []) {
      report.issue(
        "destination_rule",
        issue.pointer,
        issue.code + ": " + issue.detail,
        issue.suggestion
      );
    }
  }
  const opened = checked.ok
    ? checked
    : "schema" in destination
      ? catalogue.openDocument(tidied)
      : catalogue.openField(destination.field, tidied);
  if (opened.ok) {
    report.addDestinationWarnings(opened.warnings);
  }
  const acceptance = rules.accept;
  const accepted: Record<string, number> = {};
  const review = report.review.filter(({ code }) => {
    if (!acceptance?.by.trim() || !acceptance.codes.includes(code) || !permittedLosses.has(code)) {
      return true;
    }
    accepted[code] = (accepted[code] ?? 0) + 1;
    return false;
  });
  return {
    ...(checked.ok && review.length === 0 ? { output: checked.current } : {}),
    review,
    ...(Object.keys(accepted).length ? { accepted: { by: acceptance?.by, counts: accepted } } : {}),
    warnings: report.warnings,
    dropped: report.dropped
  };
}
