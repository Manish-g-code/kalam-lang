// Kalam interpreter: walks the syntax tree and records a snapshot before every
// statement. Stepping forwards or backwards is then a single array index.

import { parse } from './parser.js';
import { KalamSyntaxError } from './lexer.js';

export class KalamError extends Error {
  constructor(message, line, col) {
    super(message);
    this.name = 'KalamError';
    this.line = line;
    this.col = col;
  }
}

export const LIMITS = { maxSteps: 50000, maxDepth: 200 };

class Env {
  constructor(parent, label) {
    this.parent = parent;
    this.label = label;
    this.vars = new Map();
  }

  find(name) {
    for (let e = this; e; e = e.parent) {
      if (e.vars.has(name)) return e;
    }
    return null;
  }
}

export function typeOf(v) {
  if (v === null) return 'nil';
  if (Array.isArray(v)) return 'array';
  if (v instanceof Map) return 'map';
  if (typeof v === 'object' && v !== null && typeof v.kind === 'string') return 'function';
  return typeof v; // number, string, boolean
}

// "a number", "an array" — so error messages read like English.
function art(t) {
  return t === 'array' ? 'an array' : 'a ' + t;
}

function isTruthy(v) {
  if (v === null) return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0 && !Number.isNaN(v);
  if (typeof v === 'string') return v.length > 0;
  return true; // arrays, maps and functions are always truthy
}

function formatNumber(x) {
  if (Object.is(x, -0)) return '0';
  if (Number.isInteger(x)) return String(x);
  const rounded = Math.round(x * 1e6) / 1e6;
  return String(rounded);
}

// How a value looks inside the variables panel.
export function repr(value, depth = 0, seen = new Set()) {
  const t = typeOf(value);
  if (t === 'nil') return 'nil';
  if (t === 'number') return formatNumber(value);
  if (t === 'string') return JSON.stringify(value);
  if (t === 'boolean') return value ? 'true' : 'false';
  if (t === 'function') {
    if (value.kind === 'builtin') return `fn ${value.name}`;
    const name = value.name ? ` ${value.name}` : '';
    return `fn${name}(${value.params.join(', ')})`;
  }
  if (t === 'array' || t === 'map') {
    if (seen.has(value) || depth > 3) return t === 'array' ? '[...]' : '{...}';
    seen.add(value);
    let out;
    if (t === 'array') {
      const shown = value.slice(0, 40).map((v) => repr(v, depth + 1, seen));
      if (value.length > 40) shown.push(`... ${value.length - 40} more`);
      out = '[' + shown.join(', ') + ']';
    } else {
      const parts = [];
      let count = 0;
      for (const [k, v] of value) {
        if (count === 40) { parts.push(`... ${value.size - 40} more`); break; }
        parts.push(JSON.stringify(k) + ': ' + repr(v, depth + 1, seen));
        count++;
      }
      out = '{' + parts.join(', ') + '}';
    }
    seen.delete(value);
    return out;
  }
  return String(value);
}

// How a value looks when printed.
export function display(value) {
  if (typeof value === 'string') return value;
  return repr(value);
}

