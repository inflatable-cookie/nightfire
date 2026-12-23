//! WebAssembly editor runtime for Nightfire content format 1.0.
//!
//! Exposes a minimal linear-memory C ABI over UTF-8 JSON so the npm package
//! ships one self-contained `.wasm` binary with no generated JS glue or extra
//! crate dependencies.

use std::{
    alloc::{alloc, dealloc, Layout},
    cell::RefCell,
    collections::BTreeMap,
    slice,
    sync::OnceLock,
};

use nightfire::{
    field, markdown, Catalogue, Checked, Generator, HostFieldData, LoadedCatalogue, Opened,
    ReadyField, Refusal,
};
use serde_json::{json, Value};

struct Runtime {
    starter: LoadedCatalogue,
    catalogues: Vec<Option<LoadedCatalogue>>,
    result: Vec<u8>,
}

impl Runtime {
    fn new() -> Self {
        let catalogue = Catalogue::starter()
            .build()
            .expect("starter catalogue always builds");
        Self {
            starter: LoadedCatalogue {
                catalogue,
                fields: BTreeMap::new(),
            },
            catalogues: Vec::new(),
            result: Vec::new(),
        }
    }

    fn get(&self, handle: u32) -> Result<&LoadedCatalogue, String> {
        if handle == 0 {
            return Ok(&self.starter);
        }
        let index = usize::try_from(handle - 1).map_err(|_| "invalid catalogue handle")?;
        self.catalogues
            .get(index)
            .and_then(Option::as_ref)
            .ok_or_else(|| format!("unknown catalogue handle {handle}"))
    }

    fn load(&mut self, bytes: &[u8]) -> Result<u32, String> {
        let loaded = Catalogue::from_json(bytes).map_err(|error| error.to_string())?;
        if let Some((index, slot)) = self
            .catalogues
            .iter_mut()
            .enumerate()
            .find(|(_, slot)| slot.is_none())
        {
            *slot = Some(loaded);
            return u32::try_from(index + 1).map_err(|_| "catalogue table overflow".to_owned());
        }
        self.catalogues.push(Some(loaded));
        u32::try_from(self.catalogues.len()).map_err(|_| "catalogue table overflow".to_owned())
    }

    fn free(&mut self, handle: u32) {
        if handle == 0 {
            return;
        }
        if let Ok(index) = usize::try_from(handle - 1) {
            if let Some(slot) = self.catalogues.get_mut(index) {
                *slot = None;
            }
        }
    }

    fn store_json(&mut self, value: &Value) {
        self.result = serde_json::to_vec(value).expect("JSON value serializes");
    }
}

thread_local! {
    static RUNTIME: RefCell<Runtime> = RefCell::new(Runtime::new());
}

fn starter_markdown_field() -> &'static ReadyField {
    static FIELD: OnceLock<ReadyField> = OnceLock::new();
    FIELD.get_or_init(|| {
        let catalogue = Catalogue::starter()
            .build()
            .expect("starter catalogue always builds");
        catalogue
            .field(field(markdown().min(0)))
            .expect("markdown host field is always valid")
    })
}

fn resolve_field(loaded: &LoadedCatalogue, spec: &str) -> Result<ReadyField, String> {
    if let Some(ready) = loaded.fields.get(spec) {
        return Ok(ready.clone());
    }
    if spec.trim_start().starts_with('{') {
        let data: HostFieldData =
            serde_json::from_str(spec).map_err(|error| format!("invalid field JSON: {error}"))?;
        let mut temp = loaded.catalogue.to_data();
        temp.fields.insert("_inline".to_owned(), data);
        let built = Catalogue::from_data(&temp).map_err(|error| error.to_string())?;
        return built
            .fields
            .get("_inline")
            .cloned()
            .ok_or_else(|| "inline field missing after load".to_owned());
    }
    Err(format!("unknown host field {spec:?}"))
}

fn ok_check(checked: &Checked<'_>) -> Result<Value, String> {
    let digest = checked.digest("").map_err(|error| error.to_string())?;
    Ok(json!({
        "ok": true,
        "stored": checked.stored(),
        "current": checked.current(),
        "digest": digest,
        "warnings": checked.warnings(),
    }))
}

fn ok_read(checked: &Checked<'_>) -> Value {
    json!({
        "ok": true,
        "reading": checked.read(),
        "warnings": checked.warnings(),
    })
}

fn ok_open(opened: &Opened) -> Value {
    let refusal = opened.refusal();
    json!({
        "ok": true,
        "current": opened.current(),
        "causes": refusal.map_or(&[][..], |refusal| &refusal.causes),
        "truncated": refusal.is_some_and(|refusal| refusal.truncated),
        "warnings": opened.warnings(),
    })
}

fn refused(refusal: &Refusal) -> Value {
    json!({
        "ok": false,
        "refusal": refusal,
    })
}

