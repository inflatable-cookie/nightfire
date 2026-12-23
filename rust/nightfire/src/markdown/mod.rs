//! The 1.x Markdown dialect. Only typed content leaves the parser.

mod autolink;
mod source;

use std::{collections::BTreeMap, iter::Peekable, ops::Range};

use pulldown_cmark::{Alignment, CodeBlockKind, Event, LinkType, Options, Parser, Tag, TagEnd};
use serde_json::{json, Value};

use crate::{limits, shape, syntax, tidy, Catalogue, Code};

use self::source::Source;

pub(crate) type Expansions = BTreeMap<String, Value>;

#[derive(Debug, Clone, Copy)]
pub(crate) struct Position {
    pub(crate) line: usize,
    pub(crate) column: usize,
}

impl Position {
    pub(crate) fn detail(self, message: &str) -> String {
        format!("Line {}, column {}. {message}", self.line, self.column)
    }
}

#[derive(Debug)]
pub(crate) struct Issue {
    pub(crate) code: Code,
    pub(crate) position: Position,
    message: String,
}

impl Issue {
    fn new(code: Code, position: Position, message: impl Into<String>) -> Self {
        Self {
            code,
            position,
            message: message.into(),
        }
    }

    pub(crate) fn detail(&self) -> String {
        self.position.detail(&self.message)
    }
}

pub(crate) struct Parsed {
    pub(crate) blocks: Vec<Value>,
    pub(crate) positions: Vec<Position>,
    pub(crate) dollars: Option<Position>,
    pub(crate) tex_warnings: Vec<(Code, Position, String)>,
}

/// GitHub's footnotes leave a marker nothing defines as text. The older form
/// would report it as a footnote.
fn options() -> Options {
    Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_FOOTNOTES
}

pub(crate) fn parse(catalogue: &Catalogue, text: &str) -> Result<Parsed, Issue> {
    let source = Source::new(text)?;
    let parser = Parser::new_ext(&source.masked, options());
    if let Some((_, first)) = parser
        .reference_definitions()
        .iter()
        .min_by_key(|(_, def)| def.span.start)
    {
        return Err(Issue::new(
            Code::MarkdownReference,
            source.at(first.span.start),
            "Write links inline, such as [text](https://example.com), and remove the reference definition.",
        ));
    }
    let mut reader = Reader {
        source: &source,
        events: parser.into_offset_iter().peekable(),
        depth: 0,
        count: 0,
        maths_seen: 0,
        labels: 0,
        table_cell: false,
    };
    let (mut blocks, positions) = reader.blocks(None)?;
    if reader.maths_seen != source.formulas.len() {
        let offset = source
            .formulas
            .first()
            .map_or(0, |formula| formula.masked.start);
        return Err(reader.issue(
            offset,
            Code::MarkdownMath,
            r"Write maths in text as \(a+b\), or as its own block with \[a+b\].",
        ));
    }
    let kind = crate::FieldKind::from(crate::children(crate::FLOW)).0;
    tidy::field(catalogue, &kind, &mut blocks);
    Ok(Parsed {
        blocks: blocks
            .as_array_mut()
            .map(std::mem::take)
            .unwrap_or_default(),
        positions,
        dollars: source.dollars,
        tex_warnings: source.tex_warnings(),
    })
}

type Events<'a> = Peekable<pulldown_cmark::OffsetIter<'a>>;

/// How many open spans give each of [`STYLES`].
type Styles = [usize; 4];

struct Reader<'a> {
    source: &'a Source<'a>,
    events: Events<'a>,
    depth: usize,
    count: usize,
    maths_seen: usize,
    labels: usize,
    table_cell: bool,
}

/// Inline content before it is placed into a paragraph, heading, cell or link.
enum Piece {
    Inline(Value),
    /// A line break in the source: a space in the styles open around it.
    SoftBreak(Styles),
    Block(Value, usize),
}

