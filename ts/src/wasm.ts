import type { ReadingForm } from "./generated/types";

export type Cause = {
  readonly code: string;
  readonly pointer: string;
  readonly detail?: string;
};

export type Refusal = {
  readonly causes: ReadonlyArray<Cause>;
  readonly truncated: boolean;
};

export type CheckSuccess = {
  readonly ok: true;
  readonly stored: unknown;
  readonly current: unknown;
  readonly digest: string;
  readonly warnings: ReadonlyArray<Cause>;
};

export type CheckFailure = {
  readonly ok: false;
  readonly refusal: Refusal;
};

export type CheckResult = CheckSuccess | CheckFailure;

export type ReadSuccess = {
  readonly ok: true;
  readonly reading: ReadingForm;
  readonly warnings: ReadonlyArray<Cause>;
};

export type ReadResult = ReadSuccess | CheckFailure;

export type OpenSuccess = {
  readonly ok: true;
  /**
   * The editing form. Blocks the catalogue can't read keep their content and digest,
   * with their keys in the checker's order.
   */
  readonly current: unknown;
  /** Why this can't be saved yet. Pointers are into `current`. */
  readonly causes: ReadonlyArray<Cause>;
  /** Whether there are more causes than are listed. */
  readonly truncated: boolean;
  readonly warnings: ReadonlyArray<Cause>;
};

export type OpenResult = OpenSuccess | CheckFailure;

export type MarkdownSuccess = {
  readonly ok: true;
  readonly blocks: ReadonlyArray<unknown>;
  readonly reading: ReadingForm;
  readonly warnings: ReadonlyArray<Cause>;
};

export type MarkdownResult = MarkdownSuccess | CheckFailure;

export type GeneratedFiles = {
  readonly catalogueJson: string;
  readonly typesTs: string;
  readonly combinedSchema: string;
  readonly blockSchemas: Readonly<Record<string, string>>;
};

export type WasmSource = BufferSource | Response | URL | string;

/** Default location of the built Nightfire WASM binary inside the npm package. */
export const WASM_URL: URL = new URL("../../dist/nightfire.wasm", import.meta.url);

