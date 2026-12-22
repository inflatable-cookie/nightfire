//! Nightfire's own blocks. They are closed: a product that needs another field
//! declares its own type.

use serde_json::{Map, Value};

use crate::{
    block, children, choice, code as code_text, code::Code, flag, inline, integer, limits,
    markdown, media, optional, parts, plain, required, set, tex, BlockType, Findings, FLOW,
};

pub(crate) fn blocks() -> Vec<BlockType> {
    let blocks = [
        block("paragraph").version(1, [required("text", inline())]),
        block("heading").version(
            1,
            [
                required("level", integer(1..=6)),
                required("text", inline()),
            ],
        ),
        list(),
        table(),
        block("quote").version(
            1,
            [required("body", children(FLOW)), optional("cite", inline())],
        ),
        block("code").version(
            1,
            [
                required("text", code_text()),
                optional("language", plain().max(64)),
            ],
        ),
        block("rule").version(1, []),
        block("math").version(1, [required("tex", tex())]),
        block("markdown").version(1, [required("text", markdown())]),
        image(),
        video(),
        block("download").version(
            1,
            [
                optional("description", plain()),
                required(
                    "files",
                    parts([
                        required("media", media("file")),
                        optional("title", plain()),
                        optional("description", plain()),
                    ]),
                ),
            ],
        ),
    ];
    blocks.into_iter().map(|block| block.group(FLOW)).collect()
}

fn list() -> BlockType {
    block("list")
        .version(
            1,
            [
                optional("ordered", flag()),
                // The largest number a markdown list can start from.
                optional("start", integer(0..=999_999_999).default(1)),
                optional("loose", flag()),
                required(
                    "items",
                    parts([optional("body", children(FLOW))]).short("body"),
                ),
            ],
        )
        .rule(1, |list, findings| {
            if list.contains_key("start") && !list.contains_key("ordered") {
                findings.refuse_as(
                    Code::FieldInvalid,
                    "/start",
                    "Only an ordered list has a start. Add \"ordered\": true, or leave out \"start\".",
                );
            }
        })
}

fn table() -> BlockType {
    let cell = [
        optional("body", children(FLOW)),
        optional("header", choice(["column", "row"])),
        optional("colspan", integer(1..=1_000).default(1)),
        optional("rowspan", integer(1..=1_000).default(1)),
        optional("align", choice(["left", "center", "right", "justify"])),
        optional("valign", choice(["top", "middle", "bottom", "baseline"])),
        optional("borders", set(["top", "right", "bottom", "left"])),
    ];
    block("table")
        .version(
            1,
            [
                optional("caption", inline()),
                required(
                    "rows",
                    // A row can be covered by cells above it. The rule counts the columns.
                    parts([required("cells", parts(cell).short("body").min(0))]),
                ),
            ],
        )
        .rule(1, even_rows)
}

