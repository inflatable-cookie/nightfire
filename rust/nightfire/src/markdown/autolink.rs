//! GitHub-style bare links, in text outside explicit links and code.

fn domain_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_')
}

fn url_end(url: &str) -> usize {
    let mut end = url
        .find(|c: char| c.is_whitespace() || c == '<')
        .unwrap_or(url.len());
    let candidate = &url[..end];
    let (open, close) = candidate.bytes().fold((0, 0), |(open, close), byte| {
        (
            open + usize::from(byte == b'('),
            close + usize::from(byte == b')'),
        )
    });
    let mut extra = close.saturating_sub(open);
    while let Some(&last) = url
        .as_bytes()
        .get(end.saturating_sub(1))
        .filter(|_| end != 0)
    {
        match last {
            b'?' | b'!' | b'.' | b',' | b':' | b'*' | b'_' | b'~' | b'\'' | b'"' => end -= 1,
            b')' if extra != 0 => {
                extra -= 1;
                end -= 1;
            }
            b';' => {
                end = match url[..end - 1].rsplit_once('&') {
                    Some((before, entity))
                        if !entity.is_empty()
                            && entity.bytes().all(|byte| byte.is_ascii_alphanumeric()) =>
                    {
                        before.len()
                    }
                    _ => end - 1,
                };
            }
            _ => break,
        }
    }
    end
}

fn url(tail: &str) -> Option<(&str, &'static str)> {
    let (host, prefix) = if let Some(host) = tail
        .strip_prefix("https://")
        .or_else(|| tail.strip_prefix("http://"))
    {
        (host, "")
    } else {
        (tail.starts_with("www.").then_some(tail)?, "http://")
    };
    let domain = host
        .split(|c| !domain_char(c))
        .next()?
        .trim_end_matches('.');
    let (before, last) = domain.rsplit_once('.')?;
    let second = before.rsplit('.').next()?;
    (!last.is_empty() && !second.is_empty() && !last.contains('_') && !second.contains('_'))
        .then(|| (&tail[..url_end(tail)], prefix))
}

fn email_char(c: char) -> bool {
    domain_char(c) || c == '+'
}

/// Visits each text run and address in order. A prefix supplies the scheme for
/// a bare domain or email while leaving the visible words untouched.
pub(super) fn split(mut text: &str, mut emit: impl FnMut(&str, Option<&str>)) {
    let mut offset = 0;
    let mut before = None;
    while offset < text.len() {
        let tail = &text[offset..];
        let first = tail.chars().next().unwrap_or_default();
        let boundary = before.is_none_or(|c: char| {
            c.is_whitespace() || matches!(c, '(' | '[' | '{' | '*' | '_' | '~')
        });
        let address = boundary.then(|| url(tail)).flatten();
        let mut step = first.len_utf8();
        let address = address.or_else(|| {
            if !email_char(first) || before.is_some_and(email_char) {
                return None;
            }
            let local = tail.find(|c| !email_char(c)).unwrap_or(tail.len());
            step = local;
            let host = tail[local..].strip_prefix('@')?;
            let end = host.find(|c| !domain_char(c)).unwrap_or(host.len());
            let domain = host[..end].trim_end_matches('.');
            let (start, last) = domain.rsplit_once('.')?;
            (!start.is_empty() && !last.is_empty() && !domain.ends_with(['-', '_']))
                .then_some((&tail[..local + 1 + domain.len()], "mailto:"))
        });
        if let Some((address, prefix)) = address {
            if offset != 0 {
                emit(&text[..offset], None);
            }
            emit(address, Some(prefix));
            text = &tail[address.len()..];
            offset = 0;
            before = address.chars().next_back();
        } else {
            offset += step;
            before = text[..offset].chars().next_back();
        }
    }
    if !text.is_empty() {
        emit(text, None);
    }
}
