// Runs the Kalam test suite with plain Node: node tests/run.mjs

import { run, repr, typeOf, LIMITS } from '../js/interpreter.js';
import { tokenize } from '../js/lexer.js';
import { parse } from '../js/parser.js';
import { EXAMPLES } from '../js/examples.js';

let passed = 0;
let failed = 0;

function check(cond, name) {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error('FAIL: ' + name);
  }
}

function eq(actual, expected, name) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  check(a === e, `${name}  (got ${a}, want ${e})`);
}

function out(src) {
  const r = run(src);
  if (r.error) throw new Error(`unexpected error: ${r.error.message} (line ${r.error.line})`);
  return r.output;
}

function err(src) {
  const r = run(src);
  if (!r.error) throw new Error('expected an error, but the program ran fine');
  return r.error;
}

// ---------- lexer ----------

{
  const toks = tokenize('let x = 42;');
  eq(toks.map((t) => t.type), ['keyword', 'ident', 'op', 'number', ';', 'eof'], 'lexer: token types');
  eq([toks[1].line, toks[1].col], [1, 5], 'lexer: identifier position');
  eq(toks[3].value, 42, 'lexer: number value');
  eq(tokenize('1_000 + 2.5').slice(0, 3).map((t) => t.value), [1000, '+', 2.5], 'lexer: underscores and decimals');
  eq(tokenize('"a\\nb"')[0].value, 'a\nb', 'lexer: escapes in strings');
  const comment = tokenize('// hello\n5');
  eq(comment[0].value, 5, 'lexer: comments are skipped');
  eq(comment[0].line, 2, 'lexer: line count after comment');
  check(tokenize('x == 1')[1].value === '==' && tokenize('x = 1')[1].value === '=', 'lexer: == and = are different');
  eq(tokenize('a').length, 2, 'lexer: eof token is added');
  try { tokenize('"never closes'); check(false, 'lexer: unterminated string throws'); }
  catch (e) { check(/never closes/.test(e.message), 'lexer: unterminated string message'); }
  try { tokenize("'hi'"); check(false, 'lexer: single quote throws'); }
  catch (e) { check(/double quotes/.test(e.message), 'lexer: single quote hint'); }
  try { tokenize('x & y'); check(false, 'lexer: single & throws'); }
  catch (e) { check(/&&/.test(e.message), 'lexer: single & hint'); }
  try { tokenize('x $ y'); check(false, 'lexer: unknown char throws'); }
  catch (e) { check(/unexpected character/.test(e.message), 'lexer: unknown char message'); }
}

// ---------- parser ----------

{
  const ast = parse('let x = 1 + 2 * 3;');
  eq(ast.body[0].type, 'Let', 'parser: let statement');
  const plus = ast.body[0].value;
  eq(plus.op, '+', 'parser: + is the top operator');
  eq(plus.right.op, '*', 'parser: * binds tighter than +');
  const cmp = parse('1 + 2 < 4;').body[0].expr;
  eq(cmp.type, 'Binary', 'parser: comparison is a binary node');
  eq(cmp.op, '<', 'parser: < is the top operator');
  eq(cmp.left.op, '+', 'parser: + binds tighter than <');
  const assign = parse('a = b = 2;').body[0].expr;
  eq([assign.type, assign.value.type], ['Assign', 'Assign'], 'parser: assignment is right associative');
  eq(parse('f(1)[0];').body[0].expr.type, 'Index', 'parser: call then index');
  eq(parse('let m = {"a": 1, "b": 2};').body[0].value.type, 'MapLiteral', 'parser: map literal');
  eq(err('let x = 1\nprint(x);').line, 2, 'parser: missing semicolon points at next line');
  check(/";"/.test(err('let x = 1\nprint(x);').message), 'parser: missing semicolon message');
  check(/braces/.test(err('if (1 > 0) print(1);').message), 'parser: if needs braces');
  check(/never closes/.test(err('fn f() {\n  return 1;').message), 'parser: unclosed block message');
  check(/starting value/.test(err('let x;').message), 'parser: let needs a value');
  check(/strings/.test(err('let m = {a: 1};').message), 'parser: map keys must be strings');
  check(/else/.test(err('else { print(1); }').message), 'parser: stray else message');
  check(/twice/.test(err('fn f(a, a) { return a; }').message), 'parser: duplicate parameter');
  check(err('let x = ;').line === 1, 'parser: error line number');
  eq(parse('let x = (1 + 2) * 3;').body[0].value.op, '*', 'parser: brackets override precedence');
}

// ---------- values, operators ----------

