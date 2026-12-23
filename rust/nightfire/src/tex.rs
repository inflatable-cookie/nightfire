use crate::{markdown::Position, shape, Code};

pub(crate) fn warnings(words: &str) -> impl Iterator<Item = (usize, Code, String)> + '_ {
    let mut escaped = false;
    words.char_indices().filter_map(move |(offset, char)| {
        let warning = match char {
            '\t' => Some((Code::TexTab, shape::undoubled("t", "times"))),
            '$' if !escaped => Some((
                Code::TexDollar,
                r"Write \$ for a dollar sign inside TeX.".to_owned(),
            )),
            _ => None,
        };
        escaped = char == '\\' && !escaped;
        warning.map(|(code, detail)| (offset, code, detail))
    })
}

pub(crate) fn position(prefix: &str) -> Position {
    Position {
        line: prefix.bytes().filter(|byte| *byte == b'\n').count() + 1,
        column: prefix
            .rsplit('\n')
            .next()
            .unwrap_or_default()
            .chars()
            .count()
            + 1,
    }
}
