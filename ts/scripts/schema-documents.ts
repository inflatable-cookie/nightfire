import { dirname, resolve } from "node:path";

export type JsonObject = Record<string, unknown>;
export type JsonSchema = boolean | JsonObject;

export type SchemaCatalog = {
  repoRoot: string;
  schemaRoot: string;
  documents: Map<string, JsonObject>;
  rawDocuments: Map<string, string>;
};

const repoRoot = resolve(import.meta.dir, "../..");
const schemaRoot = resolve(repoRoot, "schemas");

let cached: SchemaCatalog | undefined;

export function fail(message: string): never {
  throw new Error(message);
}

// Deep equality over JSON values. Members are compared by key set, not by
// text, so key order never decides whether an `enum`, a `const` or a
// `uniqueItems` check passes.
export function jsonEqual(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    return left.every((entry, index) => jsonEqual(entry, right[index]));
  }
  const leftObject = asObject(left);
  const rightObject = asObject(right);
  if (!leftObject || !rightObject) {
    return false;
  }
  const keys = Object.keys(leftObject);
  if (keys.length !== Object.keys(rightObject).length) {
    return false;
  }
  return keys.every(
    (key) => Object.hasOwn(rightObject, key) && jsonEqual(leftObject[key], rightObject[key])
  );
}

// The keywords this validator enforces. Anything else is refused rather than
// ignored: a constraint a document states and the validator drops is worse than
// no constraint, because the document looks proved.
const SUPPORTED_KEYWORDS = new Set([
  "$schema",
  "$id",
  "title",
  "description",
  "$ref",
  "$defs",
  "allOf",
  "anyOf",
  "oneOf",
  "not",
  "enum",
  "const",
  "type",
  "minLength",
  "maxLength",
  "pattern",
  "minimum",
  "maximum",
  "minItems",
  "maxItems",
  "uniqueItems",
  "items",
  "properties",
  "required",
  "minProperties",
  "maxProperties",
  "additionalProperties"
]);

const SCHEMA_TYPES = new Set(["array", "boolean", "integer", "null", "number", "object", "string"]);

// `type` names one type or a non-empty array of them. An unknown name fails when
// the document loads, so no document can pass by naming a type this validator
// does not check.
function schemaTypes(type: unknown, path: string): Array<string> {
  const names: Array<unknown> = typeof type === "string" ? [type] : Array.isArray(type) ? type : [];
  if (names.length === 0) {
    fail(`${path}: type must be a type name or a non-empty array of type names`);
  }
  const result: Array<string> = [];
  for (const name of names) {
    if (typeof name !== "string" || !SCHEMA_TYPES.has(name)) {
      fail(`${path}: unsupported schema type ${JSON.stringify(name)}`);
    }
    result.push(name);
  }
  return result;
}

export function isJsonObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isJsonSchema(value: unknown): value is JsonSchema {
  return typeof value === "boolean" || isJsonObject(value);
}

export function requireJsonSchema(value: unknown, path: string): JsonSchema {
  if (!isJsonSchema(value)) {
    fail(`${path}: expected a JSON Schema object or boolean`);
  }
  return value;
}

export function assertSupportedSchema(schema: JsonSchema, path: string): void {
  if (typeof schema === "boolean") {
    return;
  }
  for (const keyword of Object.keys(schema)) {
    if (!SUPPORTED_KEYWORDS.has(keyword)) {
      fail(
        `${path}: unsupported JSON Schema keyword \`${keyword}\`; this validator would ignore it, ` +
          "so add support in ts/scripts/schema-documents.ts or remove it from the document"
      );
    }
  }
  if (schema.type !== undefined) {
    schemaTypes(schema.type, path);
  }

  const definitions = schema.$defs;
  if (definitions !== undefined) {
    const map = asObject(definitions) ?? fail(`${path}: $defs must be an object of schemas`);
    for (const [name, definition] of Object.entries(map)) {
      assertSupportedSchema(
        requireJsonSchema(definition, `${path}#/$defs/${name}`),
        `${path}#/$defs/${name}`
      );
    }
  }

  for (const keyword of ["allOf", "anyOf", "oneOf"] as const) {
    const entries = schema[keyword];
    if (entries === undefined) {
      continue;
    }
    if (!Array.isArray(entries)) {
      fail(`${path}: ${keyword} must be an array of schemas`);
    }
    const items: Array<unknown> = entries;
    items.forEach((entry, index) => {
      assertSupportedSchema(
        requireJsonSchema(entry, `${path}#/${keyword}/${index}`),
        `${path}#/${keyword}/${index}`
      );
    });
  }

  if (schema.not !== undefined) {
    assertSupportedSchema(requireJsonSchema(schema.not, `${path}#/not`), `${path}#/not`);
  }

  if (schema.items !== undefined) {
    assertSupportedSchema(requireJsonSchema(schema.items, `${path}#/items`), `${path}#/items`);
  }

  if (schema.properties !== undefined) {
    const map =
      asObject(schema.properties) ?? fail(`${path}: properties must be an object of schemas`);
    for (const [name, entry] of Object.entries(map)) {
      assertSupportedSchema(
        requireJsonSchema(entry, `${path}#/properties/${name}`),
        `${path}#/properties/${name}`
      );
    }
  }

  if (schema.additionalProperties !== undefined) {
    assertSupportedSchema(
      requireJsonSchema(schema.additionalProperties, `${path}#/additionalProperties`),
      `${path}#/additionalProperties`
    );
  }
}

