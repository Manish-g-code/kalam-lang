// Kalam lexer: turns source text into tokens, keeping line and column for each one.

export class KalamSyntaxError extends Error {
  constructor(message, line, col) {
    super(message);
    this.name = 'KalamSyntaxError';
    this.line = line;
    this.col = col;
  }
}

const KEYWORDS = new Set([
  'let', 'fn', 'if', 'else', 'while', 'for', 'return', 'break', 'continue', 'true', 'false',
]);

const TWO_CHAR_OPS = new Set(['==', '!=', '<=', '>=', '&&', '||']);
const ONE_CHAR_OPS = new Set('+-*/%=<>!'.split(''));
const PUNCTUATION = new Set('(){}[],;:'.split(''));

function isDigit(ch) {
  return ch >= '0' && ch <= '9';
}

function isIdentStart(ch) {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
}

function isIdentPart(ch) {
  return isIdentStart(ch) || isDigit(ch);
}

export function tokenize(source) {
  const tokens = [];
  const n = source.length;
  let i = 0;
  let line = 1;
  let col = 1;

  while (i < n) {
    const ch = source[i];

    if (ch === '\n') { i++; line++; col = 1; continue; }
    if (ch === ' ' || ch === '\t' || ch === '\r') { i++; col++; continue; }

    // A comment runs to the end of the line.
    if (ch === '/' && source[i + 1] === '/') {
      while (i < n && source[i] !== '\n') { i++; col++; }
      continue;
    }

    // Number: digits, optional underscores, optional decimal part.
    if (isDigit(ch)) {
      const startLine = line, startCol = col, start = i;
      while (i < n && (isDigit(source[i]) || source[i] === '_')) { i++; col++; }
      if (source[i] === '.' && isDigit(source[i + 1])) {
        i++; col++;
        while (i < n && isDigit(source[i])) { i++; col++; }
      }
      const text = source.slice(start, i);
      tokens.push({
        type: 'number', value: Number(text.replace(/_/g, '')), text,
        line: startLine, col: startCol, start, end: i,
      });
      continue;
    }

    // String: double quotes only, escapes allowed, must close on the same line.
    if (ch === '"') {
      const startLine = line, startCol = col, start = i;
      i++; col++;
      let out = '';
      let closed = false;
      while (i < n) {
        const d = source[i];
        if (d === '"') { i++; col++; closed = true; break; }
        if (d === '\n') break;
        if (d === '\\') {
          const e = source[i + 1];
          const escapes = { n: '\n', t: '\t', '"': '"', '\\': '\\' };
          if (e === undefined || !(e in escapes)) {
            throw new KalamSyntaxError(`unknown escape "\\${e ?? ''}" inside a string`, line, col);
          }
          out += escapes[e];
          i += 2; col += 2;
          continue;
        }
        out += d; i++; col++;
      }
      if (!closed) {
        throw new KalamSyntaxError('this string never closes. Put the closing " on the same line', startLine, startCol);
      }
      tokens.push({
        type: 'string', value: out, text: source.slice(start, i),
        line: startLine, col: startCol, start, end: i,
      });
      continue;
    }

    if (ch === "'") {
      throw new KalamSyntaxError('strings use double quotes, like "hello"', line, col);
    }

    // Identifier or keyword.
    if (isIdentStart(ch)) {
      const startLine = line, startCol = col, start = i;
      while (i < n && isIdentPart(source[i])) { i++; col++; }
      const word = source.slice(start, i);
      tokens.push({
        type: KEYWORDS.has(word) ? 'keyword' : 'ident', value: word, text: word,
        line: startLine, col: startCol, start, end: i,
      });
      continue;
    }

    // Operators and punctuation.
    const two = source.slice(i, i + 2);
    if (TWO_CHAR_OPS.has(two)) {
      tokens.push({ type: 'op', value: two, text: two, line, col, start: i, end: i + 2 });
      i += 2; col += 2;
      continue;
    }
    if (ONE_CHAR_OPS.has(ch)) {
      tokens.push({ type: 'op', value: ch, text: ch, line, col, start: i, end: i + 1 });
      i++; col++;
      continue;
    }
    if (PUNCTUATION.has(ch)) {
      tokens.push({ type: ch, value: ch, text: ch, line, col, start: i, end: i + 1 });
      i++; col++;
      continue;
    }
    if (ch === '&' || ch === '|') {
      throw new KalamSyntaxError(`use "${ch}${ch}" instead of a single "${ch}"`, line, col);
    }
    throw new KalamSyntaxError(`unexpected character "${ch}"`, line, col);
  }

  tokens.push({ type: 'eof', value: '', text: '', line, col, start: n, end: n });
  return tokens;
}
