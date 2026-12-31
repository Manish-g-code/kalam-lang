# Kalam

A small programming language built from scratch in plain JavaScript: a lexer, a parser, a tree-walking interpreter, and a time-travel debugger.

**Live demo:** https://manish-g-code.github.io/kalam-lang/

![Kalam running the closures example: code on the left, the next() frame with its captured scope on the right](screenshots/kalam.png)

Kalam records a snapshot of every scope before each statement runs. So you can run a program, drag the timeline backwards, and watch the call stack and variables at any earlier moment. Going back is a lookup in a list, not a re-run.

## What you can do with it

- Write real little programs: variables, `if`/`else`, `while`, `for`, functions, recursion, closures, arrays, maps, strings.
- Press **Step** to run one line at a time, or **Play** to watch it go.
- See every function frame on the call stack, with its local variables and the scope it captured (closures).
- Drag the timeline, or use **← Back**, to visit any step again.
- Get readable errors with a line number, and a suggestion when a name looks like a typo.

## The language in one screen

```
// Kalam
fn makeCounter(start) {
  let count = start;
  fn next() {
    count = count + 1;
    return count;
  }
  return next;
}

let ticket = makeCounter(0);
print(ticket());        // 1
print(ticket());        // 2
```

- Values: numbers (doubles), strings, booleans, `nil`, arrays, maps, functions.
- Statements: `let x = ...;`, `fn name(...) { ... }`, `if (...) { ... } else { ... }`, `while (...) { ... }`, `for (let i = 0; i < n; i = i + 1) { ... }`, `return`, `break`, `continue`.
- Expressions: `+ - * / %`, comparisons, `&& || !`, `arr[i]`, `map["key"]`, anonymous functions `fn(x) { ... }`.
- Built-ins: `print`, `len`, `push`, `pop`, `keys`, `has`, `str`, `num`, `type`.

Seven example programs are in the dropdown on the page: Fibonacci, bubble sort, FizzBuzz, closures, word frequency, count vowels, and functions as values.

## How it works

| File | Job |
| --- | --- |
| `js/lexer.js` | Text to tokens. Each token keeps its line and column, so errors can point at the spot. |
| `js/parser.js` | Tokens to a syntax tree with recursive descent. One function per precedence level, low to high. |
| `js/interpreter.js` | Walks the tree. Scopes are small `Env` objects; functions are values that remember the scope where they were defined. |
| `js/editor.js` | A real textarea with a coloured copy behind it. Typing, caret and undo stay native. |
| `js/app.js` | Runs the program once, then draws one recorded tick at a time. |

### Time travel by recording

Before every statement, the interpreter calls a small recorder that copies the current state:

- the call stack, top frame first, with each frame's own variables and any captured scopes,
- the global variables,
- how many lines of output exist so far.

All of that goes into one plain array. The UI's **Step**, **Back**, **Start** and slider only move an index over that array. That is why stepping backwards is instant and always exact — even for recursion and closures, where re-running would be slow and hard to control.

Two limits keep it safe in a browser tab: a run stops at **50,000 steps** and **200 nested calls**, and reports it like any other error.

### Other choices

- **`let` is function-scoped.** Simpler to implement, and a loop body can declare the same `let` again without surprises.
- **Errors are part of the timeline.** A failed run ends with an error tick, so you can step right up to the failing line and look at the variables there.
- **No dependencies.** Plain ES modules, no build step, no framework.

## Run it locally

```
git clone https://github.com/Manish-g-code/kalam-lang
cd kalam-lang
python3 -m http.server 8000
# open http://localhost:8000
```

ES modules need `http://`, so opening `index.html` straight from disk will not work.

## Tests

```
node tests/run.mjs
```

168 checks, no test framework. They cover the lexer, parser precedence and error positions, the operators, closures, arrays and maps, built-ins, error messages, the step recorder (snapshots, call frames, closure scopes, error ticks, determinism) and all seven examples on the page.

## Known limits

- One file per program, no imports.
- Numbers are doubles; there is no integer type.
- No classes or modules yet.
- Strings are basic: indexing, `len`, `+`, comparisons. No `split` or `replace`.

## Why I built it

I wanted to stop treating interpreters as a black box. Writing a lexer, a parser and an interpreter without libraries taught me more about how languages work than any tutorial. The debugger came from a simple question: if I already know the state before every statement, why not keep it and let people scroll through it?

Next on my list: block scoping, classes, and a bytecode VM to compare against the tree walker.

## License

MIT — see [LICENSE](LICENSE).
