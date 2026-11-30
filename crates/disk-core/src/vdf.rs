//! Minimal parser for Valve KeyValues text (VDF/ACF).
//!
//! Only the subset used by Steam library and app manifests is supported:
//! nested objects and quoted/bare scalars. Based on the same grammar used by
//! Steam's `libraryfolders.vdf` and `appmanifest_*.acf`.

use std::fmt;

#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    Str(String),
    Object(Vec<(String, Value)>),
}

impl Value {
    pub fn get(&self, key: &str) -> Option<&Value> {
        let Value::Object(pairs) = self else {
            return None;
        };
        pairs
            .iter()
            .find(|(candidate, _)| candidate.eq_ignore_ascii_case(key))
            .map(|(_, value)| value)
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Value::Str(text) => Some(text),
            Value::Object(_) => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParseError {
    pub message: String,
    pub offset: usize,
}

impl fmt::Display for ParseError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} at byte {}", self.message, self.offset)
    }
}

impl std::error::Error for ParseError {}

#[derive(Clone, Debug, PartialEq)]
enum Token {
    Str(String),
    Open,
    Close,
}

fn tokenize(text: &str) -> Result<Vec<Token>, ParseError> {
    let bytes = text.as_bytes();
    let mut tokens = Vec::new();
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b' ' | b'\t' | b'\r' | b'\n' => index += 1,
            b'/' if bytes.get(index + 1) == Some(&b'/') => {
                while index < bytes.len() && bytes[index] != b'\n' {
                    index += 1;
                }
            }
            b'{' => {
                tokens.push(Token::Open);
                index += 1;
            }
            b'}' => {
                tokens.push(Token::Close);
                index += 1;
            }
            b'"' => {
                index += 1;
                let mut value = String::new();
                let mut closed = false;
                while index < bytes.len() {
                    match bytes[index] {
                        b'"' => {
                            closed = true;
                            index += 1;
                            break;
                        }
                        b'\\' => {
                            index += 1;
                            if index < bytes.len() {
                                match bytes[index] {
                                    b'n' => value.push('\n'),
                                    b't' => value.push('\t'),
                                    b'\\' => value.push('\\'),
                                    b'"' => value.push('"'),
                                    other => value.push(char::from(other)),
                                }
                                index += 1;
                            }
                        }
                        _ => {
                            let rest = &text[index..];
                            let character = rest.chars().next().unwrap_or('?');
                            value.push(character);
                            index += character.len_utf8();
                        }
                    }
                }
                if !closed {
                    return Err(ParseError {
                        message: "unterminated string".into(),
                        offset: index,
                    });
                }
                tokens.push(Token::Str(value));
            }
            _ => {
                let start = index;
                while index < bytes.len()
                    && !matches!(bytes[index], b' ' | b'\t' | b'\r' | b'\n' | b'{' | b'}')
                {
                    index += 1;
                }
                let value = text[start..index].trim().to_owned();
                if !value.is_empty() {
                    tokens.push(Token::Str(value));
                }
            }
        }
    }
    Ok(tokens)
}

struct Parser {
    tokens: Vec<Token>,
    position: usize,
}

impl Parser {
    fn parse_object(&mut self, until_close: bool) -> Result<Vec<(String, Value)>, ParseError> {
        let mut pairs = Vec::new();
        loop {
            match self.tokens.get(self.position) {
                None => {
                    if until_close {
                        return Err(ParseError {
                            message: "unexpected end of input".into(),
                            offset: 0,
                        });
                    }
                    return Ok(pairs);
                }
                Some(Token::Close) => {
                    self.position += 1;
                    if until_close {
                        return Ok(pairs);
                    }
                    return Err(ParseError {
                        message: "unexpected closing brace".into(),
                        offset: 0,
                    });
                }
                Some(Token::Open) => {
                    return Err(ParseError {
                        message: "unexpected opening brace".into(),
                        offset: 0,
                    });
                }
                Some(Token::Str(_)) => {
                    let key = match self.tokens.get(self.position) {
                        Some(Token::Str(key)) => key.clone(),
                        _ => unreachable!(),
                    };
                    self.position += 1;
                    let value = match self.tokens.get(self.position) {
                        Some(Token::Str(text)) => {
                            let text = text.clone();
                            self.position += 1;
                            Value::Str(text)
                        }
                        Some(Token::Open) => {
                            self.position += 1;
                            Value::Object(self.parse_object(true)?)
                        }
                        _ => {
                            return Err(ParseError {
                                message: format!("missing value for key `{key}`"),
                                offset: self.position,
                            });
                        }
                    };
                    pairs.push((key, value));
                }
            }
        }
    }
}

pub fn parse(text: &str) -> Result<Vec<(String, Value)>, ParseError> {
    let tokens = tokenize(text)?;
    let mut parser = Parser {
        tokens,
        position: 0,
    };
    parser.parse_object(false)
}

pub fn top_level<'a>(pairs: &'a [(String, Value)], key: &str) -> Option<&'a Value> {
    pairs
        .iter()
        .find(|(candidate, _)| candidate.eq_ignore_ascii_case(key))
        .map(|(_, value)| value)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ACF: &str = r#"
"AppState"
{
    "appid" "1091500"
    "name" "Cyberpunk 2077"
    "installdir" "Cyberpunk 2077"
    "SizeOnDisk" "70000000000"
}
"#;

    #[test]
    fn parses_app_manifest() {
        let pairs = parse(ACF).unwrap();
        let state = top_level(&pairs, "AppState").unwrap();
        assert_eq!(
            state.get("name").and_then(Value::as_str),
            Some("Cyberpunk 2077")
        );
        assert_eq!(
            state.get("installdir").and_then(Value::as_str),
            Some("Cyberpunk 2077")
        );
    }

    #[test]
    fn rejects_malformed_documents() {
        assert!(parse("\"key\" {").is_err());
        assert!(parse("\"unterminated").is_err());
    }

    #[test]
    fn handles_escaped_quotes() {
        let pairs = parse(r#""a" "say \"hi\"""#).unwrap();
        assert_eq!(pairs[0].1.as_str(), Some("say \"hi\""));
    }
}