impl Reader<'_> {
    fn issue(&self, start: usize, code: Code, message: impl Into<String>) -> Issue {
        Issue::new(code, self.source.at(start), message)
    }

    fn unsupported(&self, start: usize) -> Issue {
        self.issue(start, Code::FieldInvalid, "Write a paragraph, heading, list, quote, fenced code, rule or pipe table with a heading row here.")
    }

    fn html(&self, start: usize) -> Issue {
        self.issue(
            start,
            Code::MarkdownHtml,
            "Remove the HTML or comment. Write Markdown, or put literal markup inside backticks.",
        )
    }

    fn footnote(&self, start: usize) -> Issue {
        self.issue(
            start,
            Code::MarkdownReference,
            "Put the footnote's words in the text, and remove its marker and definition.",
        )
    }

    fn blocks(&mut self, end: Option<TagEnd>) -> Result<(Value, Vec<Position>), Issue> {
        let mut blocks = Vec::new();
        let mut positions = Vec::new();
        while let Some((event, span)) = self.events.peek() {
            let start = span.start;
            if matches!(event, Event::End(tag) if Some(*tag) == end) {
                self.events.next();
                break;
            }
            if blocks.len() >= limits::ITEMS || self.count >= limits::BLOCKS {
                return Err(self.issue(
                    start,
                    Code::LimitExceeded,
                    "Split this Markdown into smaller groups of blocks.",
                ));
            }
            if self.depth == limits::BLOCK_DEPTH {
                return Err(self.issue(
                    start,
                    Code::DepthExceeded,
                    "Move this block out to reduce the nesting.",
                ));
            }
            self.depth += 1;
            let values = self.block()?;
            self.depth -= 1;
            self.count += values.len();
            positions.extend(values.iter().map(|_| self.source.at(start)));
            blocks.extend(values);
        }
        Ok((Value::Array(blocks), positions))
    }

    fn block(&mut self) -> Result<Vec<Value>, Issue> {
        let Some((event, span)) = self.events.peek().cloned() else {
            return Ok(Vec::new());
        };
        let start = span.start;
        let value = match event {
            Event::Start(Tag::Paragraph) => {
                self.events.next();
                if headerless_table(&self.source.masked[span.clone()]) {
                    return Err(self.issue(
                        start,
                        Code::TableUneven,
                        "Add a heading row above the pipe table's delimiter row.",
                    ));
                }
                return self.paragraph(Some(TagEnd::Paragraph));
            }
            Event::Start(Tag::Heading { level, .. }) => {
                self.events.next();
                let pieces = self.inlines(Some(TagEnd::Heading(level)), false)?;
                json!({"type": "heading@1", "level": level as u8, "text": self.sentence(pieces)?})
            }
            Event::Start(Tag::BlockQuote(_)) => {
                self.events.next();
                let (body, _) = self.blocks(Some(TagEnd::BlockQuote(None)))?;
                json!({"type": "quote@1", "body": body})
            }
            Event::Start(Tag::List(number)) => {
                self.events.next();
                self.list(number)?
            }
            Event::Start(Tag::CodeBlock(kind)) => {
                self.events.next();
                self.code(kind, start)?
            }
            Event::Start(Tag::Table(columns)) => {
                self.events.next();
                self.table(&columns)?
            }
            Event::Rule => {
                self.events.next();
                json!({"type": "rule@1"})
            }
            Event::Start(Tag::HtmlBlock) | Event::Html(_) | Event::InlineHtml(_) => {
                return Err(self.html(start))
            }
            Event::Start(Tag::FootnoteDefinition(_)) | Event::FootnoteReference(_) => {
                return Err(self.footnote(start))
            }
            Event::End(_) => return Err(self.unsupported(start)),
            _ if inline_event(&event) => return self.paragraph(None),
            _ => return Err(self.unsupported(start)),
        };
        Ok(vec![value])
    }

    fn list(&mut self, number: Option<u64>) -> Result<Value, Issue> {
        let mut items = Vec::new();
        let mut loose = false;
        while let Some((event, span)) = self.events.next() {
            match event {
                Event::End(TagEnd::List(_)) => break,
                Event::Start(Tag::Item) => {
                    if items.len() == limits::ITEMS {
                        return Err(self.issue(
                            span.start,
                            Code::LimitExceeded,
                            "Split this list into smaller lists.",
                        ));
                    }
                    loose |= matches!(self.events.peek(), Some((Event::Start(Tag::Paragraph), _)));
                    let (body, _) = self.blocks(Some(TagEnd::Item))?;
                    items.push(if body.as_array().is_some_and(Vec::is_empty) {
                        json!({})
                    } else {
                        json!({"body": body})
                    });
                }
                _ => return Err(self.unsupported(span.start)),
            }
        }
        let mut list = json!({"type": "list@1", "items": items});
        if let Some(number) = number {
            list["ordered"] = true.into();
            if number != 1 {
                list["start"] = number.into();
            }
        }
        if loose {
            list["loose"] = true.into();
        }
        Ok(list)
    }

    fn code(&mut self, kind: CodeBlockKind<'_>, start: usize) -> Result<Value, Issue> {
        let CodeBlockKind::Fenced(info) = kind else {
            return Err(self.issue(start, Code::MarkdownIndented, "Put three backticks on a line above and below the code, and remove the code's outer indent."));
        };
        let mut text = String::new();
        for (event, span) in self.events.by_ref() {
            match event {
                Event::End(TagEnd::CodeBlock) => break,
                Event::Text(words) => text.push_str(&words),
                _ => return Err(self.unsupported(span.start)),
            }
        }
        let mut block = json!({"type": "code@1", "text": text});
        if !info.is_empty() {
            // The first word is the language. Further info has no block field.
            if info.split_whitespace().count() > 1 {
                return Err(self.issue(
                    start,
                    Code::FieldInvalid,
                    "Write only the language after the opening fence.",
                ));
            }
            block["language"] = info.into_string().into();
        }
        Ok(block)
    }

    fn table(&mut self, columns: &[Alignment]) -> Result<Value, Issue> {
        let mut rows = Vec::new();
        while let Some((event, span)) = self.events.next() {
            let header = match event {
                Event::Start(Tag::TableHead) => true,
                Event::Start(Tag::TableRow) => false,
                Event::End(TagEnd::Table) => break,
                _ => return Err(self.unsupported(span.start)),
            };
            if rows.len() == limits::ITEMS || columns.len() > limits::TABLE_COLUMNS {
                return Err(self.issue(
                    span.start,
                    Code::LimitExceeded,
                    "Split this table into smaller tables.",
                ));
            }
            let line = &self.source.masked[span.clone()];
            if !header && table_width(line) > columns.len() {
                return Err(self.issue(span.start, Code::TableUneven, "This row has more cells than the heading. Add headings for the extra columns or move their text into another row."));
            }
            let mut cells = Vec::new();
            while let Some((event, span)) = self.events.next() {
                match event {
                    Event::End(TagEnd::TableHead | TagEnd::TableRow) => break,
                    Event::Start(Tag::TableCell) => {
                        let mut cell = json!({});
                        if header {
                            cell["header"] = "column".into();
                        }
                        if let Some(align) =
                            columns.get(cells.len()).and_then(|column| match column {
                                Alignment::None => None,
                                Alignment::Left => Some("left"),
                                Alignment::Center => Some("center"),
                                Alignment::Right => Some("right"),
                            })
                        {
                            cell["align"] = align.into();
                        }
                        self.table_cell = true;
                        let pieces = self.inlines(Some(TagEnd::TableCell), false)?;
                        self.table_cell = false;
                        let body = self.paragraph_blocks(pieces)?;
                        if !body.is_empty() {
                            cell["body"] = body.into();
                            self.count += 1;
                        }
                        cells.push(cell);
                    }
                    _ => return Err(self.unsupported(span.start)),
                }
            }
            rows.push(json!({"cells": cells}));
        }
        Ok(json!({"type":"table@1","rows":rows}))
    }

    fn paragraph(&mut self, end: Option<TagEnd>) -> Result<Vec<Value>, Issue> {
        let pieces = self.inlines(end, false)?;
        self.paragraph_blocks(pieces)
    }

    fn paragraph_blocks(&self, pieces: Vec<Piece>) -> Result<Vec<Value>, Issue> {
        if let [Piece::Block(image, _)] = pieces.as_slice() {
            return Ok(vec![image.clone()]);
        }
        let mut blocks = Vec::new();
        let mut words = Vec::new();
        for piece in pieces {
            match piece {
                Piece::Block(block, _) if block["type"] == "math@1" => {
                    if matches!(words.last(), Some(Piece::SoftBreak(_))) {
                        words.pop();
                    }
                    self.flush_paragraph(&mut blocks, std::mem::take(&mut words))?;
                    blocks.push(block);
                }
                Piece::SoftBreak(_) if words.is_empty() => {}
                piece => words.push(piece),
            }
        }
        self.flush_paragraph(&mut blocks, words)?;
        Ok(blocks)
    }

    fn flush_paragraph(&self, blocks: &mut Vec<Value>, pieces: Vec<Piece>) -> Result<(), Issue> {
        if !pieces.is_empty() {
            blocks.push(json!({"type":"paragraph@1","text":self.sentence(pieces)?}));
        }
        Ok(())
    }

    fn sentence(&self, pieces: Vec<Piece>) -> Result<Value, Issue> {
        let mut words = Vec::with_capacity(pieces.len());
        for piece in pieces {
            match piece {
                Piece::Inline(value) => words.push(value),
                Piece::SoftBreak(styles) => words.push(styled(" ", &styles)),
                Piece::Block(block, start) => {
                    return Err(if block["type"] == "math@1" {
                        self.issue(
                            start,
                            Code::MarkdownMath,
                            r"Put \[a+b\] on its own line, or write inline maths as \(a+b\).",
                        )
                    } else {
                        self.issue(
                            start,
                            Code::MarkdownImage,
                            "Put the image alone in its own paragraph, list item or table cell.",
                        )
                    });
                }
            }
        }
        Ok(words.into())
    }

    fn label(&mut self, end: TagEnd, start: usize) -> Result<Vec<Piece>, Issue> {
        if self.labels == limits::BLOCK_DEPTH {
            return Err(self.issue(
                start,
                Code::DepthExceeded,
                "Reduce the nesting in this label.",
            ));
        }
        self.labels += 1;
        let pieces = self.inlines(Some(end), true)?;
        self.labels -= 1;
        Ok(pieces)
    }

    fn inlines(&mut self, end: Option<TagEnd>, label: bool) -> Result<Vec<Piece>, Issue> {
        let mut pieces = Vec::new();
        let mut styles = Styles::default();
        // The last character the inline flow showed; block and table delimiters
        // are not part of it, while emphasis markers still are.
        let mut before = None;
        while let Some((event, _)) = self.events.peek() {
            if matches!(event, Event::End(tag) if Some(*tag) == end) {
                self.events.next();
                break;
            }
            if end.is_none() && !inline_event(event) {
                break;
            }
            let Some((event, span)) = self.events.next() else {
                break;
            };
            match event {
                Event::Text(words) => {
                    self.words(&mut pieces, &words, span, &styles, label, &mut before)?
                }
                Event::SoftBreak => {
                    pieces.push(Piece::SoftBreak(styles));
                    before = Some('\n');
                }
                Event::HardBreak => {
                    pieces.push(Piece::Inline(json!({"break":true})));
                    before = Some('\n');
                }
                Event::Code(words) => {
                    let mut code = styles;
                    code[3] += 1;
                    pieces.push(Piece::Inline(styled(&words, &code)));
                    before = Some('`');
                }
                Event::Start(Tag::Strong) => {
                    styles[0] += 1;
                    before = Some('*');
                }
                Event::Start(Tag::Emphasis) => {
                    styles[1] += 1;
                    before = Some('*');
                }
                Event::Start(Tag::Strikethrough) => {
                    styles[2] += 1;
                    before = Some('~');
                }
                Event::End(TagEnd::Strong) => {
                    styles[0] -= 1;
                    before = Some('*');
                }
                Event::End(TagEnd::Emphasis) => {
                    styles[1] -= 1;
                    before = Some('*');
                }
                Event::End(TagEnd::Strikethrough) => {
                    styles[2] -= 1;
                    before = Some('~');
                }
                Event::Start(Tag::Link {
                    link_type,
                    dest_url,
                    title,
                    ..
                }) => {
                    let start = span.start;
                    let address = if link_type == LinkType::Email {
                        format!("mailto:{dest_url}")
                    } else {
                        dest_url.into_string()
                    };
                    self.address(&address, &title, span, false)?;
                    let mut content = self.label(TagEnd::Link, start)?;
                    for piece in &mut content {
                        inherit_styles(piece, &styles);
                    }
                    pieces.push(Piece::Inline(
                        json!({"link":address, "text":self.sentence(content)?}),
                    ));
                    before = Some(')');
                }
                Event::Start(Tag::Image {
                    dest_url, title, ..
                }) => {
                    let start = span.start;
                    let media = self.address(&dest_url, &title, span, true)?;
                    let content = self.label(TagEnd::Image, start)?;
                    let alt = self.alt(content, start)?;
                    let mut image = json!({"type":"image@1","media":media});
                    if !alt.is_empty() {
                        image["alt"] = alt.into();
                    }
                    if !title.is_empty() {
                        image["title"] = title.into_string().into();
                    }
                    pieces.push(Piece::Block(image, start));
                    before = Some(')');
                }
                Event::Html(_) | Event::InlineHtml(_) => return Err(self.html(span.start)),
                Event::FootnoteReference(_) => return Err(self.footnote(span.start)),
                _ => return Err(self.unsupported(span.start)),
            }
        }
        Ok(pieces)
    }

    fn words(
        &mut self,
        pieces: &mut Vec<Piece>,
        words: &str,
        span: Range<usize>,
        styles: &Styles,
        label: bool,
        before: &mut Option<char>,
    ) -> Result<(), Issue> {
        let first = self
            .source
            .formulas
            .partition_point(|formula| formula.masked.start < span.start);
        let mut remaining = words;
        for formula in self.source.formulas[first..]
            .iter()
            .take_while(|formula| formula.masked.end <= span.end)
        {
            let Some((plain_words, after)) = remaining.split_once(&self.source.marker) else {
                break;
            };
            plain(pieces, plain_words, styles, label, *before);
            if let Some(last) = plain_words.chars().next_back() {
                *before = Some(last);
            }
            let tex =
                if self.table_cell {
                    if formula.display || pipes(formula.tex).next().is_some() {
                        return Err(self.issue(formula.masked.start, Code::MarkdownMath,
                        r"Use inline maths in a table cell and escape each pipe, as in \(a\|b\)."));
                    }
                    formula.tex.replace(r"\|", "|")
                } else {
                    formula.tex.to_owned()
                };
            if formula.display {
                // A display delimiter is only valid in a block position.
                pieces.push(Piece::Block(
                    json!({"type":"math@1", "tex":tex}),
                    formula.masked.start,
                ));
                *before = Some(']');
            } else {
                pieces.push(Piece::Inline(json!({"math":tex})));
                *before = Some(')');
            }
            self.maths_seen += 1;
            remaining = after;
        }
        plain(pieces, remaining, styles, label, *before);
        if let Some(last) = remaining.chars().next_back() {
            *before = Some(last);
        }
        Ok(())
    }

    fn address<'a>(
        &self,
        address: &'a str,
        title: &str,
        span: Range<usize>,
        image: bool,
    ) -> Result<&'a str, Issue> {
        let start = span.start;
        if let Some(id) = address.strip_prefix("media://") {
            let fix = if syntax::is_media_id(id) {
                format!("Write media:{id} here.")
            } else {
                "Write media:ID with the file's media ID.".to_owned()
            };
            let code = if image {
                Code::MarkdownImage
            } else {
                Code::LinkRefused
            };
            return Err(self.issue(start, code, fix));
        }
        if image {
            if let Some(syntax::Address::Media(id)) = syntax::parse_address(address) {
                return Ok(id);
            }
            return Err(self.issue(
                start,
                Code::MarkdownImage,
                "Write ![alt](media:ID) with the image's media ID.",
            ));
        }
        let written = self.source.masked[span].trim_end_matches(')').trim_end();
        if !title.is_empty()
            || written.ends_with(" \"\"")
            || written.ends_with(" ''")
            || written.ends_with(" (")
        {
            return Err(self.issue(
                start,
                Code::MarkdownLinkTitle,
                "Write the link without its title, as [text](address).",
            ));
        }
        if let Err(problem) = shape::link(address) {
            return Err(self.issue(start, problem.code, problem.detail));
        }
        Ok(address)
    }

    fn alt(&self, pieces: Vec<Piece>, start: usize) -> Result<String, Issue> {
        let mut alt = String::new();
        for piece in pieces {
            match piece {
                Piece::SoftBreak(_) => alt.push(' '),
                Piece::Inline(ref words) if words["break"] == true => alt.push(' '),
                Piece::Inline(words) => {
                    let text = words.as_str().or_else(|| words["text"].as_str());
                    let Some(text) = text else {
                        return Err(self.issue(
                            start,
                            Code::MarkdownImage,
                            "Write the image's description as words, without links or maths.",
                        ));
                    };
                    alt.push_str(text);
                }
                Piece::Block(_, offset) => {
                    return Err(self.issue(
                        offset,
                        Code::MarkdownImage,
                        "Write the image's description as words, without another image.",
                    ))
                }
            }
        }
        Ok(alt)
    }
}