fn write_outcome(rt: &mut Runtime, outcome: Result<Value, String>) -> u32 {
    match outcome {
        Ok(value) => {
            rt.store_json(&value);
            0
        }
        Err(message) => {
            rt.store_json(&json!({ "error": message }));
            1
        }
    }
}

/// Allocates `len` bytes in WASM linear memory (1-byte aligned).
#[no_mangle]
pub extern "C" fn nf_alloc(len: usize) -> *mut u8 {
    if len == 0 {
        return std::ptr::dangling_mut();
    }
    let Ok(layout) = Layout::from_size_align(len, 1) else {
        return std::ptr::null_mut();
    };
    // SAFETY: `len > 0` and alignment is 1, so `layout` is valid.
    unsafe { alloc(layout) }
}

/// Frees `len` bytes previously allocated with [`nf_alloc`].
///
/// # Safety
///
/// `ptr` must have been returned by [`nf_alloc`] with the same `len`.
#[no_mangle]
pub unsafe extern "C" fn nf_dealloc(ptr: *mut u8, len: usize) {
    if len == 0 || ptr.is_null() {
        return;
    }
    if let Ok(layout) = Layout::from_size_align(len, 1) {
        // SAFETY: caller upholds that `ptr` came from `nf_alloc(len)`.
        unsafe { dealloc(ptr, layout) };
    }
}

/// Pointer to the UTF-8 JSON bytes written by the last call.
#[no_mangle]
pub extern "C" fn nf_result_ptr() -> *const u8 {
    RUNTIME.with(|rt| rt.borrow().result.as_ptr())
}

/// Byte length of the UTF-8 JSON bytes written by the last call.
#[no_mangle]
pub extern "C" fn nf_result_len() -> usize {
    RUNTIME.with(|rt| rt.borrow().result.len())
}

/// Safety helper to borrow a caller-provided WASM byte slice.
unsafe fn input_bytes<'a>(ptr: *const u8, len: usize) -> &'a [u8] {
    if len == 0 {
        &[]
    } else {
        // SAFETY: caller passes a valid buffer allocated via `nf_alloc`.
        unsafe { slice::from_raw_parts(ptr, len) }
    }
}

/// Loads a `catalogue.json` into a new catalogue handle (`>= 1`).
/// Returns `0` on error and writes `{"error": "..."}` to the result buffer.
///
/// # Safety
///
/// `ptr..ptr+len` must be a valid readable byte slice.
#[no_mangle]
pub unsafe extern "C" fn nf_catalogue_load(ptr: *const u8, len: usize) -> u32 {
    let bytes = unsafe { input_bytes(ptr, len) };
    RUNTIME.with(|rt| {
        let mut rt = rt.borrow_mut();
        match rt.load(bytes) {
            Ok(handle) => {
                rt.store_json(&json!({ "handle": handle }));
                handle
            }
            Err(message) => {
                rt.store_json(&json!({ "error": message }));
                0
            }
        }
    })
}

/// Frees a catalogue handle previously returned by [`nf_catalogue_load`].
#[no_mangle]
pub extern "C" fn nf_catalogue_free(handle: u32) {
    RUNTIME.with(|rt| rt.borrow_mut().free(handle));
}

/// Checks a stored document JSON against `handle`.
///
/// # Safety
///
/// `ptr..ptr+len` must be a valid readable byte slice.
#[no_mangle]
pub unsafe extern "C" fn nf_check_document(handle: u32, ptr: *const u8, len: usize) -> u32 {
    let bytes = unsafe { input_bytes(ptr, len) };
    RUNTIME.with(|rt| {
        let mut rt = rt.borrow_mut();
        let outcome = rt
            .get(handle)
            .and_then(|loaded| match loaded.catalogue.check_bytes(bytes) {
                Ok(checked) => ok_check(&checked),
                Err(refusal) => Ok(refused(&refusal)),
            });
        write_outcome(&mut rt, outcome)
    })
}

/// Checks a stored document and produces its reading form.
///
/// # Safety
///
/// `ptr..ptr+len` must be a valid readable byte slice.
#[no_mangle]
pub unsafe extern "C" fn nf_read_document(handle: u32, ptr: *const u8, len: usize) -> u32 {
    let bytes = unsafe { input_bytes(ptr, len) };
    RUNTIME.with(|rt| {
        let mut rt = rt.borrow_mut();
        let outcome = rt
            .get(handle)
            .map(|loaded| match loaded.catalogue.check_bytes(bytes) {
                Ok(checked) => ok_read(&checked),
                Err(refusal) => refused(&refusal),
            });
        write_outcome(&mut rt, outcome)
    })
}

