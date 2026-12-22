//! Checks one field's own value, before anything inside it is entered, and says
//! what to write instead.

use nightfire_json::text::scalar_len;
use serde_json::{Map, Value};

use crate::{
    build::describe,
    catalogue::Reach,
    code::Code,
    declare::{Children, Field, Inline, Integer, Kind, Parts, Set, Text, TextStyle},
    limits,
    syntax::{self, STYLES},
};

/// A cause without its place.
pub(crate) struct Problem {
    pub(crate) code: Code,
    pub(crate) detail: String,
}

pub(crate) type Shape = Result<(), Problem>;

pub(crate) fn problem<T>(code: Code, detail: impl Into<String>) -> Result<T, Problem> {
    Err(Problem {
        code,
        detail: detail.into(),
    })
}

/// Checks a field that is present.
pub(crate) fn field(reach: Reach<'_>, field: &Field, value: &Value) -> Shape {
    if !field.required {
        if let Some(reason) = says_nothing(&field.kind, value) {
            return problem(Code::NotCanonical, leave_out(&field.name, value, reason));
        }
    }
    kind(reach, &format!("\"{}\"", field.name), &field.kind, value)
}

/// Why an optional field with this value is left out instead.
pub(crate) fn says_nothing(kind: &Kind, value: &Value) -> Option<&'static str> {
    const EMPTY: &str = "It holds nothing";
    const DEFAULT: &str = "It is the default";
    match (kind, value) {
        (_, Value::Null) => Some(EMPTY),
        (Kind::Flag, Value::Bool(false)) => Some(DEFAULT),
        (Kind::Integer(integer), _) if value.as_i64().is_some() => {
            (value.as_i64() == integer.default).then_some(DEFAULT)
        }
        (Kind::Choice(choice), Value::String(word)) if choice.default.as_ref() == Some(word) => {
            Some(DEFAULT)
        }
        // Another format decides what an empty value of its own means.
        (Kind::Opaque(_), _) => None,
        (_, Value::String(text)) if text.is_empty() => Some(EMPTY),
        (
            Kind::Inline(_) | Kind::Set(_) | Kind::Children(_) | Kind::Parts(_),
            Value::Array(items),
        ) if items.is_empty() => Some(EMPTY),
        _ => None,
    }
}

fn leave_out(name: &str, value: &Value, reason: &str) -> String {
    format!("Leave out \"{name}\": {value}. {reason}.")
}

/// Checks a value against a kind. `subject` names it in the message.
pub(crate) fn kind(reach: Reach<'_>, subject: &str, kind: &Kind, value: &Value) -> Shape {
    let wrong = || {
        let fix = fix(reach, kind, value).map_or_else(String::new, |fix| format!(" {fix}"));
        let expected = expected(reach, kind);
        problem(
            Code::FieldInvalid,
            format!("{subject} holds {expected}.{fix}"),
        )
    };
    match (kind, value) {
        (Kind::Text(rule), Value::String(words)) => text(rule, words),
        (Kind::Inline(rule), Value::String(words)) => {
            if words.is_empty() && rule.min == 0 {
                return Ok(());
            }
            // A string is one piece.
            if rule.min > 1 {
                return few_pieces(rule.min);
            }
            text(&Text::new(TextStyle::Plain), words)
        }
        (Kind::Inline(rule), Value::Array(pieces)) => inline(rule, pieces),
        (Kind::Integer(Integer { range, .. }), Value::Number(number))
            if number.as_i64().is_some_and(|n| range.contains(&n)) =>
        {
            Ok(())
        }
        (Kind::Flag, Value::Bool(true)) => Ok(()),
        (Kind::Choice(choice), Value::String(word)) if choice.words.contains(word) => Ok(()),
        (Kind::Set(rule), Value::Array(words)) => match canonical_words(&rule.words, words) {
            Some(ordered) => set(subject, rule, words, &ordered),
            None => wrong(),
        },
        (Kind::Media(_), Value::String(id)) if syntax::is_media_id(id) => Ok(()),
        (Kind::Link, Value::String(address)) => link(address),
        (Kind::Reference(_), Value::String(id)) if syntax::is_id(id) => Ok(()),
        (Kind::Children(Children { min, max, .. }), Value::Array(items)) => {
            count("block", items.len(), *min, *max)
        }
        (Kind::Parts(Parts { min, max, .. }), Value::Array(items)) => {
            count("item", items.len(), *min, *max)
        }
        (Kind::Variants(_), Value::Object(_)) => Ok(()),
        (Kind::Opaque(rule), _) if !value.is_null() => {
            (rule.0)(value).or_else(|detail| problem(Code::FieldInvalid, detail))
        }
        _ => wrong(),
    }
}

