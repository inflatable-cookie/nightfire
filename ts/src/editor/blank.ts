import type { Declarations, FieldData, IdRule } from "./declarations";
import { nameOf } from "./declarations";

/** The JSON of a new block: only what its declaration can't do without. */
export function blankBlock(
  declarations: Declarations,
  type: string,
  ids: Set<string>
): Record<string, unknown> {
  const data = declarations.block(type);
  const fields = data?.fields ?? [];
  const rowsField = nameOf(type) === "table" ? fields.find((field) => field.name === "rows") : null;
  const rows = rowsField ? blankTableRows(declarations, rowsField, ids) : undefined;
  return {
    type,
    ...blankId(data?.ids, nameOf(type), ids),
    ...blankFields(
      declarations,
      rows ? fields.filter((field) => field !== rowsField) : fields,
      ids
    ),
    ...(rows && rowsField ? { [rowsField.name]: rows } : {})
  };
}

/**
 * Starts a table with two columns, a heading row and one empty row, built from
 * the block's own declared rows, cells and fields (and clamped to their bounds).
 */
function blankTableRows(
  declarations: Declarations,
  rowsField: FieldData,
  ids: Set<string>
): Array<Record<string, unknown>> | undefined {
  if (rowsField.kind.kind !== "parts") {
    return undefined;
  }
  const rowsKind = rowsField.kind;
  const cellsField = rowsKind.fields.find((field) => field.name === "cells");
  if (cellsField?.kind.kind !== "parts") {
    return undefined;
  }
  const cellsKind = cellsField.kind;
  const rowCount = Math.min(rowsKind.max, Math.max(rowsKind.min, 2));
  const colCount = Math.min(cellsKind.max, Math.max(cellsKind.min, 2));
  const hasColumnHeader = cellsKind.fields.some(
    (field) =>
      field.name === "header" && field.kind.kind === "choice" && field.kind.words.includes("column")
  );
  const otherRowFields = rowsKind.fields.filter((field) => field !== cellsField);
  return Array.from({ length: rowCount }, (_, top) => ({
    ...blankPart(declarations, otherRowFields, rowsKind.ids, singular(rowsField.name), ids),
    [cellsField.name]: Array.from({ length: colCount }, () => {
      const cell = blankPart(
        declarations,
        cellsKind.fields,
        cellsKind.ids,
        singular(cellsField.name),
        ids
      );
      if (top === 0 && rowCount >= 2 && hasColumnHeader) {
        cell.header = "column";
      }
      return cell;
    })
  }));
}

/** The JSON of a new part. */
export function blankPart(
  declarations: Declarations,
  fields: ReadonlyArray<FieldData>,
  rule: IdRule | undefined,
  name: string,
  ids: Set<string>
): Record<string, unknown> {
  return { ...blankId(rule, name, ids), ...blankFields(declarations, fields, ids) };
}

function blankId(rule: IdRule | undefined, name: string, ids: Set<string>): { id?: string } {
  return rule?.required ? { id: newId(name, ids) } : {};
}

export function blankFields(
  declarations: Declarations,
  fields: ReadonlyArray<FieldData>,
  ids: Set<string>
): Record<string, unknown> {
  const blank: Record<string, unknown> = {};
  for (const { name, required, kind } of fields) {
    if (!required) {
      continue;
    }
    switch (kind.kind) {
      case "children":
        blank[name] = [];
        break;
      case "parts":
        blank[name] = Array.from({ length: kind.min }, () =>
          blankPart(declarations, kind.fields, kind.ids, singular(name), ids)
        );
        break;
      case "variants": {
        const [first] = kind.kinds;
        if (first) {
          blank[name] = { kind: first.kind, ...blankFields(declarations, first.fields, ids) };
        }
        break;
      }
      case "choice":
        blank[name] = kind.words[0];
        break;
      case "integer":
        blank[name] = kind.min;
        break;
      case "set":
        blank[name] = kind.words.slice(0, kind.min);
        break;
      // Someone has to choose these. Left out, the check says so.
      case "media":
      case "reference":
      case "link":
      case "opaque":
      case "flag":
        break;
      default:
        blank[name] = "";
    }
  }
  return blank;
}

/** `options` holds an option. */
export function singular(name: string): string {
  return name.length > 2 && name.endsWith("s") ? name.slice(0, -1) : name;
}

const ID_LENGTH = 64;

/** An unused ID made from a name, and marked as used. */
export function newId(name: string, ids: Set<string>): string {
  const words = (name.split(".").at(-1) ?? name).toLowerCase().replaceAll(/[^a-z0-9]+/g, "-");
  const base = words.replaceAll(/^-+|-+$/g, "") || "item";
  for (let count = 1; ; count += 1) {
    const end = `-${count}`;
    const id = `${base.slice(0, ID_LENGTH - end.length)}${end}`;
    if (!ids.has(id)) {
      ids.add(id);
      return id;
    }
  }
}