/// Opens a stored document for editing, with what is wrong in it.
///
/// # Safety
///
/// `ptr..ptr+len` must be a valid readable byte slice.
#[no_mangle]
pub unsafe extern "C" fn nf_open_document(handle: u32, ptr: *const u8, len: usize) -> u32 {
    let bytes = unsafe { input_bytes(ptr, len) };
    RUNTIME.with(|rt| {
        let mut rt = rt.borrow_mut();
        let outcome = rt
            .get(handle)
            .map(|loaded| match loaded.catalogue.open(bytes) {
                Ok(opened) => ok_open(&opened),
                Err(refusal) => refused(&refusal),
            });
        write_outcome(&mut rt, outcome)
    })
}

/// Tidies a document JSON into canonical form.
///
/// # Safety
///
/// `ptr..ptr+len` must be a valid readable byte slice.
#[no_mangle]
pub unsafe extern "C" fn nf_tidy_document(handle: u32, ptr: *const u8, len: usize) -> u32 {
    let bytes = unsafe { input_bytes(ptr, len) };
    RUNTIME.with(|rt| {
        let mut rt = rt.borrow_mut();
        let outcome = rt.get(handle).and_then(|loaded| {
            let value: Value =
                serde_json::from_slice(bytes).map_err(|error| format!("invalid JSON: {error}"))?;
            Ok(json!({ "ok": true, "value": loaded.catalogue.tidy(value) }))
        });
        write_outcome(&mut rt, outcome)
    })
}

/// Checks a standalone host field value against a named field in `catalogue.json`
/// or an inline `HostFieldData` JSON declaration.
///
/// # Safety
///
/// Both slices must be valid readable byte slices.
#[no_mangle]
pub unsafe extern "C" fn nf_check_field(
    handle: u32,
    field_ptr: *const u8,
    field_len: usize,
    ptr: *const u8,
    len: usize,
) -> u32 {
    let field_bytes = unsafe { input_bytes(field_ptr, field_len) };
    let bytes = unsafe { input_bytes(ptr, len) };
    RUNTIME.with(|rt| {
        let mut rt = rt.borrow_mut();
        let outcome = std::str::from_utf8(field_bytes)
            .map_err(|error| format!("invalid UTF-8 field name: {error}"))
            .and_then(|spec| {
                let loaded = rt.get(handle)?;
                let ready = resolve_field(loaded, spec)?;
                match loaded.catalogue.check_field(&ready, bytes) {
                    Ok(checked) => ok_check(&checked),
                    Err(refusal) => Ok(refused(&refusal)),
                }
            });
        write_outcome(&mut rt, outcome)
    })
}

/// Checks a standalone host field value and produces its reading form.
///
/// # Safety
///
/// Both slices must be valid readable byte slices.
#[no_mangle]
pub unsafe extern "C" fn nf_read_field(
    handle: u32,
    field_ptr: *const u8,
    field_len: usize,
    ptr: *const u8,
    len: usize,
) -> u32 {
    let field_bytes = unsafe { input_bytes(field_ptr, field_len) };
    let bytes = unsafe { input_bytes(ptr, len) };
    RUNTIME.with(|rt| {
        let mut rt = rt.borrow_mut();
        let outcome = std::str::from_utf8(field_bytes)
            .map_err(|error| format!("invalid UTF-8 field name: {error}"))
            .and_then(|spec| {
                let loaded = rt.get(handle)?;
                let ready = resolve_field(loaded, spec)?;
                Ok(match loaded.catalogue.check_field(&ready, bytes) {
                    Ok(checked) => ok_read(&checked),
                    Err(refusal) => refused(&refusal),
                })
            });
        write_outcome(&mut rt, outcome)
    })
}

/// Opens a standalone host field value for editing, with what is wrong in it.
///
/// # Safety
///
/// Both slices must be valid readable byte slices.
#[no_mangle]
pub unsafe extern "C" fn nf_open_field(
    handle: u32,
    field_ptr: *const u8,
    field_len: usize,
    ptr: *const u8,
    len: usize,
) -> u32 {
    let field_bytes = unsafe { input_bytes(field_ptr, field_len) };
    let bytes = unsafe { input_bytes(ptr, len) };
    RUNTIME.with(|rt| {
        let mut rt = rt.borrow_mut();
        let outcome = std::str::from_utf8(field_bytes)
            .map_err(|error| format!("invalid UTF-8 field name: {error}"))
            .and_then(|spec| {
                let loaded = rt.get(handle)?;
                let ready = resolve_field(loaded, spec)?;
                Ok(match loaded.catalogue.open_field(&ready, bytes) {
                    Ok(opened) => ok_open(&opened),
                    Err(refusal) => refused(&refusal),
                })
            });
        write_outcome(&mut rt, outcome)
    })
}