eq(out('print(1 + 2 * 3);'), ['7'], 'arith: precedence');
eq(out('print((1 + 2) * 3);'), ['9'], 'arith: brackets');
eq(out('print(7 / 2);'), ['3.5'], 'arith: division is not integer division');
eq(out('print(10 % 3);'), ['1'], 'arith: remainder');
eq(out('print(-5 + 2);'), ['-3'], 'arith: unary minus');
eq(out('print(1 / 3 * 3);'), ['1'], 'arith: display rounds tiny errors');
eq(out('print("hi " + "there");'), ['hi there'], 'strings: concatenation');
eq(out('print("n = " + 5);'), ['n = 5'], 'strings: number joins a string');
eq(out('print(len("hello"));'), ['5'], 'strings: len');
eq(out('print("hello"[1]);'), ['e'], 'strings: index');
eq(out('print(1 < 2 && 2 < 3);'), ['true'], 'logic: && true');
eq(out('print(1 < 2 && 3 < 2);'), ['false'], 'logic: && false');
eq(out('print(0 || 5);'), ['true'], 'logic: || truthy');
eq(out('print(!(1 == 1));'), ['false'], 'logic: not');
eq(out('print(3 == 3.0, "a" == "a", 1 != 2);'), ['true true true'], 'logic: equality');
eq(out('let x = 0; let a = false && (x = 5); let b = true || (x = 9); print(x, a, b);'), ['0 false true'], 'logic: && and || skip the right side when they can');
eq(out('print("abc" < "abd", 2 >= 2, 1 > 2);'), ['true true false'], 'logic: comparisons');
eq(out('print(1 + 2 == 3);'), ['true'], 'logic: + binds tighter than ==');

// ---------- if / while / for ----------

eq(out('let x = 5; if (x > 3) { print("big"); } else { print("small"); }'), ['big'], 'if: then branch');
eq(out('let x = 1; if (x > 3) { print("big"); } else { print("small"); }'), ['small'], 'if: else branch');
eq(out('let x = 2; if (x == 1) { print("one"); } else if (x == 2) { print("two"); } else { print("many"); }'), ['two'], 'if: else if chain');
eq(out('let i = 3; let s = 0; while (i > 0) { s = s + i; i = i - 1; } print(s);'), ['6'], 'while: sum 3+2+1');
eq(out('let s = 0; for (let i = 1; i <= 10; i = i + 1) { s = s + i; } print(s);'), ['55'], 'for: sum 1..10');
eq(out('let s = 0; for (let i = 1; i <= 10; i = i + 1) { if (i == 4) { break; } s = s + i; } print(s);'), ['6'], 'for: break');
eq(out('let s = 0; for (let i = 1; i <= 5; i = i + 1) { if (i % 2 == 0) { continue; } s = s + i; } print(s);'), ['9'], 'for: continue');
eq(out('let i = 0; while (i < 10) { i = i + 1; if (i == 3) { break; } } print(i);'), ['3'], 'while: break');
eq(out('let n = 0; for (let i = 0; i < 3; i = i + 1) { n = n + 1; } for (let i = 0; i < 2; i = i + 1) { n = n + 1; } print(n);'), ['5'], 'for: two loops reuse the name i');
eq(out('let t = 0; for (;;) { t = t + 1; if (t == 3) { break; } } print(t);'), ['3'], 'for: empty header with break');

// ---------- functions ----------

eq(out('fn add(a, b) { return a + b; } print(add(2, 3));'), ['5'], 'fn: add');
eq(out('fn fact(n) { if (n <= 1) { return 1; } return n * fact(n - 1); } print(fact(5));'), ['120'], 'fn: recursion');
eq(out('fn f() { } print(f());'), ['nil'], 'fn: no return gives nil');
eq(out('fn f(x) { return x; } print(f(1));', ), ['1'], 'fn: one argument');
eq(out('fn make() { return fn(n) { return n * 2; }; } let d = make(); print(d(4));'), ['8'], 'fn: returning a function');
eq(out('fn apply(f, x) { return f(x); } print(apply(fn(n) { return n + 1; }, 9));'), ['10'], 'fn: anonymous function argument');
eq(err('fn f(a) { return a; } f(1, 2);').message.includes('f takes 1 argument, got 2') ? 1 : 0, 1, 'fn: wrong argument count');
check(/not a function/.test(err('let x = 5; x();').message), 'fn: calling a number');
check(/only works inside a function/.test(err('return 5;').message), 'fn: return outside a function');
check(/only works inside a loop/.test(err('break;').message), 'fn: break outside a loop');

// ---------- arrays and maps ----------