fn inline_event(event: &Event<'_>) -> bool {
    matches!(
        event,
        Event::Text(_)
            | Event::Code(_)
            | Event::SoftBreak
            | Event::HardBreak
            | Event::InlineHtml(_)
            | Event::FootnoteReference(_)
            | Event::Start(
                Tag::Strong
                    | Tag::Emphasis
                    | Tag::Strikethrough
                    | Tag::Link { .. }
                    | Tag::Image { .. }
            )
            | Event::End(TagEnd::Strong | TagEnd::Emphasis | TagEnd::Strikethrough)
    )
}

const STYLES: [&str; 4] = ["strong", "emphasis", "strike", "code"];

fn styled(words: &str, styles: &Styles) -> Value {
    let styles: Vec<_> = STYLES
        .into_iter()
        .zip(styles)
        .filter_map(|(name, count)| (*count != 0).then_some(name))
        .collect();
    if styles.is_empty() {
        words.into()
    } else {
        json!({"text":words,"styles":styles})
    }
}

fn inherit_styles(piece: &mut Piece, enclosing: &Styles) {
    match piece {
        Piece::SoftBreak(styles) => {
            for (count, outer) in styles.iter_mut().zip(enclosing) {
                *count += outer;
            }
        }
        Piece::Inline(words) => {
            let mut styles = *enclosing;
            if let Some(current) = words["styles"].as_array() {
                for (index, style) in STYLES.iter().enumerate() {
                    styles[index] += usize::from(current.iter().any(|value| value == *style));
                }
            }
            if let Some(text) = words.as_str().or_else(|| words["text"].as_str()) {
                *words = styled(text, &styles);
            }
        }
        Piece::Block(..) => {}
    }
}

