// Kalam page: wires the editor, the run controls and the two panels together.
// Nothing clever here on purpose: the interpreter does the work, this file
// only shows one recorded tick at a time.

import { run } from './interpreter.js';
import { EXAMPLES } from './examples.js';
import { CodeEditor } from './editor.js';

const STORE_KEY = 'kalam:source:v1';
const PLAY_DELAY_MS = 170;

const el = {
  examples: document.getElementById('examples'),
  runBtn: document.getElementById('runBtn'),
  stepBtn: document.getElementById('stepBtn'),
  backBtn: document.getElementById('backBtn'),
  playBtn: document.getElementById('playBtn'),
  startBtn: document.getElementById('startBtn'),
  slider: document.getElementById('slider'),
  stepLabel: document.getElementById('stepLabel'),
  timelineNote: document.getElementById('timelineNote'),
  frames: document.getElementById('frames'),
  output: document.getElementById('output'),
};

const editor = new CodeEditor({
  textarea: document.getElementById('code'),
  highlight: document.getElementById('highlight'),
  gutter: document.getElementById('gutter'),
  band: document.getElementById('lineBand'),
});

let ticks = [];
let lines = [];
let current = 0;
let fresh = true;
let timer = null;

// ---------- examples dropdown ----------

EXAMPLES.forEach((ex, i) => {
  const opt = document.createElement('option');
  opt.value = String(i);
  opt.textContent = ex.name;
  el.examples.appendChild(opt);
});

// ---------- run state ----------

function stopPlay() {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  el.playBtn.textContent = 'Play';
}

function clearRun() {
  stopPlay();
  ticks = [];
  lines = [];
  current = 0;
  fresh = true;
}

function record() {
  fresh = false;
  const res = run(editor.getValue());
  ticks = res.ticks;
  lines = res.output;
  current = 0;
}

function ensureRun() {
  if (fresh || ticks.length === 0) record();
}

function doRun() {
  stopPlay();
  record();
  current = ticks.length - 1;
  render();
}

function doStep() {
  stopPlay();
  ensureRun();
  if (current < ticks.length - 1) current += 1;
  render();
}

function doBack() {
  stopPlay();
  if (ticks.length && current > 0) {
    current -= 1;
    render();
  }
}

function doStart() {
  stopPlay();
  if (ticks.length) {
    current = 0;
    render();
  }
}

function togglePlay() {
  if (timer !== null) {
    stopPlay();
    return;
  }
  ensureRun();
  if (current >= ticks.length - 1) current = 0;
  el.playBtn.textContent = 'Pause';
  render();
  timer = setInterval(() => {
    if (current < ticks.length - 1) {
      current += 1;
      render();
    } else {
      stopPlay();
    }
  }, PLAY_DELAY_MS);
}

// ---------- drawing one tick ----------

function renderIdle() {
  editor.setMarker(0, '');
  el.stepLabel.textContent = 'not run yet';
  el.slider.max = '0';
  el.slider.value = '0';
  el.slider.disabled = true;
  el.backBtn.disabled = true;
  el.stepBtn.disabled = false;
  el.timelineNote.textContent = 'Press Run to record the whole program, or Step to run one line.';

  el.frames.textContent = '';
  const hint = document.createElement('div');
  hint.className = 'muted big';
  hint.textContent = 'Run the program to see every scope, frame by frame.';
  el.frames.appendChild(hint);

  el.output.textContent = '';
  const none = document.createElement('div');
  none.className = 'muted';
  none.textContent = 'no output yet';
  el.output.appendChild(none);
}

function snapshotValues(tick) {
  const map = new Map();
  if (!tick) return map;
  tick.frames.forEach((f) => {
    f.scopes.forEach((s, si) => {
      s.vars.forEach(([n, v]) => map.set(`${f.id}|${si}|${n}`, v));
    });
  });
  tick.globals.forEach(([n, v]) => map.set('global|' + n, v));
  return map;
}

function varList(vars, keyFor, before) {
  const wrap = document.createElement('div');
  wrap.className = 'scope';
  if (!vars.length) {
    const empty = document.createElement('div');
    empty.className = 'muted';
    empty.textContent = 'no variables yet';
    wrap.appendChild(empty);
    return wrap;
  }
  vars.forEach(([name, value]) => {
    const row = document.createElement('div');
    row.className = 'var';
    if (before && before.get(keyFor(name)) !== value) row.classList.add('changed');
    const n = document.createElement('span');
    n.className = 'var-name';
    n.textContent = name;
    const v = document.createElement('span');
    v.className = 'var-val';
    v.textContent = value;
    row.append(n, v);
    wrap.appendChild(row);
  });
  return wrap;
}