eq(out('let a = [1, 2, 3]; print(a, len(a), a[1]);'), ['[1, 2, 3] 3 2'], 'array: literal, len, index');
eq(out('let a = [1]; push(a, 2); push(a, 3); print(a); print(pop(a)); print(a);'), ['[1, 2, 3]', '3', '[1, 2]'], 'array: push and pop');
eq(out('let a = [1, 2]; a[0] = 9; print(a);'), ['[9, 2]'], 'array: assignment by index');
eq(out('let a = []; push(a, [1, 2]); print(a[0][1]);'), ['2'], 'array: nested indexing');
eq(out('let a = [[0, 0], [0, 0]]; a[1][0] = 7; print(a);'), ['[[0, 0], [7, 0]]'], 'array: nested assignment');
check(/out of range/.test(err('let a = [1, 2]; print(a[5]);').message), 'array: index out of range');
check(/empty/.test(err('let a = []; print(a[0]);').message), 'array: index in empty array');
check(/whole number/.test(err('let a = [1]; print(a["x"]);').message), 'array: index must be a number');
check(/pop\(\) from an empty array/.test(err('let a = []; pop(a);').message), 'array: pop on empty');
check(/needs an array/.test(err('push(5, 1);').message), 'array: push needs an array');
eq(out('let m = {"a": 1, "b": 2}; print(m["a"], len(m), has(m, "b"), has(m, "z"));'), ['1 2 true false'], 'map: literal, len, has');
eq(out('let m = {"a": 1}; m["a"] = 5; m["c"] = 9; print(m);'), ['{"a": 5, "c": 9}'], 'map: set existing and new keys');
eq(out('let m = {"a": 1, "b": 2}; print(keys(m));'), ['["a", "b"]'], 'map: keys in order');
eq(out('print({});'), ['{}'], 'map: empty literal');
check(/no key "z"/.test(err('let m = {"a": 1}; print(m["z"]);').message), 'map: missing key message');
eq(out('let a = [1]; push(a, a); print(len(a), a[1][1][0]);'), ['2 1'], 'values: a list inside itself still prints');
eq(out('let a = [1]; push(a, a); print(a);'), ['[1, [...]]'], 'values: a list inside itself is shortened');

// ---------- built-ins ----------

eq(out('print(type(1), type("a"), type(true), type([1]), type({"a": 1}), type(print));'), ['number string boolean array map function'], 'builtin: type');
eq(out('print(str(12) + "!", str(true), num("42") + 1);'), ['12! true 43'], 'builtin: str and num');
eq(out('print(len([1, 2]), len({"a": 1}));'), ['2 1'], 'builtin: len on array and map');
eq(out('print("a", 1, true);'), ['a 1 true'], 'builtin: print joins with spaces');
check(/not a number/.test(err('print(num("abc"));').message), 'builtin: num on bad text');
check(/takes 1 argument, got 2/.test(err('print(len("a", "b"));').message), 'builtin: wrong builtin arity');

// ---------- error messages ----------

check(/Did you mean "total"/.test(err('let total = 1; print(totl);').message), 'errors: suggest a close name');
check(/not defined/.test(err('print(zzz);').message), 'errors: unknown name');
check(/not defined yet/.test(err('x = 1;').message), 'errors: assigning an undeclared name');
check(/division by zero/.test(err('print(1 / 0);').message), 'errors: division by zero');
check(/cannot add a boolean and a number/.test(err('print(true + 5);').message), 'errors: adding a boolean to a number');
check(/cannot join a string and an array/.test(err('print("a" + []);').message), 'errors: joining an array to a string');
check(/cannot put a minus/.test(err('print(-"a");').message), 'errors: minus on a string');
check(err('let x = 1;\nprint(y);').line === 2, 'errors: runtime error line number');
check(/step limit reached/.test(err('while (true) { }').message), 'errors: endless loop hits the step limit');
check(/too many nested calls/.test(err('fn f(n) { return f(n + 1); } f(0);').message), 'errors: endless recursion hits the depth limit');

// ---------- stepping and snapshots ----------

{
  const r = run('let a = 1;\na = a + 1;\nprint(a);');
  eq(r.ticks.map((t) => t.kind), ['stmt', 'stmt', 'stmt', 'done'], 'record: one tick per statement plus done');
  eq(r.ticks.map((t) => t.line), [1, 2, 3, 1], 'record: tick lines');
  eq(r.ticks[0].globals, [], 'record: nothing exists before the first line');
  eq(r.ticks[1].globals, [['a', '1']], 'record: a is 1 before line 2');
  eq(r.ticks[2].globals, [['a', '2']], 'record: a is 2 before line 3');
  eq(r.ticks.map((t) => t.outputCount), [0, 0, 0, 1], 'record: output appears only at the end');
  eq(r.output, ['2'], 'record: final output');
  const again = run('let a = 1;\na = a + 1;\nprint(a);');
  eq(JSON.stringify(again), JSON.stringify(r), 'record: runs are deterministic');
}