fn plain(pieces: &mut Vec<Piece>, words: &str, styles: &Styles, label: bool, before: Option<char>) {
    if words.is_empty() {
        return;
    }
    if label {
        pieces.push(Piece::Inline(styled(words, styles)));
    } else {
        autolink::split(words, before, |text, prefix| {
            let words = styled(text, styles);
            let value = match prefix {
                Some(prefix) => json!({"link":format!("{prefix}{text}"), "text":[words]}),
                None => words,
            };
            pieces.push(Piece::Inline(value));
        });
    }
}

fn pipes(line: &str) -> impl Iterator<Item = usize> + '_ {
    let mut escaped = false;
    line.bytes().enumerate().filter_map(move |(index, byte)| {
        let pipe = byte == b'|' && !escaped;
        escaped = byte == b'\\' && !escaped;
        pipe.then_some(index)
    })
}

/// Pulldown pads short rows for GFM. Count the written cells so it can't
/// truncate a long row before we see the words in it.
fn table_width(line: &str) -> usize {
    let line = line.trim().strip_prefix('|').unwrap_or(line.trim());
    let mut cells = 0;
    let mut last = 0;
    for index in pipes(line) {
        cells += 1;
        last = index + 1;
    }
    cells + usize::from(!line[last..].trim().is_empty())
}

fn headerless_table(paragraph: &str) -> bool {
    let mut lines = paragraph.lines();
    let first = lines.next().unwrap_or("").trim();
    let Some(delimiters) = first
        .strip_prefix('|')
        .and_then(|first| first.strip_suffix('|'))
    else {
        return false;
    };
    delimiters.split('|').all(|cell| {
        let cell = cell.trim().trim_matches(':');
        !cell.is_empty() && cell.bytes().all(|byte| byte == b'-')
    }) && lines
        .next()
        .is_some_and(|line| line.trim_start().starts_with('|'))
}