/// Tidies a standalone host field value into canonical form.
///
/// # Safety
///
/// Both slices must be valid readable byte slices.
#[no_mangle]
pub unsafe extern "C" fn nf_tidy_field(
    handle: u32,
    field_ptr: *const u8,
    field_len: usize,
    ptr: *const u8,
    len: usize,
) -> u32 {
    let field_bytes = unsafe { input_bytes(field_ptr, field_len) };
    let bytes = unsafe { input_bytes(ptr, len) };
    RUNTIME.with(|rt| {
        let mut rt = rt.borrow_mut();
        let outcome = std::str::from_utf8(field_bytes)
            .map_err(|error| format!("invalid UTF-8 field name: {error}"))
            .and_then(|spec| {
                let loaded = rt.get(handle)?;
                let ready = resolve_field(loaded, spec)?;
                let value: Value = serde_json::from_slice(bytes)
                    .map_err(|error| format!("invalid JSON: {error}"))?;
                Ok(json!({ "ok": true, "value": loaded.catalogue.tidy_field(&ready, value) }))
            });
        write_outcome(&mut rt, outcome)
    })
}

/// Parses a raw Nightfire Markdown string into blocks and its reading form.
///
/// # Safety
///
/// `ptr..ptr+len` must be a valid readable byte slice.
#[no_mangle]
pub unsafe extern "C" fn nf_parse_markdown(handle: u32, ptr: *const u8, len: usize) -> u32 {
    let bytes = unsafe { input_bytes(ptr, len) };
    RUNTIME.with(|rt| {
        let mut rt = rt.borrow_mut();
        let outcome = std::str::from_utf8(bytes)
            .map_err(|error| format!("invalid UTF-8 markdown: {error}"))
            .and_then(|source| {
                let loaded = rt.get(handle)?;
                let encoded = serde_json::to_vec(source).expect("string serializes");
                let ready = if handle == 0 {
                    starter_markdown_field().clone()
                } else {
                    loaded
                        .catalogue
                        .field(field(markdown().min(0)))
                        .map_err(|error| error.to_string())?
                };
                Ok(match loaded.catalogue.check_field(&ready, &encoded) {
                    Ok(checked) => {
                        let reading = checked.read();
                        let blocks = reading["content"].clone();
                        json!({
                            "ok": true,
                            "blocks": blocks,
                            "reading": reading,
                            "warnings": checked.warnings(),
                        })
                    }
                    Err(refusal) => refused(&refusal),
                })
            });
        write_outcome(&mut rt, outcome)
    })
}

/// Generates `catalogue.json`, TypeScript types, and JSON Schemas for `handle`.
#[no_mangle]
pub extern "C" fn nf_generate(handle: u32) -> u32 {
    RUNTIME.with(|rt| {
        let mut rt = rt.borrow_mut();
        let outcome = rt.get(handle).map(|loaded| {
            let mut generator = Generator::new(&loaded.catalogue);
            for (name, field) in &loaded.fields {
                generator = generator.field(name.clone(), field.clone());
            }
            let generated = generator.generate();
            json!({
                "ok": true,
                "catalogueJson": generated.catalogue_json,
                "typesTs": generated.types_ts,
                "combinedSchema": generated.combined_schema,
                "blockSchemas": generated.block_schemas,
            })
        });
        write_outcome(&mut rt, outcome)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn last_json() -> Value {
        let bytes = RUNTIME.with(|rt| rt.borrow().result.clone());
        serde_json::from_slice(&bytes).expect("result is valid JSON")
    }

    #[test]
    fn parses_markdown_through_starter_handle() {
        let md = b"# Hello\n\nSome **bold** text.";
        let status = unsafe { nf_parse_markdown(0, md.as_ptr(), md.len()) };
        assert_eq!(status, 0);
        let result = last_json();
        assert_eq!(result["ok"], true);
        assert_eq!(result["blocks"][0]["type"], "heading@1");
        assert_eq!(result["blocks"][1]["type"], "paragraph@1");
    }

    #[test]
    fn loads_catalogue_and_checks_document() {
        let cat = json!({
            "format": "nightfire.catalogue@1",
            "blocks": {},
            "documents": {
                "demo.page": {
                    "version": 1,
                    "fields": [
                        {
                            "name": "body",
                            "required": true,
                            "kind": { "kind": "children", "accepts": ["flow"], "min": 1, "max": 1024 }
                        }
                    ]
                }
            }
        });
        let cat_bytes = serde_json::to_vec(&cat).unwrap();
        let handle = unsafe { nf_catalogue_load(cat_bytes.as_ptr(), cat_bytes.len()) };
        assert!(handle >= 1);

        let doc = br#"{"schema":"demo.page@1","body":["Hello"]}"#;
        let status = unsafe { nf_check_document(handle, doc.as_ptr(), doc.len()) };
        assert_eq!(status, 0);
        let result = last_json();
        assert_eq!(result["ok"], true);
        assert!(result["digest"].as_str().unwrap().starts_with("sha256:"));

        nf_catalogue_free(handle);
    }
}