/// Every row covers the same columns, counting cells that span into it.
fn even_rows(table: &Map<String, Value>, findings: &mut Findings) {
    let rows = items(table.get("rows"));
    let mut width = None;
    // How many rows, from this one down, each column is already covered for.
    let mut covered: Vec<usize> = Vec::new();
    for (index, row) in rows.iter().enumerate() {
        let mut column = 0;
        let mut placed = Vec::new();
        for (cell_index, cell) in items(row.get("cells")).iter().enumerate() {
            let at = format!("/rows/{index}/cells/{cell_index}");
            while covered.get(column).is_some_and(|rows| *rows > 0) {
                column += 1;
            }
            let end = column + span(cell, "colspan");
            if end > limits::TABLE_COLUMNS {
                let detail = format!(
                    "A table has at most {} columns. Split it, or lower a colspan.",
                    limits::TABLE_COLUMNS
                );
                findings.refuse_as(Code::LimitExceeded, &at, detail);
                return;
            }
            covered.resize(covered.len().max(end), 0);
            if covered[column..end].iter().any(|rows| *rows > 0) {
                let detail = "This cell runs into one that spans down from above. Lower its \
                              colspan, or that cell's rowspan.";
                findings.refuse_as(Code::TableUneven, &at, detail);
                return;
            }
            let (down, left) = (span(cell, "rowspan"), rows.len() - index);
            if down > left {
                let detail = format!(
                    "This cell spans {down} rows and {left} remain. Lower its rowspan to {left}, \
                     or add rows."
                );
                findings.refuse_as(Code::TableUneven, &at, detail);
                return;
            }
            placed.push((column..end, down));
            column = end;
        }
        for (columns, down) in placed {
            covered[columns].fill(down);
        }
        let found = covered.iter().filter(|rows| **rows > 0).count();
        if found == 0 {
            let detail = "Write at least 1 cell here. A table has at least one column.";
            findings.refuse_as(Code::TooFew, &format!("/rows/{index}/cells"), detail);
            return;
        }
        let expected = *width.get_or_insert(found);
        if found != expected {
            let fix = if found < expected {
                format!("Add {} more; an empty cell is {{}}.", expected - found)
            } else {
                format!("Remove {}, or widen the first row.", found - expected)
            };
            let detail = format!(
                "Counting spans, this row's columns come to {found} and the first row's to \
                 {expected}. {fix}"
            );
            findings.refuse_as(Code::TableUneven, &format!("/rows/{index}"), detail);
            return;
        }
        for rows in &mut covered {
            *rows = rows.saturating_sub(1);
        }
    }
}

fn items(value: Option<&Value>) -> &[Value] {
    value.and_then(Value::as_array).map_or(&[], Vec::as_slice)
}

/// A span, which a cell leaves out when it is 1.
fn span(cell: &Value, name: &str) -> usize {
    let written = cell.get(name).and_then(Value::as_u64).unwrap_or(1);
    usize::try_from(written).unwrap_or(usize::MAX)
}

fn image() -> BlockType {
    block("image")
        .version(
            1,
            [
                required("media", media("image")),
                optional("alt", plain()),
                optional("decorative", flag()),
                optional("title", plain()),
                optional("caption", inline()),
                optional("size", choice(["small", "medium", "large", "full"])),
            ],
        )
        .rule(1, |image, findings| {
            match (image.contains_key("alt"), image.contains_key("decorative")) {
                (true, true) => findings.refuse_as(
                    Code::FieldInvalid,
                    "/decorative",
                    "A decorative image has no \"alt\". Leave out one of the two.",
                ),
                (false, false) => findings.warn_as(
                    Code::ImageUndescribed,
                    "",
                    "Describe this image in \"alt\", or write \"decorative\": true.",
                ),
                _ => {}
            }
        })
}

fn video() -> BlockType {
    block("video")
        .version(
            1,
            [
                required("provider", choice(["youtube", "vimeo", "audioboom"])),
                required("video_id", plain().max(128)),
                optional("start", integer(1..=999_999)),
                optional("hash", plain().max(64)),
                optional("no_cookie", flag()),
                optional("title", plain()),
                optional("caption", inline()),
            ],
        )
        .rule(1, |video, findings| {
            let provider = video
                .get("provider")
                .and_then(Value::as_str)
                .unwrap_or_default();
            for (field, providers) in [
                ("start", &["youtube", "vimeo"][..]),
                ("hash", &["vimeo"]),
                ("no_cookie", &["youtube"]),
            ] {
                if video.contains_key(field) && !providers.contains(&provider) {
                    let detail = format!(
                        "Leave out \"{field}\". It is only for {}.",
                        providers.join(" and ")
                    );
                    findings.refuse_as(Code::FieldInvalid, &format!("/{field}"), detail);
                    return;
                }
            }
            // Both become part of the frame's address.
            for (field, symbols) in [("video_id", "-_"), ("hash", "")] {
                let written = video.get(field).and_then(Value::as_str).unwrap_or_default();
                if !written
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || symbols.contains(c))
                {
                    let detail =
                        format!(
                        "Write only the \"{field}\" from the video's address, not the address: \
                         letters and digits{}.",
                        if symbols.is_empty() { "" } else { ", \"_\" and \"-\"" }
                    );
                    findings.refuse_as(Code::FieldInvalid, &format!("/{field}"), detail);
                    return;
                }
            }
        })
}