function editDistance(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, r) => [r, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) dp[0][j] = j;
  for (let r = 1; r <= m; r++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[r - 1] === b[j - 1] ? 0 : 1;
      dp[r][j] = Math.min(dp[r - 1][j] + 1, dp[r][j - 1] + 1, dp[r - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function suggestName(name, env, ctx) {
  if (name.length < 3) return null;
  const maxDist = name.length >= 5 ? 2 : 1;
  const names = new Set();
  for (let e = env; e; e = e.parent) {
    for (const k of e.vars.keys()) names.add(k);
  }
  for (const f of ctx.frames) {
    for (let e = f.env; e && e !== ctx.global; e = e.parent) {
      for (const k of e.vars.keys()) names.add(k);
    }
  }
  let best = null;
  let bestDist = maxDist + 1;
  for (const cand of names) {
    if (cand === name) continue;
    const d = editDistance(name, cand);
    if (d < bestDist) { bestDist = d; best = cand; }
  }
  return best;
}

class Context {
  constructor() {
    this.ticks = [];
    this.output = [];
    this.frames = [];
    this.global = null;
    this.steps = 0;
    this.callSerial = 0;
  }

  scopeOf(env) {
    const hidden = env.hidden || new Set();
    return {
      label: env.label,
      vars: Array.from(env.vars).filter(([name]) => !hidden.has(name)).map(([name, value]) => [name, repr(value)]),
    };
  }

  snap(line, col, kind, error) {
    const frames = [];
    for (let k = this.frames.length - 1; k >= 0; k--) {
      const f = this.frames[k];
      const scopes = [];
      for (let e = f.env; e && e !== this.global; e = e.parent) scopes.push(this.scopeOf(e));
      frames.push({ id: f.id, name: f.name, callLine: f.callLine, scopes });
    }
    return {
      kind,
      line,
      col,
      error: error || null,
      outputCount: this.output.length,
      frames,
      globals: this.scopeOf(this.global).vars,
    };
  }
}

function tickAt(node, ctx) {
  ctx.steps++;
  if (ctx.steps > LIMITS.maxSteps) {
    throw new KalamError(`step limit reached (${LIMITS.maxSteps}). Maybe there is an endless loop?`, node.line, node.col);
  }
  ctx.ticks.push(ctx.snap(node.line, node.col, 'stmt', null));
}

// ---------- statements ----------

function execBlock(stmts, env, ctx) {
  for (const s of stmts) {
    const sig = execStmt(s, env, ctx);
    if (sig) return sig;
  }
  return undefined;
}

function execStmt(node, env, ctx) {
  tickAt(node, ctx);

  switch (node.type) {
    case 'Let': {
      const value = evalExpr(node.value, env, ctx);
      env.vars.set(node.name, value);
      return undefined;
    }
    case 'FnDecl': {
      env.vars.set(node.name, {
        kind: 'fn', name: node.name, params: node.params, body: node.body, env,
      });
      return undefined;
    }
    case 'ExpressionStatement': {
      evalExpr(node.expr, env, ctx);
      return undefined;
    }
    case 'Block':
      return execBlock(node.body, env, ctx);
    case 'If': {
      const cond = evalExpr(node.test, env, ctx);
      if (isTruthy(cond)) return execBlock(node.consequent.body, env, ctx);
      if (!node.alternate) return undefined;
      if (node.alternate.type === 'If') return execStmt(node.alternate, env, ctx);
      return execBlock(node.alternate.body, env, ctx);
    }
    case 'While': {
      // The tick at the top of execStmt checked the condition once already.
      while (true) {
        const cond = evalExpr(node.test, env, ctx);
        if (!isTruthy(cond)) break;
        const sig = execBlock(node.body.body, env, ctx);
        if (sig) {
          if (sig.sig === 'return') return sig;
          if (sig.sig === 'break') break;
          // continue: fall through to the next condition check
        }
        tickAt(node, ctx);
      }
      return undefined;
    }
    case 'For': {
      if (node.init) {
        if (node.init.type === 'Let') {
          env.vars.set(node.init.name, evalExpr(node.init.value, env, ctx));
        } else {
          evalExpr(node.init.expr, env, ctx);
        }
      }
      while (true) {
        if (node.test) {
          const cond = evalExpr(node.test, env, ctx);
          if (!isTruthy(cond)) break;
        }
        const sig = execBlock(node.body.body, env, ctx);
        if (sig) {
          if (sig.sig === 'return') return sig;
          if (sig.sig === 'break') break;
        }
        if (node.update) evalExpr(node.update, env, ctx);
        tickAt(node, ctx);
      }
      return undefined;
    }
    case 'Return': {
      const value = node.value ? evalExpr(node.value, env, ctx) : null;
      return { sig: 'return', value, node };
    }
    case 'Break':
      return { sig: 'break', node };
    case 'Continue':
      return { sig: 'continue', node };
    default:
      throw new KalamError(`unknown statement "${node.type}"`, node.line, node.col);
  }
}

// ---------- expressions ----------

function evalExpr(node, env, ctx) {
  switch (node.type) {
    case 'Literal':
      return node.value;
    case 'Ident': {
      const found = env.find(node.name);
      if (!found) {
        const hint = suggestName(node.name, env, ctx);
        const tail = hint ? `. Did you mean "${hint}"?` : '. Declare it first with let';
        throw new KalamError(`"${node.name}" is not defined${tail}`, node.line, node.col);
      }
      return found.vars.get(node.name);
    }
    case 'ArrayLiteral':
      return node.items.map((item) => evalExpr(item, env, ctx));
    case 'MapLiteral': {
      const map = new Map();
      for (const [k, v] of node.entries) map.set(k, evalExpr(v, env, ctx));
      return map;
    }
    case 'FnExpr':
      return { kind: 'fn', name: '', params: node.params, body: node.body, env };
    case 'Unary': {
      const v = evalExpr(node.arg, env, ctx);
      if (node.op === '!') return !isTruthy(v);
      if (typeof v !== 'number') {
        throw new KalamError(`cannot put a minus in front of ${art(typeOf(v))}`, node.line, node.col);
      }
      return -v;
    }
    case 'Logical': {
      const left = evalExpr(node.left, env, ctx);
      if (node.op === '&&') {
        return isTruthy(left) ? isTruthy(evalExpr(node.right, env, ctx)) : false;
      }
      return isTruthy(left) ? true : isTruthy(evalExpr(node.right, env, ctx));
    }
    case 'Binary':
      return evalBinary(node, env, ctx);
    case 'Index': {
      const obj = evalExpr(node.object, env, ctx);
      const idx = evalExpr(node.index, env, ctx);
      return indexValue(obj, idx, node);
    }
    case 'Assign':
      return evalAssign(node, env, ctx);
    case 'Call':
      return evalCall(node, env, ctx);
    default:
      throw new KalamError(`unknown expression "${node.type}"`, node.line, node.col);
  }
}

const VERB = { '-': 'subtract', '*': 'multiply', '/': 'divide', '%': 'take a remainder of' };

function evalBinary(node, env, ctx) {
  const a = evalExpr(node.left, env, ctx);
  const b = evalExpr(node.right, env, ctx);
  const op = node.op;
  const line = node.line, col = node.col;

  switch (op) {
    case '+': {
      if (typeof a === 'number' && typeof b === 'number') return a + b;
      if (typeof a === 'string' || typeof b === 'string') {
        const simple = (v) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
        if (!simple(a) || !simple(b)) {
          throw new KalamError(`cannot join ${art(typeOf(a))} and ${art(typeOf(b))} with "+"`, line, col);
        }
        const side = (v) => (typeof v === 'number' ? formatNumber(v) : String(v));
        return side(a) + side(b);
      }
      throw new KalamError(`cannot add ${art(typeOf(a))} and ${art(typeOf(b))}`, line, col);
    }
    case '-':
    case '*':
    case '/':
    case '%': {
      if (typeof a !== 'number' || typeof b !== 'number') {
        throw new KalamError(`cannot ${VERB[op]} ${art(typeOf(a))} and ${art(typeOf(b))}`, line, col);
      }
      if ((op === '/' || op === '%') && b === 0) {
        throw new KalamError(op === '/' ? 'division by zero' : 'cannot take a remainder with 0', line, col);
      }
      if (op === '-') return a - b;
      if (op === '*') return a * b;
      if (op === '/') return a / b;
      return a % b;
    }
    case '<':
    case '<=':
    case '>':
    case '>=': {
      const bothNumbers = typeof a === 'number' && typeof b === 'number';
      const bothStrings = typeof a === 'string' && typeof b === 'string';
      if (!bothNumbers && !bothStrings) {
        throw new KalamError(`cannot compare ${art(typeOf(a))} and ${art(typeOf(b))} with "${op}"`, line, col);
      }
      if (op === '<') return a < b;
      if (op === '<=') return a <= b;
      if (op === '>') return a > b;
      return a >= b;
    }
    case '==':
      return a === b;
    case '!=':
      return a !== b;
    default:
      throw new KalamError(`unknown operator "${op}"`, line, col);
  }
}

function rangeError(what, idx, length, line, col) {
  if (length === 0) {
    return new KalamError(`index ${idx} is out of range. The ${what} is empty`, line, col);
  }
  const last = length - 1;
  const word = what === 'array' ? 'item' : 'character';
  return new KalamError(
    `index ${idx} is out of range. The ${what} has ${length} ${word}${length === 1 ? '' : 's'} (valid indexes: 0 to ${last})`,
    line, col,
  );
}

function indexValue(obj, idx, node) {
  const line = node.line, col = node.col;
  if (Array.isArray(obj)) {
    if (typeof idx !== 'number' || !Number.isInteger(idx)) {
      throw new KalamError(`an array index must be a whole number, got ${repr(idx)}`, line, col);
    }
    if (idx < 0 || idx >= obj.length) throw rangeError('array', idx, obj.length, line, col);
    return obj[idx];
  }
  if (typeof obj === 'string') {
    if (typeof idx !== 'number' || !Number.isInteger(idx)) {
      throw new KalamError(`a string index must be a whole number, got ${repr(idx)}`, line, col);
    }
    if (idx < 0 || idx >= obj.length) throw rangeError('string', idx, obj.length, line, col);
    return obj[idx];
  }
  if (obj instanceof Map) {
    if (typeof idx !== 'string') {
      throw new KalamError(`map keys are strings, got ${repr(idx)}`, line, col);
    }
    if (!obj.has(idx)) {
      let tail = ' (the map is empty)';
      if (obj.size > 0) {
        const keys = Array.from(obj.keys()).slice(0, 6).map((k) => JSON.stringify(k)).join(', ');
        tail = `. Keys in it: ${keys}`;
      }
      throw new KalamError(`there is no key ${JSON.stringify(idx)} in this map${tail}`, line, col);
    }
    return obj.get(idx);
  }
  throw new KalamError(`cannot index ${art(typeOf(obj))}`, line, col);
}

function evalAssign(node, env, ctx) {
  const value = evalExpr(node.value, env, ctx);

  if (node.target.type === 'Ident') {
    const name = node.target.name;
    const found = env.find(name);
    if (!found) {
      const hint = suggestName(name, env, ctx);
      const tail = hint ? `. Did you mean "${hint}"?` : ` Declare it first: let ${name} = ...`;
      throw new KalamError(`"${name}" is not defined yet${tail}`, node.line, node.col);
    }
    found.vars.set(name, value);
    return value;
  }

  const obj = evalExpr(node.target.object, env, ctx);
  const idx = evalExpr(node.target.index, env, ctx);
  const line = node.line, col = node.col;

  if (Array.isArray(obj)) {
    if (typeof idx !== 'number' || !Number.isInteger(idx)) {
      throw new KalamError(`an array index must be a whole number, got ${repr(idx)}`, line, col);
    }
    if (idx < 0 || idx >= obj.length) {
      throw new KalamError(`index ${idx} is out of range, so nothing can be stored there. Use push(arr, value) to grow an array`, line, col);
    }
    obj[idx] = value;
    return value;
  }
  if (obj instanceof Map) {
    if (typeof idx !== 'string') {
      throw new KalamError(`map keys are strings, got ${repr(idx)}`, line, col);
    }
    obj.set(idx, value);
    return value;
  }
  throw new KalamError(`cannot store into ${art(typeOf(obj))}`, line, col);
}

function evalCall(node, env, ctx) {
  const callee = evalExpr(node.callee, env, ctx);
  const args = node.args.map((a) => evalExpr(a, env, ctx));

  if (typeof callee !== 'object' || callee === null || typeof callee.kind !== 'string') {
    throw new KalamError(`this is ${art(typeOf(callee))}, not a function, so it cannot be called`, node.line, node.col);
  }
  if (callee.kind === 'builtin') {
    return callee.fn(args, node, ctx);
  }

  const label = callee.name || 'anonymous function';
  if (args.length !== callee.params.length) {
    throw new KalamError(
      `${label} takes ${callee.params.length} argument${callee.params.length === 1 ? '' : 's'}, got ${args.length}`,
      node.line, node.col,
    );
  }
  if (ctx.frames.length >= LIMITS.maxDepth) {
    throw new KalamError(
      `too many nested calls (${LIMITS.maxDepth}). Check that the function reaches its base case`,
      node.line, node.col,
    );
  }

  const local = new Env(callee.env, callee.name || 'function');
  callee.params.forEach((p, i) => local.vars.set(p, args[i]));

  const frame = { id: ++ctx.callSerial, name: callee.name || 'anonymous', callLine: node.line, env: local };
  ctx.frames.push(frame);
  // No finally: if an error is thrown, the frame stays so the error snapshot shows the full stack.
  const sig = execBlock(callee.body.body, local, ctx);
  ctx.frames.pop();
  return sig && sig.sig === 'return' ? sig.value : null;
}

// ---------- built-ins ----------

function expectArgs(name, args, count, node) {
  if (args.length !== count) {
    throw new KalamError(`${name}() takes ${count} argument${count === 1 ? '' : 's'}, got ${args.length}`, node.line, node.col);
  }
}

function installBuiltins(env) {
  // Built-ins live in the global scope but stay out of the variables panel.
  env.hidden = new Set();
  const def = (name, fn) => {
    env.hidden.add(name);
    env.vars.set(name, { kind: 'builtin', name, fn });
  };

  def('print', (args, node, ctx) => {
    ctx.output.push(args.map(display).join(' '));
    return null;
  });

  def('len', (args, node) => {
    expectArgs('len', args, 1, node);
    const v = args[0];
    if (typeof v === 'string' || Array.isArray(v)) return v.length;
    if (v instanceof Map) return v.size;
    throw new KalamError(`len() works on strings, arrays and maps, not on ${art(typeOf(v))}`, node.line, node.col);
  });

  def('push', (args, node) => {
    expectArgs('push', args, 2, node);
    if (!Array.isArray(args[0])) {
      throw new KalamError(`push() needs an array, got ${art(typeOf(args[0]))}`, node.line, node.col);
    }
    args[0].push(args[1]);
    return null;
  });

  def('pop', (args, node) => {
    expectArgs('pop', args, 1, node);
    if (!Array.isArray(args[0])) {
      throw new KalamError(`pop() needs an array, got ${art(typeOf(args[0]))}`, node.line, node.col);
    }
    if (args[0].length === 0) throw new KalamError('pop() from an empty array', node.line, node.col);
    return args[0].pop();
  });

  def('keys', (args, node) => {
    expectArgs('keys', args, 1, node);
    if (!(args[0] instanceof Map)) {
      throw new KalamError(`keys() needs a map, got ${art(typeOf(args[0]))}`, node.line, node.col);
    }
    return Array.from(args[0].keys());
  });

  def('has', (args, node) => {
    expectArgs('has', args, 2, node);
    if (!(args[0] instanceof Map)) {
      throw new KalamError(`has() needs a map as its first argument, got ${art(typeOf(args[0]))}`, node.line, node.col);
    }
    if (typeof args[1] !== 'string') {
      throw new KalamError(`map keys are strings, got ${repr(args[1])}`, node.line, node.col);
    }
    return args[0].has(args[1]);
  });

  def('str', (args, node) => {
    expectArgs('str', args, 1, node);
    return display(args[0]);
  });

  def('num', (args, node) => {
    expectArgs('num', args, 1, node);
    const v = args[0];
    if (typeof v === 'number') return v;
    if (typeof v === 'string') {
      const n = Number(v.trim());
      if (v.trim() === '' || Number.isNaN(n)) {
        throw new KalamError(`num(${JSON.stringify(v)}) is not a number`, node.line, node.col);
      }
      return n;
    }
    throw new KalamError(`num() needs a string or a number, got ${art(typeOf(v))}`, node.line, node.col);
  });

  def('type', (args, node) => {
    expectArgs('type', args, 1, node);
    return typeOf(args[0]);
  });
}

// ---------- entry point ----------

function errorTick(err) {
  const error = { message: err.message, line: err.line, col: err.col };
  return { kind: 'error', line: err.line, col: err.col, error, outputCount: 0, frames: [], globals: [] };
}

// Runs a whole program. Never throws for problems in the user's code:
// syntax and runtime errors come back as the last recorded tick.
export function run(source) {
  let ast;
  try {
    ast = parse(source);
  } catch (e) {
    if (e instanceof KalamSyntaxError) {
      const tick = errorTick(e);
      return { ticks: [tick], output: [], error: tick.error };
    }
    throw e;
  }

  const ctx = new Context();
  ctx.global = new Env(null, 'global');
  installBuiltins(ctx.global);

  let finalError = null;
  try {
    const sig = execBlock(ast.body, ctx.global, ctx);
    if (sig) {
      const word = sig.sig;
      const where = word === 'return' ? 'a function' : 'a loop';
      throw new KalamError(`"${word}" only works inside ${where}`, sig.node.line, sig.node.col);
    }
    ctx.ticks.push(ctx.snap(1, 1, 'done', null));
  } catch (e) {
    if (e instanceof KalamError) {
      finalError = { message: e.message, line: e.line, col: e.col };
    } else {
      finalError = { message: 'the interpreter hit a problem it did not expect: ' + e.message, line: 1, col: 1 };
    }
    ctx.ticks.push(ctx.snap(finalError.line, finalError.col, 'error', finalError));
  }

  return { ticks: ctx.ticks, output: ctx.output, error: finalError };
}
