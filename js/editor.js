// Small code editor: a real textarea for typing, plus a coloured copy of the
// same text sitting exactly behind it. The textarea text is transparent, so
// the colours show through while the caret, selection and typing stay native.

const KEYWORDS = new Set([
  'let', 'fn', 'if', 'else', 'while', 'for', 'return', 'break', 'continue', 'true', 'false',
]);
const BUILTINS = new Set(['print', 'len', 'push', 'pop', 'keys', 'has', 'str', 'num', 'type']);

// Forgiving on purpose: half-written code must still highlight without errors.
const TOKEN_RE = /(\/\/.*$)|("(?:\\.|[^"\\\n])*"?)|(\b\d[\d_]*(?:\.\d+)?\b)|([A-Za-z_]\w*)|([!=<>+\-*/%&|]+)/g;

function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function highlightLine(line) {
  let out = '';
  let last = 0;
  TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RE.exec(line)) !== null) {
    out += escapeHtml(line.slice(last, m.index));
    const text = m[0];
    let cls = '';
    if (m[1]) cls = 'tok-com';
    else if (m[2]) cls = 'tok-str';
    else if (m[3]) cls = 'tok-num';
    else if (m[4]) cls = KEYWORDS.has(text) ? 'tok-kw' : BUILTINS.has(text) ? 'tok-bi' : '';
    else cls = 'tok-op';
    out += cls ? `<span class="${cls}">${escapeHtml(text)}</span>` : escapeHtml(text);
    last = m.index + text.length;
  }
  out += escapeHtml(line.slice(last));
  return out;
}

export class CodeEditor {
  constructor({ textarea, highlight, gutter, band }) {
    this.ta = textarea;
    this.hl = highlight;
    this.gutter = gutter;
    this.band = band;
    this.onChange = () => {};
    this.onRun = () => {};
    this.markerLine = 0;
    this.markerKind = '';
    // Keep these two in sync with styles.css (14px padding, 23px line height).
    this.padTop = 14;
    this.lineHeight = 23;

    this.ta.addEventListener('input', () => {
      this.refresh();
      this.onChange(this.ta.value);
    });
    this.ta.addEventListener('scroll', () => this.syncScroll());
    this.ta.addEventListener('keydown', (e) => this.onKeyDown(e));
  }

  getValue() {
    return this.ta.value;
  }

  setValue(text) {
    this.ta.value = text;
    this.ta.scrollTop = 0;
    this.markerLine = 0;
    this.markerKind = '';
    this.refresh();
  }

  refresh() {
    const lines = this.ta.value.split('\n');
    // The extra empty line lets the coloured copy scroll as far as the textarea.
    this.hl.innerHTML = lines.map(highlightLine).join('\n') + '\n ';
    this.renderGutter();
    this.positionBand();
    this.syncScroll();
  }

  renderGutter() {
    const count = this.ta.value.split('\n').length;
    let html = '';
    for (let i = 1; i <= count; i++) {
      let cls = '';
      if (i === this.markerLine) cls = this.markerKind === 'error' ? ' class="g-err"' : ' class="g-cur"';
      html += `<span${cls}>${i}</span>`;
    }
    this.gutter.innerHTML = html;
  }

  syncScroll() {
    this.hl.scrollTop = this.ta.scrollTop;
    this.hl.scrollLeft = this.ta.scrollLeft;
    this.gutter.scrollTop = this.ta.scrollTop;
    this.positionBand();
  }

  positionBand() {
    if (!this.markerLine) {
      this.band.style.display = 'none';
      return;
    }
    const y = this.padTop + (this.markerLine - 1) * this.lineHeight - this.ta.scrollTop;
    this.band.style.display = 'block';
    this.band.style.top = y + 'px';
    this.band.className = this.markerKind === 'error' ? 'line-band err' : 'line-band';
  }

  setMarker(line, kind) {
    this.markerLine = line || 0;
    this.markerKind = kind || '';
    if (line) this.ensureVisible(line);
    this.renderGutter();
    this.positionBand();
  }

  ensureVisible(line) {
    const view = this.ta.clientHeight;
    const pad = this.padTop;
    const y = pad + (line - 1) * this.lineHeight;
    if (y - pad < this.ta.scrollTop) {
      this.ta.scrollTop = Math.max(0, y - pad);
    } else if (y + this.lineHeight + pad > this.ta.scrollTop + view) {
      this.ta.scrollTop = y + this.lineHeight + pad - view;
    }
    this.syncScroll();
  }

  // Insert text at the caret. Uses execCommand when possible so Ctrl+Z still works.
  replaceSelection(text) {
    const ta = this.ta;
    ta.focus();
    let ok = false;
    try {
      ok = text === '' ? document.execCommand('delete') : document.execCommand('insertText', false, text);
    } catch (e) {
      ok = false;
    }
    if (!ok) {
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      ta.value = ta.value.slice(0, start) + text + ta.value.slice(end);
      ta.selectionStart = ta.selectionEnd = start + text.length;
    }
    this.refresh();
    this.onChange(ta.value);
  }

  onKeyDown(e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      this.onRun();
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        const ta = this.ta;
        const pos = ta.selectionStart;
        const lineStart = ta.value.lastIndexOf('\n', pos - 1) + 1;
        let count = 0;
        while (count < 2 && ta.value[lineStart + count] === ' ') count++;
        if (count > 0) {
          ta.selectionStart = lineStart;
          ta.selectionEnd = lineStart + count;
          this.replaceSelection('');
        }
      } else {
        this.replaceSelection('  ');
      }
      return;
    }

    if (e.key === 'Enter') {
      const ta = this.ta;
      if (ta.selectionStart !== ta.selectionEnd) return;
      const pos = ta.selectionStart;
      const lineStart = ta.value.lastIndexOf('\n', pos - 1) + 1;
      const line = ta.value.slice(lineStart, pos);
      const indent = (line.match(/^[ \t]*/) || [''])[0];
      const extra = /\{\s*$/.test(line) ? '  ' : '';
      e.preventDefault();
      this.replaceSelection('\n' + indent + extra);
    }
  }
}