fn count(noun: &str, found: usize, min: usize, max: usize) -> Shape {
    let plural = |n: usize| if n == 1 { "" } else { "s" };
    if found < min {
        let detail = format!("Write at least {min} {noun}{} here.", plural(min));
        return problem(Code::TooFew, detail);
    }
    if found > max {
        let code = if max == limits::ITEMS {
            Code::LimitExceeded
        } else {
            Code::TooMany
        };
        let detail = format!(
            "This holds {found} {noun}s and takes at most {max}. Remove {} or split them up.",
            found - max
        );
        return problem(code, detail);
    }
    Ok(())
}

/// Checks one string: length, then characters.
pub(crate) fn text(rule: &Text, words: &str) -> Shape {
    let found = scalar_len(words);
    if found < rule.min {
        let detail = if found == 0 {
            "This text can't be empty. Write something, or remove what holds it.".to_owned()
        } else {
            format!("Write at least {} characters here.", rule.min)
        };
        return problem(Code::FieldInvalid, detail);
    }
    if found > rule.max {
        let code = if rule.max == Text::new(rule.style).max {
            Code::LimitExceeded
        } else {
            Code::FieldInvalid
        };
        let detail = format!(
            "This text has {found} characters and may have {}. Shorten or split it.",
            rule.max
        );
        return problem(code, detail);
    }
    characters(words)
}

fn characters(words: &str) -> Shape {
    let Some(control) = words
        .chars()
        .find(|c| c.is_control() && !matches!(c, '\n' | '\t'))
    else {
        return Ok(());
    };
    // `"\frac"` is valid JSON for a form feed and `rac`, so name the likely cause.
    let detail = match control {
        '\u{8}' => undoubled("b", "beta"),
        '\u{c}' => undoubled("f", "frac"),
        '\r' => format!(
            "{} Write a line break as \"\\n\" alone.",
            undoubled("r", "rho")
        ),
        _ => format!("Remove the control character U+{:04X}.", u32::from(control)),
    };
    problem(Code::FieldInvalid, detail)
}

pub(crate) fn undoubled(letter: &str, command: &str) -> String {
    format!(
        "This text holds the control character JSON reads \"\\{letter}\" as. For TeX such as \
         \\{command}, double the backslash: \"\\\\{command}\"."
    )
}

fn inline(rule: &Inline, pieces: &[Value]) -> Shape {
    if pieces.is_empty() || pieces == [""] {
        return if rule.min == 0 {
            problem(Code::NotCanonical, "Write empty text as \"\".")
        } else {
            problem(
                Code::FieldInvalid,
                "This text can't be empty. Write something, or remove what holds it.",
            )
        };
    }
    if pieces.len() < rule.min {
        return few_pieces(rule.min);
    }
    if let [Value::String(words)] = pieces {
        let detail = replace(words, |string| {
            format!("Write this text as the string {string}")
        });
        return problem(Code::NotCanonical, detail);
    }
    if pieces.len() > rule.max {
        let code = if rule.max == limits::PIECES {
            Code::LimitExceeded
        } else {
            Code::TooMany
        };
        let detail = format!(
            "This text has {} pieces and may have {}. Split it into paragraphs.",
            pieces.len(),
            rule.max
        );
        return problem(code, detail);
    }
    Ok(())
}

fn few_pieces(min: usize) -> Shape {
    let detail = format!("Write at least {min} pieces here, in an array.");
    problem(Code::TooFew, detail)
}

pub(crate) fn link(address: &str) -> Shape {
    if syntax::parse_address(address).is_some() {
        return Ok(());
    }
    problem(
        Code::LinkRefused,
        "Write a full address starting https://, http://, mailto: or tel:, a page on this site \
         such as /rules, an ID in this document such as #part-1, or media: and a media ID. \
         Encode a space as %20.",
    )
}

