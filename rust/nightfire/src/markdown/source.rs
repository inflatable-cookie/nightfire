//! Protect TeX before Markdown interprets escapes, emphasis or brackets.

use std::{collections::BTreeSet, ops::Range};

use pulldown_cmark::{Event, Parser, Tag};

use crate::Code;

use super::{options, Issue, Position};

pub(super) struct Formula<'a> {
    pub(super) tex: &'a str,
    pub(super) display: bool,
    original: Range<usize>,
    pub(super) masked: Range<usize>,
}

pub(super) struct Source<'a> {
    original: &'a str,
    lines: Vec<usize>,
    pub(super) masked: String,
    pub(super) marker: String,
    pub(super) formulas: Vec<Formula<'a>>,
    pub(super) dollars: Option<Position>,
}

impl<'a> Source<'a> {
    pub(super) fn new(original: &'a str) -> Result<Self, Issue> {
        let lines = std::iter::once(0)
            .chain(original.match_indices('\n').map(|(offset, _)| offset + 1))
            .collect();
        let mut source = Self {
            original,
            lines,
            masked: String::new(),
            marker: marker(original),
            formulas: Vec::new(),
            dollars: None,
        };
        if !original.contains('\\') && !original.contains("$$") {
            source.masked.push_str(original);
            return Ok(source);
        }

        let mut protected: Vec<_> = Parser::new_ext(original, options())
            .into_offset_iter()
            .filter_map(|(event, span)| match event {
                Event::Code(_)
                | Event::Start(Tag::CodeBlock(_) | Tag::HtmlBlock)
                | Event::InlineHtml(_) => Some(span),
                Event::Start(Tag::Link { .. } | Tag::Image { .. }) => {
                    let start = original[span.clone()].find("](")?;
                    Some(span.start + start + 1..span.end)
                }
                _ => None,
            })
            .collect();
        protected.sort_unstable_by_key(|span| span.start);
        let mut protected = protected.into_iter().peekable();
        let mut copied = 0;
        let mut offset = 0;
        while offset < original.len() {
            while protected.peek().is_some_and(|span| span.end <= offset) {
                protected.next();
            }
            if let Some(span) = protected.peek().filter(|span| span.contains(&offset)) {
                offset = span.end;
                continue;
            }
            let tail = &original[offset..];
            if tail.starts_with("\\\\") {
                offset += 2;
            } else if tail.starts_with("\\(") || tail.starts_with("\\[") {
                let display = tail.starts_with("\\[");
                let formula = source.formula(offset, display)?;
                source.masked.push_str(&original[copied..offset]);
                let start = source.masked.len();
                source.masked.push_str(&source.marker);
                offset = formula.original.end;
                copied = offset;
                source.formulas.push(Formula {
                    masked: start..source.masked.len(),
                    ..formula
                });
            } else if tail.starts_with("\\)") || tail.starts_with("\\]") {
                let display = tail.starts_with("\\]");
                return Err(source.math_issue(offset, display, "Add the opening backslash and bracket before the TeX, or escape the closing backslash to show it literally."));
            } else {
                if tail.starts_with("$$") && source.dollars.is_none() {
                    source.dollars = Some(source.position(offset));
                }
                offset += tail.chars().next().map_or(1, char::len_utf8);
            }
        }
        source.masked.push_str(&original[copied..]);
        Ok(source)
    }

    fn formula(&self, offset: usize, display: bool) -> Result<Formula<'a>, Issue> {
        let start = offset + 2;
        let open = if display { "\\[" } else { "\\(" };
        let close = if display { "\\]" } else { "\\)" };
        if display {
            let line = self.lines.partition_point(|&start| start <= offset) - 1;
            let prefix = self.original[self.lines[line]..offset].trim();
            if !prefix.is_empty()
                && !prefix
                    .bytes()
                    .all(|byte| matches!(byte, b'>' | b' ' | b'\t'))
            {
                return Err(self.math_issue(
                    offset,
                    true,
                    "Start a line with the opening delimiter.",
                ));
            }
        }
        let mut cursor = start;
        while cursor < self.original.len() {
            let tail = &self.original[cursor..];
            if tail.starts_with(close) {
                let end = cursor + 2;
                if display
                    && !self.original[end..]
                        .split('\n')
                        .next()
                        .unwrap_or("")
                        .trim()
                        .is_empty()
                {
                    return Err(self.math_issue(
                        cursor,
                        true,
                        "End the line with the closing delimiter.",
                    ));
                }
                let tex = &self.original[start..cursor];
                if tex.trim().is_empty() {
                    return Err(self.math_issue(
                        offset,
                        display,
                        "Put TeX between the delimiters, or remove them.",
                    ));
                }
                return Ok(Formula {
                    tex,
                    display,
                    original: offset..end,
                    masked: 0..0,
                });
            }
            if tail.starts_with(open) || (!display && tail.starts_with('\n')) {
                break;
            }
            cursor += if tail.starts_with("\\\\") {
                2
            } else {
                tail.chars().next().map_or(1, char::len_utf8)
            };
        }
        Err(self.math_issue(offset, display, "Add the closing backslash and bracket after the TeX. If the backslash was lost, restore it."))
    }

    fn math_issue(&self, offset: usize, display: bool, detail: &str) -> Issue {
        let example = if display { r"\[a+b\]" } else { r"\(a+b\)" };
        Issue::new(
            Code::MarkdownMath,
            self.position(offset),
            format!("{detail} Write {example}."),
        )
    }

    pub(super) fn tex_warnings(&self) -> Vec<(Code, Position, String)> {
        self.formulas
            .iter()
            .flat_map(|formula| {
                crate::tex::warnings(formula.tex).map(move |(offset, code, detail)| {
                    (
                        code,
                        self.position(formula.original.start + 2 + offset),
                        detail,
                    )
                })
            })
            .take(nightfire_json::refusal::MAX_CAUSES)
            .collect()
    }

    pub(super) fn position(&self, offset: usize) -> Position {
        let line = self.lines.partition_point(|&start| start <= offset) - 1;
        let start = self.lines[line];
        let column = self
            .original
            .get(start..offset)
            .map_or(0, |prefix| prefix.chars().count());
        Position {
            line: line + 1,
            column: column + 1,
        }
    }

    pub(super) fn at(&self, masked: usize) -> Position {
        let before = self
            .formulas
            .partition_point(|formula| formula.masked.end <= masked);
        let offset = match before
            .checked_sub(1)
            .and_then(|index| self.formulas.get(index))
        {
            Some(formula) => formula.original.end + masked - formula.masked.end,
            None => masked,
        };
        self.position(offset)
    }
}

/// Use a short marker absent from the source so user text cannot be taken for
/// TeX. Only the one text event covering a replacement may decode it.
fn marker(source: &str) -> String {
    let used: BTreeSet<_> = source
        .split('\u{e000}')
        .skip(1)
        .filter_map(|tail| tail.split_once('\u{e001}'))
        .filter_map(|(number, _)| number.parse::<usize>().ok())
        .collect();
    let free = (0..=used.len())
        .find(|number| !used.contains(number))
        .unwrap_or(0);
    format!("\u{e000}{free}\u{e001}")
}
