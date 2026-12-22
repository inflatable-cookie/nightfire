# nightfire

One nested, versioned format for structured content. A product declares its own
blocks and documents, and Nightfire checks, upgrades and walks them at every depth.

[Content format](https://github.com/inflatable-cookie/nightfire/blob/main/docs/knowledge/domain/content-format.md)
defines what is stored.
[Format interfaces](https://github.com/inflatable-cookie/nightfire/blob/main/docs/knowledge/contracts/format-interfaces.md)
defines this API.

```rust
use nightfire::{
    block, children, choice, document, optional, parts, plain, required, Catalogue, Item, FLOW,
};

let tip = block("acme.tip")
    .group(FLOW)
    .version(1, [required("text", plain().max(2_000))])
    .version(2, [
        required("tone", choice(["note", "warning"])),
        required("body", children(FLOW)),
    ])
    .upgrade(1, |mut tip| {
        let text = tip.take("text")?;
        tip.set("tone", "note");
        tip.set("body", [text]);
        Ok(tip)
    });
let steps = block("acme.steps").group(FLOW).version(1, [required(
    "steps",
    parts([optional("title", plain()), required("body", children(FLOW))]),
)]);

let catalogue = Catalogue::starter()
    .add(tip)
    .add(steps)
    .document(document("acme.lesson").version(1, [required("body", children(FLOW))]))
    .build()?;

let stored = br#"{ "schema": "acme.lesson@1", "body": [
    { "type": "acme.steps@1", "steps": [{ "body": [
        "Look at this",
        { "type": "acme.tip@1", "text": "Nested" },
        { "type": "image@1", "media": "0190f3aa", "alt": "A chart" }] }] }] }"#;

let checked = catalogue.check_bytes(stored)?;
let digest = checked.digest("acme.lesson")?;       // the stored form
let reading = checked.read();                     // renderer input
let cache_key = checked.cache_key("build-12")?;
let editing = checked.current();                   // every block at its current version
for visit in checked.walk() {
    if let Item::Media { id, role } = visit.item {
        println!("{id} is used as {role} at {}", visit.locator());
    }
}
# assert_eq!(reading["read"], "nightfire.read@1");
# assert!(cache_key.starts_with("nightfire.read-sha256:"));
# assert_eq!(editing["body"][0]["steps"][0]["body"][1]["type"], "acme.tip@2");
# assert!(digest.starts_with("acme.lesson-sha256:"));
# Ok::<(), Box<dyn std::error::Error>>(())
```

- **Refusals** list up to 64 causes, each with a code, a JSON Pointer and what to write
  instead. Nothing is dropped, retyped or repaired.
- **`tidy`** writes content in its one canonical form, for editors and importers.
- **`field`** and `check_field` do the same for one field a host stores on its own.
- **Upgrades** get the blocks inside a block sealed. A step can move or wrap them, and
  is refused if it drops, repeats or replaces one.

## Dependencies

- `nightfire-json`: strict admission, canonical bytes, digests and refusals. It is
  re-exported.
- `serde_json`: the value type content is held in.
- `serde`: serializing a refusal's codes.

- `pulldown-cmark` 0.13.6: offset events for CommonMark and GFM tables and
  strikethrough. Nightfire checks the dialect and builds content from those events.

MIT licensed.