type WasmExports = {
  readonly memory: WebAssembly.Memory;
  readonly nf_alloc: (len: number) => number;
  readonly nf_dealloc: (ptr: number, len: number) => void;
  readonly nf_result_ptr: () => number;
  readonly nf_result_len: () => number;
  readonly nf_catalogue_load: (ptr: number, len: number) => number;
  readonly nf_catalogue_free: (handle: number) => void;
  readonly nf_check_document: (handle: number, ptr: number, len: number) => number;
  readonly nf_read_document: (handle: number, ptr: number, len: number) => number;
  readonly nf_open_document: (handle: number, ptr: number, len: number) => number;
  readonly nf_tidy_document: (handle: number, ptr: number, len: number) => number;
  readonly nf_check_field: (
    handle: number,
    fieldPtr: number,
    fieldLen: number,
    ptr: number,
    len: number
  ) => number;
  readonly nf_read_field: (
    handle: number,
    fieldPtr: number,
    fieldLen: number,
    ptr: number,
    len: number
  ) => number;
  readonly nf_open_field: (
    handle: number,
    fieldPtr: number,
    fieldLen: number,
    ptr: number,
    len: number
  ) => number;
  readonly nf_tidy_field: (
    handle: number,
    fieldPtr: number,
    fieldLen: number,
    ptr: number,
    len: number
  ) => number;
  readonly nf_parse_markdown: (handle: number, ptr: number, len: number) => number;
  readonly nf_generate: (handle: number) => number;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isFunction(value: unknown): value is (...args: Array<number>) => number {
  return typeof value === "function";
}

function requireFn(exports: WebAssembly.Exports, name: string): (...args: Array<number>) => number {
  const value = exports[name];
  if (!isFunction(value)) {
    throw new Error(`nightfire.wasm is missing function export "${name}"`);
  }
  return value;
}

function asWasmExports(exports: WebAssembly.Exports): WasmExports {
  const memory = exports.memory;
  if (!(memory instanceof WebAssembly.Memory)) {
    throw new Error('nightfire.wasm is missing WebAssembly.Memory export "memory"');
  }
  const nf_alloc = requireFn(exports, "nf_alloc");
  const nf_dealloc = requireFn(exports, "nf_dealloc");
  const nf_result_ptr = requireFn(exports, "nf_result_ptr");
  const nf_result_len = requireFn(exports, "nf_result_len");
  const nf_catalogue_load = requireFn(exports, "nf_catalogue_load");
  const nf_catalogue_free = requireFn(exports, "nf_catalogue_free");
  const nf_check_document = requireFn(exports, "nf_check_document");
  const nf_read_document = requireFn(exports, "nf_read_document");
  const nf_open_document = requireFn(exports, "nf_open_document");
  const nf_tidy_document = requireFn(exports, "nf_tidy_document");
  const nf_check_field = requireFn(exports, "nf_check_field");
  const nf_read_field = requireFn(exports, "nf_read_field");
  const nf_open_field = requireFn(exports, "nf_open_field");
  const nf_tidy_field = requireFn(exports, "nf_tidy_field");
  const nf_parse_markdown = requireFn(exports, "nf_parse_markdown");
  const nf_generate = requireFn(exports, "nf_generate");
  return {
    memory,
    nf_alloc: (len) => nf_alloc(len),
    nf_dealloc: (ptr, len) => {
      nf_dealloc(ptr, len);
    },
    nf_result_ptr: () => nf_result_ptr(),
    nf_result_len: () => nf_result_len(),
    nf_catalogue_load: (ptr, len) => nf_catalogue_load(ptr, len),
    nf_catalogue_free: (handle) => {
      nf_catalogue_free(handle);
    },
    nf_check_document: (handle, ptr, len) => nf_check_document(handle, ptr, len),
    nf_read_document: (handle, ptr, len) => nf_read_document(handle, ptr, len),
    nf_open_document: (handle, ptr, len) => nf_open_document(handle, ptr, len),
    nf_tidy_document: (handle, ptr, len) => nf_tidy_document(handle, ptr, len),
    nf_check_field: (handle, fieldPtr, fieldLen, ptr, len) =>
      nf_check_field(handle, fieldPtr, fieldLen, ptr, len),
    nf_read_field: (handle, fieldPtr, fieldLen, ptr, len) =>
      nf_read_field(handle, fieldPtr, fieldLen, ptr, len),
    nf_open_field: (handle, fieldPtr, fieldLen, ptr, len) =>
      nf_open_field(handle, fieldPtr, fieldLen, ptr, len),
    nf_tidy_field: (handle, fieldPtr, fieldLen, ptr, len) =>
      nf_tidy_field(handle, fieldPtr, fieldLen, ptr, len),
    nf_parse_markdown: (handle, ptr, len) => nf_parse_markdown(handle, ptr, len),
    nf_generate: (handle) => nf_generate(handle)
  };
}

function parseCauses(value: unknown): ReadonlyArray<Cause> {
  if (!Array.isArray(value)) {
    throw new Error("unexpected causes array from nightfire.wasm");
  }
  return value.map((entry): Cause => {
    if (!isRecord(entry) || typeof entry.code !== "string" || typeof entry.pointer !== "string") {
      throw new Error("unexpected cause object from nightfire.wasm");
    }
    return typeof entry.detail === "string"
      ? { code: entry.code, pointer: entry.pointer, detail: entry.detail }
      : { code: entry.code, pointer: entry.pointer };
  });
}

function parseRefusal(value: unknown): Refusal {
  if (!isRecord(value) || typeof value.truncated !== "boolean") {
    throw new Error("unexpected refusal object from nightfire.wasm");
  }
  return {
    causes: parseCauses(value.causes),
    truncated: value.truncated
  };
}

function parseReadingForm(value: unknown): ReadingForm {
  if (!isRecord(value) || value.read !== "nightfire.read@1" || !isRecord(value.fields)) {
    throw new Error("unexpected reading form from nightfire.wasm");
  }
  return {
    read: "nightfire.read@1",
    fields: value.fields,
    content: value.content
  };
}

function parseCheckResult(value: unknown): CheckResult {
  if (!isRecord(value) || typeof value.ok !== "boolean") {
    throw new Error("unexpected check response from nightfire.wasm");
  }
  if (!value.ok) {
    return { ok: false, refusal: parseRefusal(value.refusal) };
  }
  if (typeof value.digest !== "string") {
    throw new Error("unexpected check digest from nightfire.wasm");
  }
  return {
    ok: true,
    stored: value.stored,
    current: value.current,
    digest: value.digest,
    warnings: parseCauses(value.warnings)
  };
}

function parseReadResult(value: unknown): ReadResult {
  if (!isRecord(value) || typeof value.ok !== "boolean") {
    throw new Error("unexpected read response from nightfire.wasm");
  }
  if (!value.ok) {
    return { ok: false, refusal: parseRefusal(value.refusal) };
  }
  return {
    ok: true,
    reading: parseReadingForm(value.reading),
    warnings: parseCauses(value.warnings)
  };
}

function parseOpenResult(value: unknown): OpenResult {
  if (!isRecord(value) || typeof value.ok !== "boolean") {
    throw new Error("unexpected open response from nightfire.wasm");
  }
  if (!value.ok) {
    return { ok: false, refusal: parseRefusal(value.refusal) };
  }
  return {
    ok: true,
    current: value.current,
    causes: parseCauses(value.causes),
    truncated: value.truncated === true,
    warnings: parseCauses(value.warnings)
  };
}

function parseMarkdownResult(value: unknown): MarkdownResult {
  if (!isRecord(value) || typeof value.ok !== "boolean") {
    throw new Error("unexpected markdown response from nightfire.wasm");
  }
  if (!value.ok) {
    return { ok: false, refusal: parseRefusal(value.refusal) };
  }
  if (!Array.isArray(value.blocks)) {
    throw new Error("unexpected markdown blocks from nightfire.wasm");
  }
  return {
    ok: true,
    blocks: value.blocks,
    reading: parseReadingForm(value.reading),
    warnings: parseCauses(value.warnings)
  };
}

function parseGeneratedFiles(value: unknown): GeneratedFiles {
  if (
    !isRecord(value) ||
    value.ok !== true ||
    typeof value.catalogueJson !== "string" ||
    typeof value.typesTs !== "string" ||
    typeof value.combinedSchema !== "string" ||
    !isRecord(value.blockSchemas)
  ) {
    throw new Error("unexpected generate response from nightfire.wasm");
  }
  const blockSchemas: Record<string, string> = {};
  for (const [name, content] of Object.entries(value.blockSchemas)) {
    if (typeof content !== "string") {
      throw new Error(`unexpected generated schema content for ${name}`);
    }
    blockSchemas[name] = content;
  }
  return {
    catalogueJson: value.catalogueJson,
    typesTs: value.typesTs,
    combinedSchema: value.combinedSchema,
    blockSchemas
  };
}

function encodeRawJson(input: string | Uint8Array): Uint8Array {
  return input instanceof Uint8Array ? input : encoder.encode(input);
}

function encodeFieldSpec(field: string | Record<string, unknown>): Uint8Array {
  return encoder.encode(typeof field === "string" ? field : JSON.stringify(field));
}

function encodeJsonValue(value: unknown): Uint8Array {
  return encoder.encode(JSON.stringify(value));
}

class WasmBridge {
  readonly exports: WasmExports;

  constructor(exports: WasmExports) {
    this.exports = exports;
  }

  withBytes<T>(bytes: Uint8Array, fn: (ptr: number, len: number) => T): T {
    const len = bytes.byteLength;
    const ptr = this.exports.nf_alloc(len);
    if (len > 0 && ptr === 0) {
      throw new Error(`nightfire.wasm failed to allocate ${len} bytes`);
    }
    try {
      if (len > 0) {
        new Uint8Array(this.exports.memory.buffer, ptr, len).set(bytes);
      }
      return fn(ptr, len);
    } finally {
      this.exports.nf_dealloc(ptr, len);
    }
  }

  readResult(): unknown {
    const ptr = this.exports.nf_result_ptr();
    const len = this.exports.nf_result_len();
    const slice = new Uint8Array(this.exports.memory.buffer, ptr, len);
    return JSON.parse(decoder.decode(slice)) as unknown;
  }

  unwrapResult(status: number): unknown {
    const parsed = this.readResult();
    if (status !== 0) {
      const message =
        isRecord(parsed) && typeof parsed.error === "string"
          ? parsed.error
          : "nightfire.wasm call failed";
      throw new Error(message);
    }
    return parsed;
  }
}

/** One loaded catalogue inside a [`NightfireWasm`] instance. */
export class NightfireCatalogue {
  readonly #bridge: WasmBridge;
  readonly #handle: number;
  #disposed = false;

  constructor(bridge: WasmBridge, handle: number) {
    this.#bridge = bridge;
    this.#handle = handle;
  }

  #assertLive(): void {
    if (this.#disposed) {
      throw new Error("NightfireCatalogue has been disposed");
    }
  }

  /** Checks a stored document JSON value against this catalogue. */
  checkDocument(content: unknown): CheckResult {
    return this.checkDocumentBytes(encodeJsonValue(content));
  }

  /** Checks raw stored document JSON bytes against this catalogue. */
  checkDocumentBytes(json: string | Uint8Array): CheckResult {
    this.#assertLive();
    const bytes = encodeRawJson(json);
    const status = this.#bridge.withBytes(bytes, (ptr, len) =>
      this.#bridge.exports.nf_check_document(this.#handle, ptr, len)
    );
    return parseCheckResult(this.#bridge.unwrapResult(status));
  }

  /** Checks a stored document value and returns its reading form. */
  readDocument(content: unknown): ReadResult {
    return this.readDocumentBytes(encodeJsonValue(content));
  }

  /** Checks raw stored document JSON bytes and returns its reading form. */
  readDocumentBytes(json: string | Uint8Array): ReadResult {
    this.#assertLive();
    const bytes = encodeRawJson(json);
    const status = this.#bridge.withBytes(bytes, (ptr, len) =>
      this.#bridge.exports.nf_read_document(this.#handle, ptr, len)
    );
    return parseReadResult(this.#bridge.unwrapResult(status));
  }

  /**
   * Opens a stored document for an editor, with what is wrong in it. Refuses only
   * when there is nothing to open. `catalogue.json` holds current versions, so an
   * older block opens as one that can't be read: open it on the server instead.
   */
  openDocument(content: unknown): OpenResult {
    this.#assertLive();
    const status = this.#bridge.withBytes(encodeJsonValue(content), (ptr, len) =>
      this.#bridge.exports.nf_open_document(this.#handle, ptr, len)
    );
    return parseOpenResult(this.#bridge.unwrapResult(status));
  }

  /** Tidies a document value into canonical form without changing block versions. */
  tidyDocument(content: unknown): unknown {
    this.#assertLive();
    const bytes = encodeJsonValue(content);
    const status = this.#bridge.withBytes(bytes, (ptr, len) =>
      this.#bridge.exports.nf_tidy_document(this.#handle, ptr, len)
    );
    const parsed = this.#bridge.unwrapResult(status);
    if (!isRecord(parsed) || parsed.ok !== true) {
      throw new Error("unexpected tidy response from nightfire.wasm");
    }
    return parsed.value;
  }

  /** Checks a standalone host field value against a named field in `catalogue.json` or an inline declaration. */
  checkField(field: string | Record<string, unknown>, content: unknown): CheckResult {
    return this.checkFieldBytes(field, encodeJsonValue(content));
  }

  /** Checks raw JSON bytes for a standalone host field. */
  checkFieldBytes(field: string | Record<string, unknown>, json: string | Uint8Array): CheckResult {
    this.#assertLive();
    const fieldBytes = encodeFieldSpec(field);
    const contentBytes = encodeRawJson(json);
    const status = this.#bridge.withBytes(fieldBytes, (fPtr, fLen) =>
      this.#bridge.withBytes(contentBytes, (cPtr, cLen) =>
        this.#bridge.exports.nf_check_field(this.#handle, fPtr, fLen, cPtr, cLen)
      )
    );
    return parseCheckResult(this.#bridge.unwrapResult(status));
  }

  /** Checks a standalone host field value and returns its reading form. */
  readField(field: string | Record<string, unknown>, content: unknown): ReadResult {
    return this.readFieldBytes(field, encodeJsonValue(content));
  }

  /** Checks raw JSON bytes for a standalone host field and returns its reading form. */
  readFieldBytes(field: string | Record<string, unknown>, json: string | Uint8Array): ReadResult {
    this.#assertLive();
    const fieldBytes = encodeFieldSpec(field);
    const contentBytes = encodeRawJson(json);
    const status = this.#bridge.withBytes(fieldBytes, (fPtr, fLen) =>
      this.#bridge.withBytes(contentBytes, (cPtr, cLen) =>
        this.#bridge.exports.nf_read_field(this.#handle, fPtr, fLen, cPtr, cLen)
      )
    );
    return parseReadResult(this.#bridge.unwrapResult(status));
  }

  /** Opens a standalone host field value the same way as `openDocument`. */
  openField(field: string | Record<string, unknown>, content: unknown): OpenResult {
    this.#assertLive();
    const status = this.#bridge.withBytes(encodeFieldSpec(field), (fPtr, fLen) =>
      this.#bridge.withBytes(encodeJsonValue(content), (cPtr, cLen) =>
        this.#bridge.exports.nf_open_field(this.#handle, fPtr, fLen, cPtr, cLen)
      )
    );
    return parseOpenResult(this.#bridge.unwrapResult(status));
  }

  /** Tidies a standalone host field value into canonical form. */
  tidyField(field: string | Record<string, unknown>, content: unknown): unknown {
    this.#assertLive();
    const fieldBytes = encodeFieldSpec(field);
    const contentBytes = encodeJsonValue(content);
    const status = this.#bridge.withBytes(fieldBytes, (fPtr, fLen) =>
      this.#bridge.withBytes(contentBytes, (cPtr, cLen) =>
        this.#bridge.exports.nf_tidy_field(this.#handle, fPtr, fLen, cPtr, cLen)
      )
    );
    const parsed = this.#bridge.unwrapResult(status);
    if (!isRecord(parsed) || parsed.ok !== true) {
      throw new Error("unexpected tidy response from nightfire.wasm");
    }
    return parsed.value;
  }

  /** Parses raw Nightfire Markdown source into blocks and a reading form. */
  parseMarkdown(source: string): MarkdownResult {
    this.#assertLive();
    const bytes = encoder.encode(source);
    const status = this.#bridge.withBytes(bytes, (ptr, len) =>
      this.#bridge.exports.nf_parse_markdown(this.#handle, ptr, len)
    );
    return parseMarkdownResult(this.#bridge.unwrapResult(status));
  }

  /** Generates `catalogue.json`, TypeScript types, and JSON Schemas for this catalogue. */
  generate(): GeneratedFiles {
    this.#assertLive();
    const status = this.#bridge.exports.nf_generate(this.#handle);
    return parseGeneratedFiles(this.#bridge.unwrapResult(status));
  }

  /** Frees this catalogue handle inside WASM memory. The starter handle is never freed. */
  dispose(): void {
    if (this.#disposed || this.#handle === 0) {
      return;
    }
    this.#disposed = true;
    this.#bridge.exports.nf_catalogue_free(this.#handle);
  }
}