{
  const r = run('fn f(x) { return x + 1; }\nprint(f(4));');
  const callTick = r.ticks.find((t) => t.frames.length === 1);
  check(!!callTick, 'record: a tick shows the called frame');
  eq(callTick.frames[0].name, 'f', 'record: frame name');
  eq(callTick.frames[0].scopes[0].vars, [['x', '4']], 'record: local variable in the frame');
  check(callTick.frames[0].callLine === 2, 'record: frame remembers the call line');
  const after = r.ticks[r.ticks.length - 1];
  eq(after.frames, [], 'record: frames are gone when the call returns');
  eq(after.globals.map(([k]) => k), ['f'], 'record: the function itself is a global value');
  eq(after.globals[0][1], 'fn f(x)', 'record: how a function looks in the panel');
}

{
  const r = run('fn makeCounter(start) {\n  let count = start;\n  return fn() { count = count + 1; return count; };\n}\nlet c = makeCounter(10);\nprint(c());');
  const inner = r.ticks.find((t) => t.frames.length === 1 && t.frames[0].name === 'anonymous');
  check(!!inner, 'record: anonymous function frame exists');
  eq(inner.frames[0].scopes.map((s) => s.label), ['function', 'makeCounter'], 'record: closure scope is kept in the snapshot');
  eq(inner.frames[0].scopes[1].vars, [['start', '10'], ['count', '10']], 'record: closure variables are visible');
  eq(r.output, ['11'], 'record: closure updated the outer variable');
}

{
  const r = run('let x = 1;\nprint(y);');
  const last = r.ticks[r.ticks.length - 1];
  eq(last.kind, 'error', 'record: failed run ends with an error tick');
  eq(last.line, 2, 'record: error tick line');
  check(/not defined/.test(last.error.message), 'record: error tick carries the message');
  eq(r.ticks[r.ticks.length - 2].kind, 'stmt', 'record: the tick before the error is a normal one');
  const syn = run('let = 5;');
  eq(syn.ticks.map((t) => t.kind), ['error'], 'record: syntax errors are one error tick');
  check(syn.ticks[0].line === 1, 'record: syntax error keeps its line');
}

// ---------- the examples on the page ----------

{
  const wantOutputs = {
    'Fibonacci (recursion)': ['fib(6) = 8'],
    'Bubble sort': ['sorted: [1, 2, 3, 5, 7, 9]'],
    'FizzBuzz': ['1', '2', 'Fizz', '4', 'Buzz', 'Fizz', '7', '8', 'Fizz', 'Buzz', '11', 'Fizz', '13', '14', 'FizzBuzz', '16', '17', 'Fizz', '19', 'Buzz'],
    'Closures (a counter)': ['1', '2', '101', '3'],
    'Word frequency (map)': ['{"red": 2, "car": 3, "cash": 1}'],
    'Count vowels': ['11 vowels'],
    'Functions as values': ['12'],
  };

  for (const ex of EXAMPLES) {
    const r = run(ex.source);
    check(!r.error, `example "${ex.name}" runs without error${r.error ? ' (' + r.error.message + ')' : ''}`);
    eq(r.output, wantOutputs[ex.name], `example "${ex.name}" output`);
    check(r.ticks.length >= 6, `example "${ex.name}" records its steps`);
    const done = r.ticks[r.ticks.length - 1];
    eq(done.kind, 'done', `example "${ex.name}" ends with a done tick`);
    check(r.ticks.every((t) => Array.isArray(t.frames) && Array.isArray(t.globals)), `example "${ex.name}" every tick has frames and globals`);
  }

  const fib = run(EXAMPLES[0].source);
  const deepest = fib.ticks.reduce((m, t) => Math.max(m, t.frames.length), 0);
  eq(deepest, 6, 'examples: fib(6) nests 6 frames deep at most');
  check(EXAMPLES.some((e) => e.name === 'Closures (a counter)'), 'examples: closure example exists');
}

// ---------- misc ----------

check(LIMITS.maxSteps === 50000, 'limits: documented step limit');
check(typeOf(null) === 'nil' && typeOf([]) === 'array' && typeOf(new Map()) === 'map', 'types: internal type names');
eq(repr('a"b'), '"a\\"b"', 'repr: strings are quoted and escaped');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