/// The same words in their declared order, once each, or `None` if one of them
/// isn't declared.
pub(crate) fn canonical_words<'d, S: AsRef<str>>(
    declared: &'d [S],
    written: &[Value],
) -> Option<Vec<&'d str>> {
    let known = |word: &Value| {
        word.as_str()
            .is_some_and(|word| declared.iter().any(|known| known.as_ref() == word))
    };
    written.iter().all(known).then(|| {
        let written = |word: &&str| written.iter().any(|w| w.as_str() == Some(word));
        declared.iter().map(AsRef::as_ref).filter(written).collect()
    })
}

fn set(subject: &str, rule: &Set, written: &[Value], ordered: &[&str]) -> Shape {
    in_order(subject, written, ordered)?;
    count("word", written.len(), rule.min, rule.words.len())
}

/// Refuses a set written in another order, or with a word twice.
pub(crate) fn in_order(subject: &str, written: &[Value], ordered: &[&str]) -> Shape {
    if written.iter().eq(ordered.iter()) {
        return Ok(());
    }
    let ordered = Value::from(ordered);
    problem(
        Code::NotCanonical,
        format!("Write {subject} in this order, once each: {ordered}."),
    )
}

pub(crate) fn styles() -> String {
    format!("an array of {}, in that order", list(&STYLES))
}

/// Says what a kind of field holds, to complete "… holds …".
pub(crate) fn expected(reach: Reach<'_>, kind: &Kind) -> String {
    match kind {
        Kind::Text(rule) => match rule.style {
            TextStyle::Plain => "a string of plain text".to_owned(),
            TextStyle::Code => "a string of code".to_owned(),
            TextStyle::Tex => "a string of TeX, without $ or \\( around it".to_owned(),
        },
        Kind::Inline(_) => {
            r#"a string, or an array of pieces such as ["Do ", { "text": "not", "styles": ["strong"] }, " enter"]"#
                .to_owned()
        }
        Kind::Integer(Integer { range, .. }) => {
            format!("a whole number from {} to {}", range.start(), range.end())
        }
        Kind::Flag => "true, or is left out".to_owned(),
        Kind::Choice(choice) => format!("one of {}", list(&choice.words)),
        Kind::Set(set) => format!("an array of {}, in that order", list(&set.words)),
        Kind::Media(_) => {
            "a media ID: a string of letters, digits, \".\", \"_\" and \"-\"".to_owned()
        }
        Kind::Link => "an address, as a string".to_owned(),
        Kind::Reference(target) => format!("the ID of a {}", describe(target)),
        Kind::Children(rule) => blocks(reach, rule).map_or_else(
            || "an array of blocks".to_owned(),
            |example| format!("an array of blocks, such as {example}"),
        ),
        Kind::Parts(rule) => format!("an array of parts, such as [{}]", part(reach, rule)),
        Kind::Variants(variants) => {
            let kinds: Vec<_> = variants.iter().map(|(kind, _)| kind).collect();
            format!("an object whose \"kind\" is one of {}", list(&kinds))
        }
        Kind::Opaque(_) => "a value in its own format".to_owned(),
    }
}

/// An example of blocks that can go here, if any can.
fn blocks(reach: Reach<'_>, rule: &Children) -> Option<String> {
    if reach.takes(&rule.accepts, "paragraph") {
        return Some("[\"Plain text\"]".to_owned());
    }
    let decl = reach.first_accepted(&rule.accepts)?;
    let (name, version) = (&decl.name, decl.current());
    Some(format!("[{{ \"type\": \"{name}@{version}\", … }}]"))
}

/// Whether a part can be written as a string here. The string is a paragraph.
pub(crate) fn takes_string(reach: Reach<'_>, rule: &Parts) -> bool {
    let mut fields = rule.fields.iter();
    fields.any(|field| {
        rule.short.as_ref() == Some(&field.name)
            && matches!(&field.kind, Kind::Children(child) if reach.takes(&child.accepts, "paragraph"))
    })
}

/// An example part: the short form, or its required fields.
fn part(reach: Reach<'_>, rule: &Parts) -> String {
    if takes_string(reach, rule) {
        return "\"Plain text\"".to_owned();
    }
    let id = rule.ids.required.then(|| "\"id\": \"…\"".to_owned());
    // Where a string can't go, show the field it would have stood for.
    let shown = |field: &&Field| field.required || rule.short.as_ref() == Some(&field.name);
    let fields = rule.fields.iter().filter(shown).map(|field| {
        let value = match &field.kind {
            Kind::Children(child) => blocks(reach, child),
            Kind::Text(_) | Kind::Inline(_) => Some("\"Plain text\"".to_owned()),
            _ => None,
        };
        let value = value.unwrap_or_else(|| "…".to_owned());
        format!("\"{}\": {value}", field.name)
    });
    let members: Vec<_> = id.into_iter().chain(fields).collect();
    if members.is_empty() {
        "{ … }".to_owned()
    } else {
        format!("{{ {} }}", members.join(", "))
    }
}