export function asObject(value: unknown): JsonObject | null {
  return isJsonObject(value) ? value : null;
}

export async function loadSchemasFromDir(root: string): Promise<SchemaCatalog> {
  const dir = resolve(root);
  const documents = new Map<string, JsonObject>();
  const rawDocuments = new Map<string, string>();
  const glob = new Bun.Glob("**/*.schema.json");

  for await (const entry of glob.scan({ cwd: dir, onlyFiles: true })) {
    const path = resolve(dir, entry);
    const raw = await Bun.file(path).text();
    rawDocuments.set(path, raw);
    const document: unknown = JSON.parse(raw);
    if (!isJsonObject(document)) {
      fail(`${entry}: a schema document must be a JSON object`);
    }
    assertSupportedSchema(document, entry);
    documents.set(path, document);
  }

  return { repoRoot, schemaRoot: dir, documents, rawDocuments };
}

export async function loadPublishedSchemas(): Promise<SchemaCatalog> {
  if (cached) {
    return cached;
  }

  cached = await loadSchemasFromDir(schemaRoot);
  return cached;
}

export function schemaAt(catalog: SchemaCatalog, path: string): JsonObject {
  return (
    catalog.documents.get(resolve(catalog.schemaRoot, path)) ??
    fail(`missing schema document: ${path}`)
  );
}

export function visit(value: unknown, callback: (object: JsonObject) => void): void {
  if (Array.isArray(value)) {
    for (const entry of value) {
      visit(entry, callback);
    }
    return;
  }
  const object = asObject(value);
  if (!object) {
    return;
  }
  callback(object);
  for (const entry of Object.values(object)) {
    visit(entry, callback);
  }
}

function resolvePointer(document: unknown, fragment: string): unknown {
  if (fragment === "" || fragment === "#") {
    return document;
  }
  if (!fragment.startsWith("#/")) {
    fail(`unsupported schema fragment: ${fragment}`);
  }
  let current = document;
  for (const part of fragment.slice(2).split("/")) {
    const key = part.replaceAll("~1", "/").replaceAll("~0", "~");
    const object = asObject(current);
    if (!object || !Object.hasOwn(object, key)) {
      fail(`unresolved schema fragment: ${fragment}`);
    }
    current = object[key];
  }
  return current;
}

export function resolveReference(
  catalog: SchemaCatalog,
  ref: string,
  fromPath: string
): { schema: JsonSchema; path: string } {
  const [filePart, fragmentPart] = ref.split("#", 2);
  const path = filePart ? resolve(dirname(fromPath), filePart) : fromPath;
  if (!path.startsWith(`${catalog.schemaRoot}/`) && path !== catalog.schemaRoot) {
    fail(`schema reference escapes the published tree: ${ref}`);
  }
  const document = catalog.documents.get(path) ?? fail(`unresolved schema reference: ${ref}`);
  const schema = resolvePointer(document, fragmentPart === undefined ? "" : `#${fragmentPart}`);
  if (!isJsonSchema(schema)) {
    fail(`schema reference does not resolve to a schema: ${ref}`);
  }
  return { schema, path };
}

function matchesType(value: unknown, type: string): boolean {
  switch (type) {
    case "array":
      return Array.isArray(value);
    case "boolean":
      return typeof value === "boolean";
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "null":
      return value === null;
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "object":
      return asObject(value) !== null;
    case "string":
      return typeof value === "string";
    default:
      fail(`unsupported schema type: ${type}`);
  }
}

