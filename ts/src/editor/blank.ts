import type { Declarations, FieldData, IdRule } from "./declarations";
import { nameOf } from "./declarations";

/** The JSON of a new block: only what its declaration can't do without. */
export function blankBlock(
  declarations: Declarations,
  type: string,
  ids: Set<string>
): Record<string, unknown> {
  const data = declarations.block(type);
  return {
    type,
    ...blankId(data?.ids, nameOf(type), ids),
    ...blankFields(declarations, data?.fields ?? [], ids)
  };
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