/** Instantiated Nightfire WASM runtime for editors. */
export class NightfireWasm {
  readonly #bridge: WasmBridge;
  /** Built-in starter catalogue, ready without loading a `catalogue.json`. */
  readonly starter: NightfireCatalogue;
  /** Size of the loaded WASM module in bytes. */
  readonly byteLength: number;
  /** Elapsed time in milliseconds to fetch and instantiate the WASM module. */
  readonly loadTimeMs: number;

  constructor(exports: WasmExports, byteLength: number, loadTimeMs: number) {
    this.#bridge = new WasmBridge(exports);
    this.starter = new NightfireCatalogue(this.#bridge, 0);
    this.byteLength = byteLength;
    this.loadTimeMs = loadTimeMs;
  }

  /** Loads a product's `catalogue.json` on top of the built-in starter blocks. */
  loadCatalogue(catalogueJson: string | Uint8Array | Record<string, unknown>): NightfireCatalogue {
    const bytes =
      typeof catalogueJson === "string" || catalogueJson instanceof Uint8Array
        ? encodeRawJson(catalogueJson)
        : encodeJsonValue(catalogueJson);
    const handle = this.#bridge.withBytes(bytes, (ptr, len) =>
      this.#bridge.exports.nf_catalogue_load(ptr, len)
    );
    if (handle === 0) {
      const parsed = this.#bridge.readResult();
      const message =
        isRecord(parsed) && typeof parsed.error === "string"
          ? parsed.error
          : "failed to load catalogue.json";
      throw new Error(message);
    }
    return new NightfireCatalogue(this.#bridge, handle);
  }

  /** Parses raw Nightfire Markdown source against the starter catalogue. */
  parseMarkdown(source: string): MarkdownResult {
    return this.starter.parseMarkdown(source);
  }
}

async function resolveWasmBytes(source: WasmSource): Promise<ArrayBuffer> {
  if (source instanceof ArrayBuffer) {
    return source;
  }
  if (ArrayBuffer.isView(source)) {
    const copy = new Uint8Array(source.byteLength);
    copy.set(new Uint8Array(source.buffer, source.byteOffset, source.byteLength));
    return copy.buffer;
  }
  const response = source instanceof Response ? source : await fetch(source);
  if (!response.ok) {
    throw new Error(`failed to fetch nightfire.wasm: ${response.status} ${response.statusText}`);
  }
  return response.arrayBuffer();
}

/**
 * Loads and instantiates the Nightfire WASM runtime.
 *
 * Editors call this once on demand. Learner-facing pages must not import this module.
 */
export async function loadNightfireWasm(source: WasmSource = WASM_URL): Promise<NightfireWasm> {
  const started = performance.now();
  const bytes = await resolveWasmBytes(source);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const loadTimeMs = performance.now() - started;
  return new NightfireWasm(asWasmExports(instance.exports), bytes.byteLength, loadTimeMs);
}
