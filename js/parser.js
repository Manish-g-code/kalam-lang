// Kalam parser: recursive descent. Tokens in, syntax tree out.
// Each parse function handles one level of precedence, from low to high.

import { tokenize, KalamSyntaxError } from './lexer.js';

function describe(tok) {
  if (tok.type === 'eof') return 'end of file';
  if (tok.type === 'string') return 'a string';
  if (tok.type === 'number') return `the number ${tok.value}`;
  return `"${tok.text}"`;
}

export function parse(source) {
  const tokens = tokenize(source);
  let pos = 0;

  const peek = (k = 0) => tokens[Math.min(pos + k, tokens.length - 1)];
  const at = (type, value) => {
    const t = peek();
    return t.type === type && (value === undefined || t.value === value);
  };
  const next = () => tokens[pos++];
  const take = (type) => (at(type) ? tokens[pos++] : null);
  const expect = (type, what) => {
    if (!at(type)) {
      const t = peek();
      throw new KalamSyntaxError(`expected ${what}, found ${describe(t)}`, t.line, t.col);
    }
    return next();
  };
  const expectName = (what) => {
    const t = peek();
    if (t.type === 'ident') return next();
    if (t.type === 'keyword') {
      throw new KalamSyntaxError(`expected ${what}, found the keyword "${t.value}" (pick another name)`, t.line, t.col);
    }
    throw new KalamSyntaxError(`expected ${what}, found ${describe(t)}`, t.line, t.col);
  };

  // ---------- statements ----------

  function parseProgram() {
    const body = [];
    while (!at('eof')) body.push(parseStatement());
    return { type: 'Program', body, line: 1, col: 1 };
  }

  function parseBlock(what) {
    const open = expect('{', `"{" to start ${what}`);
    const body = [];
    while (!at('}') && !at('eof')) body.push(parseStatement());
    if (at('eof')) {
      throw new KalamSyntaxError('this block never closes. Add the "}"', open.line, open.col);
    }
    next();
    return { type: 'Block', body, line: open.line, col: open.col };
  }

  function requireBlock(word) {
    if (!at('{')) {
      const t = peek();
      throw new KalamSyntaxError(`put the ${word} body in braces, like: ${word} ( ... ) { ... }`, t.line, t.col);
    }
    return parseBlock(`the ${word} body`);
  }

  function parseStatement() {
    const t = peek();
    if (at('keyword', 'let')) return parseLet();
    if (at('keyword', 'fn')) return parseFnDecl();
    if (at('keyword', 'if')) return parseIf();
    if (at('keyword', 'while')) return parseWhile();
    if (at('keyword', 'for')) return parseFor();
    if (at('keyword', 'return')) return parseReturn();
    if (at('keyword', 'break')) {
      next();
      expect(';', '";" after break');
      return { type: 'Break', line: t.line, col: t.col };
    }
    if (at('keyword', 'continue')) {
      next();
      expect(';', '";" after continue');
      return { type: 'Continue', line: t.line, col: t.col };
    }
    if (at('keyword', 'else')) {
      throw new KalamSyntaxError('"else" has no "if" before it', t.line, t.col);
    }
    if (at('{')) return parseBlock('this block');

    const expr = parseExpression();
    expect(';', '";" at the end of this line');
    return { type: 'ExpressionStatement', expr, line: t.line, col: t.col };
  }

  function parseLet() {
    const kw = next();
    const nameTok = expectName('a variable name after let');
    if (at(';') || at('eof')) {
      throw new KalamSyntaxError(`give "${nameTok.value}" a starting value, like: let ${nameTok.value} = 0;`, peek().line, peek().col);
    }
    const eq = peek();
    if (!(eq.type === 'op' && eq.value === '=')) {
      throw new KalamSyntaxError(`expected "=" after "${nameTok.value}", found ${describe(eq)}`, eq.line, eq.col);
    }
    next();
    const value = parseExpression();
    expect(';', '";" after the value');
    return { type: 'Let', name: nameTok.value, value, line: kw.line, col: kw.col };
  }

  function parseParams() {
    expect('(', '"(" after the function name');
    const params = [];
    if (!at(')')) {
      while (true) {
        const p = expectName('a parameter name');
        if (params.includes(p.value)) {
          throw new KalamSyntaxError(`parameter "${p.value}" appears twice`, p.line, p.col);
        }
        params.push(p.value);
        if (take(',')) continue;
        break;
      }
    }
    expect(')', '")" after the parameters');
    return params;
  }

  function parseFnDecl() {
    const kw = next();
    const nameTok = expectName('a function name after fn');
    const params = parseParams();
    const body = requireBlock('function');
    return { type: 'FnDecl', name: nameTok.value, params, body, line: kw.line, col: kw.col };
  }

  function parseIf() {
    const kw = next();
    expect('(', '"(" after if');
    const test = parseExpression();
    expect(')', '")" after the if condition');
    const consequent = requireBlock('if');
    let alternate = null;
    if (at('keyword', 'else')) {
      next();
      alternate = at('keyword', 'if') ? parseIf() : requireBlock('else');
    }
    return { type: 'If', test, consequent, alternate, line: kw.line, col: kw.col };
  }

  function parseWhile() {
    const kw = next();
    expect('(', '"(" after while');
    const test = parseExpression();
    expect(')', '")" after the while condition');
    const body = requireBlock('while');
    return { type: 'While', test, body, line: kw.line, col: kw.col };
  }

  function parseFor() {
    const kw = next();
    expect('(', '"(" after for');
    let init = null;
    if (at('keyword', 'let')) {
      init = parseLet();
    } else if (!take(';')) {
      const e = parseExpression();
      init = { type: 'ExpressionStatement', expr: e, line: e.line, col: e.col };
      expect(';', '";" after the for setup');
    }
    let test = null;
    if (!at(';')) test = parseExpression();
    expect(';', '";" after the loop condition');
    let update = null;
    if (!at(')')) update = parseExpression();
    expect(')', '")" after the for header');
    const body = requireBlock('for');
    return { type: 'For', init, test, update, body, line: kw.line, col: kw.col };
  }

  function parseReturn() {
    const kw = next();
    let value = null;
    if (!at(';')) value = parseExpression();
    expect(';', '";" after return');
    return { type: 'Return', value, line: kw.line, col: kw.col };
  }

  // ---------- expressions ----------

  function parseExpression() {
    return parseAssignment();
  }

  function parseAssignment() {
    const left = parseOr();
    if (at('op', '=')) {
      next();
      const value = parseAssignment();
      if (left.type !== 'Ident' && left.type !== 'Index') {
        throw new KalamSyntaxError('only a variable, or something like arr[0] or map["a"], can be on the left of "="', left.line, left.col);
      }
      return { type: 'Assign', target: left, value, line: left.line, col: left.col };
    }
    return left;
  }

  function parseBinary(nextFn, ops, type = 'Binary') {
    let left = nextFn();
    while (peek().type === 'op' && ops.includes(peek().value)) {
      const op = next();
      const right = nextFn();
      left = { type, op: op.value, left, right, line: left.line, col: left.col };
    }
    return left;
  }

  const parseOr = () => parseBinary(parseAnd, ['||'], 'Logical');
  const parseAnd = () => parseBinary(parseEquality, ['&&'], 'Logical');
  const parseEquality = () => parseBinary(parseComparison, ['==', '!=']);
  const parseComparison = () => parseBinary(parseTerm, ['<', '<=', '>', '>=']);
  const parseTerm = () => parseBinary(parseFactor, ['+', '-']);
  const parseFactor = () => parseBinary(parseUnary, ['*', '/', '%']);

  function parseUnary() {
    if (at('op', '!') || at('op', '-')) {
      const t = next();
      const arg = parseUnary();
      return { type: 'Unary', op: t.value, arg, line: t.line, col: t.col };
    }
    return parsePostfix();
  }

  function parsePostfix() {
    let expr = parsePrimary();
    while (true) {
      if (at('(')) {
        next();
        const args = [];
        if (!at(')')) {
          while (true) {
            args.push(parseExpression());
            if (take(',')) continue;
            break;
          }
        }
        expect(')', '")" after the arguments');
        expr = { type: 'Call', callee: expr, args, line: expr.line, col: expr.col };
      } else if (at('[')) {
        next();
        const index = parseExpression();
        expect(']', '"]" after the index');
        expr = { type: 'Index', object: expr, index, line: expr.line, col: expr.col };
      } else {
        break;
      }
    }
    return expr;
  }

  function parsePrimary() {
    const t = peek();
    if (t.type === 'number' || t.type === 'string') {
      next();
      return { type: 'Literal', value: t.value, line: t.line, col: t.col };
    }
    if (at('keyword', 'true') || at('keyword', 'false')) {
      next();
      return { type: 'Literal', value: t.value === 'true', line: t.line, col: t.col };
    }
    if (t.type === 'ident') {
      next();
      return { type: 'Ident', name: t.value, line: t.line, col: t.col };
    }
    if (at('(')) {
      next();
      const inner = parseExpression();
      expect(')', '")" to close the bracket');
      return inner;
    }
    if (at('[')) {
      next();
      const items = [];
      if (!at(']')) {
        while (true) {
          items.push(parseExpression());
          if (take(',')) continue;
          break;
        }
      }
      expect(']', '"]" after the list items');
      return { type: 'ArrayLiteral', items, line: t.line, col: t.col };
    }
    if (at('{')) {
      next();
      const entries = [];
      if (!at('}')) {
        while (true) {
          const keyTok = peek();
          if (keyTok.type !== 'string') {
            throw new KalamSyntaxError(`map keys must be strings, like {"name": 1}. Found ${describe(keyTok)}`, keyTok.line, keyTok.col);
          }
          next();
          expect(':', '":" after the key');
          const value = parseExpression();
          entries.push([keyTok.value, value]);
          if (take(',')) continue;
          break;
        }
      }
      expect('}', '"}" to close this map');
      return { type: 'MapLiteral', entries, line: t.line, col: t.col };
    }
    if (at('keyword', 'fn')) {
      next();
      const params = parseParams();
      const body = requireBlock('function');
      return { type: 'FnExpr', params, body, line: t.line, col: t.col };
    }
    throw new KalamSyntaxError(`expected a value here, found ${describe(t)}`, t.line, t.col);
  }

  return parseProgram();
}