function renderFrames(tick, prev) {
  const root = el.frames;
  root.textContent = '';
  const before = snapshotValues(prev);

  tick.frames.forEach((frame) => {
    const card = document.createElement('div');
    card.className = 'frame';

    const head = document.createElement('div');
    head.className = 'frame-head';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'frame-name';
    nameSpan.textContent = frame.name + '()';
    const where = document.createElement('span');
    where.className = 'frame-where';
    where.textContent = 'called from line ' + frame.callLine;
    head.append(nameSpan, where);
    card.appendChild(head);

    frame.scopes.forEach((scope, si) => {
      if (frame.scopes.length > 1) {
        const label = document.createElement('div');
        label.className = 'scope-label';
        label.textContent = si === 0 ? 'own variables' : 'kept from ' + scope.label + '()';
        card.appendChild(label);
      }
      card.appendChild(varList(scope.vars, (n) => `${frame.id}|${si}|${n}`, before));
    });
    root.appendChild(card);
  });

  const gcard = document.createElement('div');
  gcard.className = 'frame global';
  const ghead = document.createElement('div');
  ghead.className = 'frame-head';
  const gname = document.createElement('span');
  gname.className = 'frame-name';
  gname.textContent = 'global';
  ghead.appendChild(gname);
  gcard.appendChild(ghead);
  gcard.appendChild(varList(tick.globals, (n) => 'global|' + n, before));
  root.appendChild(gcard);
}

function renderOutput(tick) {
  const root = el.output;
  root.textContent = '';
  const shown = lines.slice(0, tick.outputCount);
  const start = Math.max(0, shown.length - 300);
  if (start > 0) {
    const note = document.createElement('div');
    note.className = 'muted';
    note.textContent = `(${start} earlier lines hidden)`;
    root.appendChild(note);
  }
  if (!shown.length && !tick.error) {
    const empty = document.createElement('div');
    empty.className = 'muted';
    empty.textContent = 'no output yet';
    root.appendChild(empty);
  }
  shown.slice(start).forEach((line) => {
    const div = document.createElement('div');
    div.className = 'out-line';
    div.textContent = line === '' ? ' ' : line;
    root.appendChild(div);
  });
  if (tick.error) {
    const err = document.createElement('div');
    err.className = 'out-error';
    const tag = document.createElement('span');
    tag.className = 'err-line';
    tag.textContent = `line ${tick.error.line}`;
    const msg = document.createElement('span');
    msg.textContent = tick.error.message;
    err.append(tag, msg);
    root.appendChild(err);
  }
}

function render() {
  if (!ticks.length) {
    renderIdle();
    return;
  }
  const i = Math.min(current, ticks.length - 1);
  const tick = ticks[i];
  const prev = i > 0 ? ticks[i - 1] : null;
  const lastIndex = ticks.length - 1;

  if (tick.kind === 'stmt') editor.setMarker(tick.line, 'run');
  else if (tick.kind === 'error') editor.setMarker(tick.line, 'error');
  else editor.setMarker(0, '');

  el.stepLabel.textContent = `step ${i} / ${lastIndex}`;
  el.slider.max = String(lastIndex);
  el.slider.value = String(i);
  el.slider.disabled = lastIndex === 0;
  el.backBtn.disabled = i === 0;
  el.stepBtn.disabled = i === lastIndex;
  el.runBtn.disabled = false;

  if (tick.kind === 'stmt') el.timelineNote.textContent = `next: line ${tick.line}`;
  else if (tick.kind === 'done') el.timelineNote.textContent = `finished. ${lastIndex} steps recorded`;
  else el.timelineNote.textContent = `stopped at line ${tick.line}`;

  renderFrames(tick, prev);
  renderOutput(tick);
}

// ---------- wiring ----------

editor.onChange = (value) => {
  try {
    localStorage.setItem(STORE_KEY, value);
  } catch (e) { /* private mode: saving is optional */ }
  clearRun();
  renderIdle();
};
editor.onRun = doRun;

el.runBtn.addEventListener('click', doRun);
el.stepBtn.addEventListener('click', doStep);
el.backBtn.addEventListener('click', doBack);
el.startBtn.addEventListener('click', doStart);
el.playBtn.addEventListener('click', togglePlay);

el.slider.addEventListener('input', () => {
  stopPlay();
  current = Number(el.slider.value);
  render();
});

el.examples.addEventListener('change', () => {
  const ex = EXAMPLES[Number(el.examples.value)];
  stopPlay();
  editor.setValue(ex.source);
  clearRun();
  try {
    localStorage.setItem(STORE_KEY, ex.source);
  } catch (e) { /* ignore */ }
  renderIdle();
});

// Step with the arrow keys when the editor is not focused.
document.addEventListener('keydown', (e) => {
  if (document.activeElement === editor.ta) return;
  if (e.target && (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT')) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); doStep(); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); doBack(); }
});

// ---------- boot ----------

let saved = null;
try {
  saved = localStorage.getItem(STORE_KEY);
} catch (e) { /* ignore */ }
if (saved && saved.trim()) editor.setValue(saved);
else editor.setValue(EXAMPLES[0].source);
clearRun();
renderIdle();