/// The exact replacement, where the value makes the intent plain.
fn fix(reach: Reach<'_>, kind: &Kind, value: &Value) -> Option<String> {
    match (kind, value) {
        (Kind::Children(rule), Value::String(words)) => reach
            .takes(&rule.accepts, "paragraph")
            .then(|| replace(words, |string| format!("Write [{string}]"))),
        (Kind::Children(_) | Kind::Parts(_) | Kind::Inline(_), Value::Object(_)) => {
            Some("Put this object in an array: [{ … }].".to_owned())
        }
        (Kind::Integer(integer), Value::String(words)) => {
            let number = words.parse::<i64>().ok()?;
            let inside = integer.range.contains(&number);
            inside.then(|| format!("Write {number}, without quotes."))
        }
        (Kind::Flag, Value::String(words)) if words == "true" => {
            Some("Write true, without quotes.".to_owned())
        }
        (Kind::Text(_), Value::Number(number)) => Some(format!("Write \"{number}\", in quotes.")),
        (Kind::Text(_), Value::Array(_)) => {
            Some("It can't hold styles, links or blocks.".to_owned())
        }
        (Kind::Set(_), Value::String(word)) => {
            Some(replace(word, |string| format!("Write [{string}]")))
        }
        (Kind::Media(_), Value::String(id)) if id.starts_with("media:") => {
            Some("Write only the ID, without \"media:\".".to_owned())
        }
        _ => None,
    }
}

/// The object a part written as a string stands for, when it has no short form.
pub(crate) fn long_part(reach: Reach<'_>, rule: &Parts, words: &str) -> String {
    let takes_text = |field: &&Field| match &field.kind {
        Kind::Children(child) => reach.takes(&child.accepts, "paragraph"),
        Kind::Text(_) | Kind::Inline(_) => true,
        _ => false,
    };
    let mut fields = rule.fields.iter().filter(takes_text);
    match (fields.next(), fields.next()) {
        (Some(field), None) if !rule.ids.required => replace(words, |string| {
            let value = match field.kind {
                Kind::Children(_) => format!("[{string}]"),
                _ => string.to_owned(),
            };
            format!("Write this as the object {{ \"{}\": {value} }}", field.name)
        }),
        _ => format!("Write this as an object, such as {}.", part(reach, rule)),
    }
}

/// Names the fields an object takes.
pub(crate) fn takes(reserved: &[&str], fields: &[Field]) -> String {
    let names: Vec<_> = reserved
        .iter()
        .copied()
        .chain(fields.iter().map(|field| field.name.as_str()))
        .collect();
    list(&names)
}

/// The keys of `map` that aren't declared, least first so every host agrees.
pub(crate) fn undeclared<'m>(
    map: &'m Map<String, Value>,
    reserved: &[&str],
    fields: &[Field],
) -> Option<&'m String> {
    map.keys()
        .filter(|key| {
            !reserved.contains(&key.as_str()) && !fields.iter().any(|field| field.name == **key)
        })
        .min()
}

/// Says to write `words` in a new place. `fix` is given them as a JSON string,
/// or a stand-in if they are long, so a fix never shows only some of them.
pub(crate) fn replace(words: &str, fix: impl FnOnce(&str) -> String) -> String {
    const MOST: usize = 80;
    if scalar_len(words) <= MOST {
        return fix(&Value::from(words).to_string()) + ".";
    }
    fix("\"…\"") + ", where … is all of this text, unchanged."
}

/// Quoted words with commas, cut short if there are many.
pub(crate) fn list<S: AsRef<str>>(words: &[S]) -> String {
    const MOST: usize = 24;
    let mut text = words
        .iter()
        .take(MOST)
        .map(|word| format!("\"{}\"", word.as_ref()))
        .collect::<Vec<_>>()
        .join(", ");
    if let Some(more @ 1..) = words.len().checked_sub(MOST) {
        text.push_str(&format!(" and {more} more"));
    }
    text
}
