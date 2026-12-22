//! Proves `catalogue.json` export/import and TypeScript/JSON Schema generation.

mod support;

use nightfire::{Catalogue, CatalogueData, Generator, CATALOGUE_FORMAT};
use serde_json::Value;

#[test]
fn starter_catalogue_round_trips_through_data_and_generates_all_artifacts() {
    let starter = Catalogue::starter().build().expect("starter builds");
    let generated = starter.generate();

    let data: CatalogueData =
        serde_json::from_str(&generated.catalogue_json).expect("catalogue.json parses");
    assert_eq!(data.format, CATALOGUE_FORMAT);
    assert_eq!(data.blocks.len(), 12);
    assert!(data.documents.is_empty());

    // Short parts are named in catalogue.json.
    let list = &data.blocks["list"];
    assert!(
        serde_json::to_string(list)
            .unwrap()
            .contains("\"short\":\"body\""),
        "list items short field must be recorded in catalogue.json"
    );

    // Round-trip through Catalogue::from_json keeps all starter rules.
    let reloaded = Catalogue::from_json(generated.catalogue_json.as_bytes())
        .expect("starter catalogue.json loads");
    assert_eq!(reloaded.catalogue.to_data(), data);

    // TypeScript types cover stored and reading forms, including short parts and markdown.
    assert!(generated
        .types_ts
        .contains("export type StoredMarkdownBlock = {"));
    assert!(generated
        .types_ts
        .contains("export type ReadMarkdownBlock = {"));
    assert!(generated.types_ts.contains("ReadonlyArray<string | {"));

    // One JSON Schema per starter block plus combined schema.
    assert_eq!(generated.block_schemas.len(), 12);
    let combined: Value =
        serde_json::from_str(&generated.combined_schema).expect("combined schema parses");
    assert_eq!(
        combined["$schema"],
        "https://json-schema.org/draft/2020-12/schema"
    );

    // Short part schema is a oneOf: non-empty string or object with `not` rejecting short form.
    let list_items = &combined["$defs"]["block:list"]["properties"]["items"]["items"];
    let branches = list_items["oneOf"]
        .as_array()
        .expect("short part uses oneOf");
    assert_eq!(branches.len(), 2);
    assert_eq!(branches[0]["$ref"], "#/$defs/plain_non_empty");
    assert!(branches[1]["not"].is_object());
}

#[test]
fn demo_catalogue_round_trips_current_declarations_and_host_fields() {
    let catalogue = support::catalogue();
    let mut generator = Generator::new(&catalogue);
    for name in [
        "demo.answer",
        "demo.words",
        "demo.note",
        "demo.pair",
        "demo.name",
        "demo.markdown",
    ] {
        generator = generator.field(name, support::host_field(&catalogue, name));
    }
    let generated = generator.generate();
    let loaded = Catalogue::from_json(generated.catalogue_json.as_bytes())
        .expect("demo catalogue.json loads");
    assert_eq!(loaded.fields.len(), 6);

    // Starter rules stay active when loading a product catalogue.json.
    let uneven_table = br#"{"schema":"demo.lesson@1","body":[{"type":"table@1","rows":[{"cells":["A","B"]},{"cells":["C"]}]}]}"#;
    let refusal = loaded
        .catalogue
        .check_bytes(uneven_table)
        .expect_err("uneven table must still be refused after loading catalogue.json");
    assert_eq!(
        serde_json::json!(refusal.causes[0].code),
        "nightfire.table_uneven"
    );

    if let Ok(path) = std::env::var("NIGHTFIRE_WRITE_DEMO_CATALOGUE") {
        std::fs::write(&path, &generated.catalogue_json).expect("writes demo catalogue");
    }
    let committed = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../ts/tests/fixtures/demo-catalogue.json");
    if committed.exists() {
        let on_disk = std::fs::read_to_string(&committed).expect("reads demo-catalogue.json");
        assert_eq!(
            on_disk, generated.catalogue_json,
            "ts/tests/fixtures/demo-catalogue.json is stale"
        );
    }
}