export function validate(
  catalog: SchemaCatalog,
  value: unknown,
  schema: JsonSchema,
  schemaPath: string,
  instancePath = "$"
): Array<string> {
  if (schema === true) {
    return [];
  }
  if (schema === false) {
    return [`${instancePath}: rejected by false schema`];
  }

  // JSON Schema 2020-12: `$ref` sits beside sibling keywords and both apply, so
  // the sibling checks below run after the referenced schema rather than instead
  // of it.
  const errors: Array<string> = [];
  if (typeof schema.$ref === "string") {
    const resolved = resolveReference(catalog, schema.$ref, schemaPath);
    errors.push(...validate(catalog, value, resolved.schema, resolved.path, instancePath));
  }

  const allOf: Array<unknown> = Array.isArray(schema.allOf) ? schema.allOf : [];
  for (const child of allOf) {
    errors.push(
      ...validate(catalog, value, requireJsonSchema(child, schemaPath), schemaPath, instancePath)
    );
  }

  const anyOf: Array<unknown> = Array.isArray(schema.anyOf) ? schema.anyOf : [];
  if (
    anyOf.length > 0 &&
    !anyOf.some(
      (child) =>
        validate(catalog, value, requireJsonSchema(child, schemaPath), schemaPath, instancePath)
          .length === 0
    )
  ) {
    errors.push(`${instancePath}: does not match any allowed shape`);
  }

  const oneOf: Array<unknown> = Array.isArray(schema.oneOf) ? schema.oneOf : [];
  if (oneOf.length > 0) {
    const matches = oneOf.filter(
      (child) =>
        validate(catalog, value, requireJsonSchema(child, schemaPath), schemaPath, instancePath)
          .length === 0
    ).length;
    if (matches !== 1) {
      errors.push(`${instancePath}: expected exactly 1 oneOf match, found ${matches}`);
    }
  }

  if (schema.not !== undefined) {
    const notErrors = validate(
      catalog,
      value,
      requireJsonSchema(schema.not, schemaPath),
      schemaPath,
      instancePath
    );
    if (notErrors.length === 0) {
      errors.push(`${instancePath}: matched forbidden schema`);
    }
  }

  if (Array.isArray(schema.enum) && !schema.enum.some((entry) => jsonEqual(entry, value))) {
    errors.push(`${instancePath}: value is not in enum`);
  }
  if (Object.hasOwn(schema, "const") && !jsonEqual(schema.const, value)) {
    errors.push(`${instancePath}: value does not match const`);
  }

  if (schema.type !== undefined) {
    const types = schemaTypes(schema.type, schemaPath);
    if (!types.some((type) => matchesType(value, type))) {
      errors.push(`${instancePath}: expected ${types.join(" or ")}`);
      return errors;
    }
  }

  if (typeof value === "string") {
    const charLength = Array.from(value).length;
    if (typeof schema.minLength === "number" && charLength < schema.minLength) {
      errors.push(`${instancePath}: shorter than minLength ${schema.minLength}`);
    }
    if (typeof schema.maxLength === "number" && charLength > schema.maxLength) {
      errors.push(`${instancePath}: longer than maxLength ${schema.maxLength}`);
    }
    if (typeof schema.pattern === "string" && !new RegExp(schema.pattern, "u").test(value)) {
      errors.push(`${instancePath}: does not match pattern ${schema.pattern}`);
    }
  }
  if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum) {
      errors.push(`${instancePath}: smaller than minimum ${schema.minimum}`);
    }
    if (typeof schema.maximum === "number" && value > schema.maximum) {
      errors.push(`${instancePath}: larger than maximum ${schema.maximum}`);
    }
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems) {
      errors.push(`${instancePath}: shorter than minItems ${schema.minItems}`);
    }
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) {
      errors.push(`${instancePath}: longer than maxItems ${schema.maxItems}`);
    }
    if (schema.uniqueItems === true) {
      const unique = value.every((entry, index) =>
        value.slice(index + 1).every((other) => !jsonEqual(entry, other))
      );
      if (!unique) {
        errors.push(`${instancePath}: items are not unique`);
      }
    }
    if (schema.items !== undefined) {
      const itemSchema = requireJsonSchema(schema.items, schemaPath);
      value.forEach((entry, index) => {
        errors.push(
          ...validate(catalog, entry, itemSchema, schemaPath, `${instancePath}[${index}]`)
        );
      });
    }
  }

  const object = asObject(value);
  if (object) {
    const keyCount = Object.keys(object).length;
    if (typeof schema.minProperties === "number" && keyCount < schema.minProperties) {
      errors.push(`${instancePath}: fewer than minProperties ${schema.minProperties}`);
    }
    if (typeof schema.maxProperties === "number" && keyCount > schema.maxProperties) {
      errors.push(`${instancePath}: more than maxProperties ${schema.maxProperties}`);
    }
    const required = Array.isArray(schema.required) ? schema.required : [];
    for (const key of required) {
      if (typeof key === "string" && !Object.hasOwn(object, key)) {
        errors.push(`${instancePath}: missing ${key}`);
      }
    }
    const properties = asObject(schema.properties) ?? {};
    for (const [key, entry] of Object.entries(object)) {
      if (Object.hasOwn(properties, key)) {
        errors.push(
          ...validate(
            catalog,
            entry,
            requireJsonSchema(properties[key], schemaPath),
            schemaPath,
            `${instancePath}.${key}`
          )
        );
      } else if (schema.additionalProperties === false) {
        errors.push(`${instancePath}: unknown property ${key}`);
      } else if (isJsonObject(schema.additionalProperties)) {
        errors.push(
          ...validate(
            catalog,
            entry,
            schema.additionalProperties,
            schemaPath,
            `${instancePath}.${key}`
          )
        );
      }
    }
  }

  return errors;
}

export function validateDocument(
  catalog: SchemaCatalog,
  value: unknown,
  relativePath: string
): Array<string> {
  const absolutePath = resolve(catalog.schemaRoot, relativePath);
  return validate(catalog, value, schemaAt(catalog, relativePath), absolutePath);
}

export function payloadDocumentPath(type: string): string {
  return `blocks/${type}.schema.json`;
}

export function validatePayload(
  catalog: SchemaCatalog,
  type: string,
  data: unknown
): Array<string> {
  return validateDocument(catalog, data, payloadDocumentPath(type));
}
