import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import {
  createDefaultRegistry,
  createGrid,
  createMatrixEditor,
  getRegisteredGridCounts,
  isGridEventTarget,
} from '../index.js';

// Zero-dependency MiniDOM test harness for real grid-core DOM assertions in `node:test`.

class MiniClassList {
  constructor() {
    this.set = new Set();
  }
  _syncFromAttr(str) {
    this.set = new Set(String(str || '').split(/\s+/).filter(Boolean));
  }
  add(...names) {
    for (const n of names) if (n) this.set.add(n);
  }
  remove(...names) {
    for (const n of names) this.set.delete(n);
  }
  toggle(name, force) {
    if (force === true) {
      this.set.add(name);
      return true;
    }
    if (force === false) {
      this.set.delete(name);
      return false;
    }
    if (this.set.has(name)) {
      this.set.delete(name);
      return false;
    }
    this.set.add(name);
    return true;
  }
  contains(name) {
    return this.set.has(name);
  }
  toString() {
    return Array.from(this.set).join(' ');
  }
}

class MiniEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = init.bubbles ?? true;
    this.cancelable = init.cancelable ?? true;
    this.defaultPrevented = false;
    this._stopped = false;
    this._immediateStopped = false;
    this.target = null;
    this.currentTarget = null;
    this._path = [];
    Object.assign(this, init);
  }
  preventDefault() {
    if (this.cancelable) this.defaultPrevented = true;
  }
  stopPropagation() {
    this._stopped = true;
  }
  stopImmediatePropagation() {
    this._stopped = true;
    this._immediateStopped = true;
  }
  composedPath() {
    return this._path.slice();
  }
}

class MiniEventTarget {
  constructor() {
    this._listeners = new Map();
  }
  addEventListener(type, fn, opts) {
    const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
    const signal = typeof opts === 'object' ? opts?.signal : undefined;
    if (signal?.aborted) return;
    let list = this._listeners.get(type);
    if (!list) {
      list = [];
      this._listeners.set(type, list);
    }
    list.push({ fn, capture });
    if (signal) {
      signal.addEventListener('abort', () => this.removeEventListener(type, fn, capture), { once: true });
    }
  }
  removeEventListener(type, fn, opts) {
    const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
    const list = this._listeners.get(type);
    if (!list) return;
    const idx = list.findIndex((e) => e.fn === fn && e.capture === capture);
    if (idx >= 0) list.splice(idx, 1);
  }
  _listenerCount(type) {
    if (type) return (this._listeners.get(type) ?? []).length;
    let total = 0;
    for (const list of this._listeners.values()) total += list.length;
    return total;
  }
  _invokeListeners(event, capturePhase) {
    const list = (this._listeners.get(event.type) ?? []).slice();
    for (const entry of list) {
      if (entry.capture !== capturePhase) continue;
      event.currentTarget = this;
      entry.fn.call(this, event);
      if (event._immediateStopped) break;
    }
  }
}

class MiniElement extends MiniEventTarget {
  constructor(tagName, ownerDocument) {
    super();
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.parentNode = null;
    this.childNodes = [];
    this.attributes = new Map();
    this.style = {};
    this.classList = new MiniClassList();
    this.tabIndex = -1;
    this.disabled = false;
    this.draggable = false;
    this.type = '';
    this._textContent = '';
    this._value = '';
    this.placeholder = '';
    this.title = '';
    this.width = 0;
    this.height = 0;
    this.colSpan = 1;
    this.selectionStart = 0;
    this.selectionEnd = 0;
    this.selected = false;
    this.dataset = new Proxy(
      {},
      {
        get: (_, prop) => this.attributes.get(`data-${String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`),
        set: (_, prop, val) => {
          this.attributes.set(`data-${String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`, String(val));
          return true;
        },
      },
    );
  }
  get className() {
    return this.classList.toString();
  }
  set className(val) {
    this.classList._syncFromAttr(val);
  }
  get value() {
    if (this.tagName === 'SELECT' && this._value === '') {
      const sel = this.childNodes.find((c) => c.selected) ?? this.childNodes[0];
      return sel ? sel.value : '';
    }
    return this._value;
  }
  set value(v) {
    this._value = String(v ?? '');
    this.selectionStart = this._value.length;
    this.selectionEnd = this._value.length;
  }
  get textContent() {
    if (this.childNodes.length === 0) return this._textContent;
    return this.childNodes.map((c) => c.textContent).join('');
  }
  set textContent(v) {
    this.childNodes = [];
    this._textContent = String(v ?? '');
  }
  get innerHTML() {
    return this.textContent;
  }
  set innerHTML(v) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    this._textContent = String(v ?? '');
  }
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  get nextSibling() {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 && idx + 1 < this.parentNode.childNodes.length ? this.parentNode.childNodes[idx + 1] : null;
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  insertBefore(child, refNode) {
    if (!refNode) return this.appendChild(child);
    if (child.parentNode) child.parentNode.removeChild(child);
    const idx = this.childNodes.indexOf(refNode);
    if (idx < 0) return this.appendChild(child);
    child.parentNode = this;
    this.childNodes.splice(idx, 0, child);
    return child;
  }
  insertAdjacentElement(pos, el) {
    if (pos === 'afterend' && this.parentNode) {
      return this.parentNode.insertBefore(el, this.nextSibling);
    }
    return el;
  }
  removeChild(child) {
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }
  setAttribute(k, v) {
    this.attributes.set(k, String(v));
  }
  getAttribute(k) {
    return this.attributes.has(k) ? this.attributes.get(k) : null;
  }
  removeAttribute(k) {
    this.attributes.delete(k);
  }
  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  _matchesSimple(part) {
    if (!part) return false;
    let rem = part;
    const tagMatch = /^[a-zA-Z0-9_-]+/.exec(rem);
    if (tagMatch) {
      if (this.tagName !== tagMatch[0].toUpperCase()) return false;
      rem = rem.slice(tagMatch[0].length);
    }
    const notRe = /:not\(([^)]+)\)/g;
    let m;
    while ((m = notRe.exec(rem))) {
      if (this._matchesSimple(m[1])) return false;
    }
    const withoutNot = rem.replace(/:not\([^)]+\)/g, '');
    const attrRe = /\[([^=\]]+)(?:="([^"]*)")?\]/g;
    while ((m = attrRe.exec(withoutNot))) {
      const attrName = m[1];
      const expected = m[2];
      if (attrName === 'disabled') {
        if (!this.disabled) return false;
      } else if (attrName === 'tabindex') {
        if (expected !== undefined && String(this.tabIndex) !== expected) return false;
      } else if (attrName === 'type') {
        const actualType = this.attributes.get('type') ?? this.type ?? '';
        if (expected !== undefined && actualType !== expected) return false;
      } else {
        const actual = this.attributes.get(attrName);
        if (actual === undefined) return false;
        if (expected !== undefined && actual !== expected) return false;
      }
    }
    const cleaned = withoutNot.replace(/\[[^\]]+\]/g, '');
    const classRe = /\.([a-zA-Z0-9_-]+)/g;
    while ((m = classRe.exec(cleaned))) {
      if (!this.classList.contains(m[1])) return false;
    }
    return true;
  }
  matches(selector) {
    return selector
      .split(',')
      .map((s) => s.trim())
      .some((chain) => {
        if (!chain) return false;
        const parts = chain.split(/\s+/).filter(Boolean);
        if (!this._matchesSimple(parts[parts.length - 1])) return false;
        let anc = this.parentNode;
        for (let i = parts.length - 2; i >= 0; i--) {
          let found = false;
          while (anc) {
            if (anc._matchesSimple && anc._matchesSimple(parts[i])) {
              found = true;
              anc = anc.parentNode;
              break;
            }
            anc = anc.parentNode;
          }
          if (!found) return false;
        }
        return true;
      });
  }
  closest(selector) {
    let cur = this;
    while (cur) {
      if (cur.matches && cur.matches(selector)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }
  querySelectorAll(selector) {
    const out = [];
    const walk = (node) => {
      for (const c of node.childNodes) {
        if (c.matches(selector)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  focus() {
    const prev = this.ownerDocument.activeElement;
    if (prev === this) return;
    this.ownerDocument.activeElement = this;
    if (prev && prev !== this) prev.dispatchEvent(new MiniEvent('blur', { bubbles: false }));
    this.dispatchEvent(new MiniEvent('focus', { bubbles: false }));
  }
  blur() {
    if (this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = this.ownerDocument.body;
      this.dispatchEvent(new MiniEvent('blur', { bubbles: false }));
    }
  }
  select() {
    this.selectionStart = 0;
    this.selectionEnd = this._value.length;
  }
  setSelectionRange(start, end) {
    this.selectionStart = start;
    this.selectionEnd = end;
  }
  getBoundingClientRect() {
    return { top: 40, left: 40, bottom: 68, right: 180, width: 140, height: 28 };
  }
  getContext() {
    return { clearRect() {}, fillRect() {}, fillStyle: '' };
  }
  dispatchEvent(event) {
    event.target = this;
    const path = [];
    let cur = this;
    while (cur) {
      path.push(cur);
      cur = cur.parentNode;
    }
    path.push(this.ownerDocument);
    path.push(this.ownerDocument.defaultView);
    event._path = path;

    for (let i = path.length - 1; i >= 0; i--) {
      path[i]._invokeListeners(event, true);
      if (event._stopped) return !event.defaultPrevented;
    }
    const end = event.bubbles ? path.length : 1;
    for (let i = 0; i < end; i++) {
      path[i]._invokeListeners(event, false);
      if (event._stopped) break;
    }
    return !event.defaultPrevented;
  }
}

class MiniDocument extends MiniEventTarget {
  constructor(win) {
    super();
    this.defaultView = win;
    this.documentElement = new MiniElement('html', this);
    this.body = new MiniElement('body', this);
    this.documentElement.appendChild(this.body);
    this.activeElement = this.body;
  }
  createElement(tag) {
    return new MiniElement(tag, this);
  }
}

class MiniWindow extends MiniEventTarget {
  constructor() {
    super();
    this.innerWidth = 1280;
    this.innerHeight = 800;
    this.devicePixelRatio = 2;
    this._rafSeq = 0;
    this._rafQueue = new Map();
    this.document = new MiniDocument(this);
  }
  requestAnimationFrame(cb) {
    this._rafSeq += 1;
    const id = this._rafSeq;
    this._rafQueue.set(id, cb);
    return id;
  }
  cancelAnimationFrame(id) {
    this._rafQueue.delete(id);
  }
  flushRaf() {
    const entries = Array.from(this._rafQueue.entries());
    this._rafQueue.clear();
    for (const [, cb] of entries) cb(16);
  }
}

let win;
let doc;
let mount;

beforeEach(() => {
  win = new MiniWindow();
  doc = win.document;
  mount = doc.createElement('div');
  doc.body.appendChild(mount);
  globalThis.window = /** @type {any} */ (win);
  globalThis.document = /** @type {any} */ (doc);
});

afterEach(() => {
  delete /** @type {any} */ (globalThis).window;
  delete /** @type {any} */ (globalThis).document;
});

describe('grid-core DOM suite (all 7 prototype bugs + host contracts)', () => {
  it('fixes Bug #1 (empty number never silently commits 0) and Bug #2 (invalid blur reverts + flash)', () => {
    const events = [];
    const grid = createGrid(/** @type {any} */ (mount), {
      columns: [
        { key: 'requiredNum', label: 'Required', type: 'number' },
        { key: 'nullableNum', label: 'Nullable', type: 'number', nullable: true },
      ],
      rows: [{ id: 'r1', requiredNum: 5, nullableNum: 7 }],
      onChange: (ev) => events.push(ev),
    });

    grid.focusCell(0, 0);
    const tdReq = mount.querySelector('td[data-col-key="requiredNum"]');
    tdReq.dispatchEvent(new MiniEvent('keydown', { key: 'Enter' }));
    const inputReq = tdReq.querySelector('input');
    assert.ok(inputReq);
    inputReq.value = '';
    inputReq.dispatchEvent(new MiniEvent('keydown', { key: 'Enter' }));
    assert.equal(tdReq.classList.contains('is-invalid'), true);
    assert.equal(events.length, 0);

    inputReq.blur();
    assert.equal(grid.getState().isEditing, false);
    assert.equal(tdReq.textContent, '5');
    assert.equal(tdReq.classList.contains('is-invalid-flash'), true);
    assert.equal(events.length, 0);

    grid.focusCell(0, 1);
    const tdNull = mount.querySelector('td[data-col-key="nullableNum"]');
    tdNull.dispatchEvent(new MiniEvent('keydown', { key: 'Enter' }));
    const inputNull = tdNull.querySelector('input');
    inputNull.value = '';
    inputNull.dispatchEvent(new MiniEvent('keydown', { key: 'Enter' }));
    assert.equal(events.length, 1);
    assert.strictEqual(events[0].changes[0].value, null);

    grid.destroy();
  });

  it('fixes Bug #3 (action Enter/Space), Bug #4 (numeric enum preserves number), Bug #5 (printable text edit)', () => {
    const actionCalls = [];
    const changes = [];
    const grid = createGrid(/** @type {any} */ (mount), {
      columns: [
        { key: 'title', label: 'Title', type: 'text' },
        {
          key: 'mode',
          label: 'Mode',
          type: 'enum',
          options: {
            choices: [
              { value: 0, label: 'Normal' },
              { value: 2, label: 'Screen' },
            ],
          },
        },
        {
          key: 'run',
          label: 'Run',
          type: 'action',
          options: { actionLabel: 'Reset' },
          onAction: (row) => actionCalls.push(row.id),
        },
      ],
      rows: [{ id: 'r1', title: 'Old', mode: 0 }],
      onChange: (ev) => changes.push(ev),
    });

    grid.focusCell(0, 0);
    const tdText = mount.querySelector('td[data-col-key="title"]');
    tdText.dispatchEvent(new MiniEvent('keydown', { key: 'N' }));
    const textInput = tdText.querySelector('input');
    assert.ok(textInput);
    assert.equal(textInput.value, 'N');
    textInput.value = 'New';
    textInput.blur();
    assert.equal(changes.at(-1).changes[0].value, 'New');

    grid.focusCell(0, 1);
    const tdEnum = mount.querySelector('td[data-col-key="mode"]');
    tdEnum.dispatchEvent(new MiniEvent('keydown', { key: 'Enter' }));
    const select = tdEnum.querySelector('select');
    assert.ok(select);
    select.value = '1';
    select.dispatchEvent(new MiniEvent('change'));
    assert.strictEqual(changes.at(-1).changes[0].value, 2);
    assert.strictEqual(typeof changes.at(-1).changes[0].value, 'number');

    grid.focusCell(0, 2);
    const tdAct = mount.querySelector('td[data-col-key="run"]');
    tdAct.dispatchEvent(new MiniEvent('keydown', { key: 'Enter' }));
    tdAct.dispatchEvent(new MiniEvent('keydown', { key: ' ' }));
    assert.deepEqual(actionCalls, ['r1', 'r1']);

    grid.destroy();
  });

  it('fixes Bug #6 (paste max(1, 2)\\t7 into matrix stays 2 cells) and Bug #7 (Ctrl+C copies ONLY active selection)', () => {
    const pastedEvents = [];
    const editor = createMatrixEditor({
      value: [
        ['0', '0'],
        ['0', '0'],
      ],
      mode: 'expression',
      onChange: (ev) => pastedEvents.push(ev),
    });
    doc.body.appendChild(/** @type {any} */ (editor.element));
    const cell00 = /** @type {any} */ (editor.element).querySelector('input[data-matrix-row="0"][data-matrix-col="0"]');
    cell00.dispatchEvent(new MiniEvent('paste', { clipboardData: { getData: () => 'max(1, 2)\t7' } }));
    assert.equal(pastedEvents.length, 1);
    assert.equal(pastedEvents[0].source, 'paste');
    assert.deepEqual(pastedEvents[0].value, [
      ['max(1, 2)', '7'],
      ['0', '0'],
    ]);
    editor.destroy();

    const grid = createGrid(/** @type {any} */ (mount), {
      columns: [
        { key: 'a', label: 'A', type: 'text' },
        { key: 'b', label: 'B', type: 'number' },
      ],
      rows: [
        { id: '1', a: 'Alpha', b: 10 },
        { id: '2', a: 'Beta', b: 20 },
      ],
    });
    grid.focusCell(1, 1);
    let copied = '';
    const table = mount.querySelector('table');
    table.dispatchEvent(new MiniEvent('copy', { clipboardData: { setData: (_fmt, data) => { copied = data; } } }));
    assert.equal(copied, '20');
    grid.destroy();
  });

  it('enforces 3-stage Escape ladder, popover focus trap, and capture-phase isGridEventTarget guard', () => {
    let hostEscapeCount = 0;
    let hostWasdCount = 0;

    const onWinKeyCapture = (ev) => {
      if (isGridEventTarget(ev)) return;
      if (ev.key === 'w') hostWasdCount += 1;
    };
    const onWinKeyBubble = (ev) => {
      if (ev.key === 'Escape') hostEscapeCount += 1;
    };
    win.addEventListener('keydown', onWinKeyCapture, { capture: true });
    win.addEventListener('keydown', onWinKeyBubble);

    const grid = createGrid(/** @type {any} */ (mount), {
      columns: [
        { key: 'name', label: 'Name', type: 'text' },
        { key: 'tint', label: 'Tint', type: 'color' },
      ],
      rows: [{ id: 'r1', name: 'Layer 1', tint: { kind: 'rgba', r: 91, g: 140, b: 255, a: 1 } }],
    });

    grid.focusCell(0, 0);
    const tdName = mount.querySelector('td[data-col-key="name"]');
    tdName.dispatchEvent(new MiniEvent('keydown', { key: 'w' }));
    assert.equal(hostWasdCount, 0);

    const edInput = tdName.querySelector('input');
    edInput.dispatchEvent(new MiniEvent('keydown', { key: 'Escape' }));
    assert.equal(grid.getState().isEditing, false);
    assert.equal(hostEscapeCount, 0);

    grid.focusCell(0, 1);
    const tdColor = mount.querySelector('td[data-col-key="tint"]');
    tdColor.dispatchEvent(new MiniEvent('keydown', { key: 'Enter' }));
    assert.equal(grid.getState().hasOpenPopover, true);
    const pop = doc.body.querySelector('[data-grid-core-popover]');
    assert.ok(pop);

    const popInput = pop.querySelector('input');
    popInput.dispatchEvent(new MiniEvent('keydown', { key: 'w' }));
    assert.equal(hostWasdCount, 0);

    const buttons = pop.querySelectorAll('button');
    const lastBtn = buttons[buttons.length - 1];
    lastBtn.focus();
    lastBtn.dispatchEvent(new MiniEvent('keydown', { key: 'Tab' }));
    assert.equal(doc.activeElement, popInput);

    popInput.dispatchEvent(new MiniEvent('keydown', { key: 'Escape' }));
    assert.equal(grid.getState().hasOpenPopover, false);
    assert.equal(doc.activeElement, tdColor);
    assert.equal(hostEscapeCount, 0);

    tdColor.dispatchEvent(new MiniEvent('keydown', { key: 'Escape' }));
    assert.equal(hostEscapeCount, 1);

    const outsideBtn = doc.createElement('button');
    doc.body.appendChild(outsideBtn);
    outsideBtn.dispatchEvent(new MiniEvent('keydown', { key: 'w' }));
    assert.equal(hostWasdCount, 1);

    grid.destroy();
    win.removeEventListener('keydown', onWinKeyCapture, { capture: true });
    win.removeEventListener('keydown', onWinKeyBubble);
  });

  it('keeps open editor alive across key-reconciled setRows and coalesces streaming patchCells per rAF', () => {
    const grid = createGrid(/** @type {any} */ (mount), {
      columns: [
        { key: 'name', label: 'Name', type: 'text' },
        { key: 'energy', label: 'Energy', type: 'number', options: { decimals: 2 } },
      ],
      rows: [
        { id: 'p1', name: 'Particle A', energy: 1.0 },
        { id: 'p2', name: 'Particle B', energy: 2.0 },
      ],
    });

    const row1Before = mount.querySelector('tr[data-row-key="p1"]');
    grid.focusCell(0, 0);
    const tdName = mount.querySelector('tr[data-row-key="p1"] td[data-col-key="name"]');
    tdName.dispatchEvent(new MiniEvent('keydown', { key: 'Enter' }));
    const input = tdName.querySelector('input');
    input.value = 'Draft In Progress';

    grid.setRows([
      { id: 'p1', name: 'Particle A', energy: 3.5 },
      { id: 'p2', name: 'Particle B', energy: 4.5 },
    ]);

    assert.equal(mount.querySelector('tr[data-row-key="p1"]'), row1Before);
    assert.equal(grid.getState().isEditing, true);
    assert.equal(tdName.querySelector('input').value, 'Draft In Progress');
    assert.equal(mount.querySelector('tr[data-row-key="p1"] td[data-col-key="energy"]').textContent, '3.50');

    grid.patchCells([
      { rowKey: 'p1', columnKey: 'name', value: 'ShouldNotOverwriteEditor' },
      { rowKey: 'p2', columnKey: 'energy', value: 9.1 },
    ]);
    grid.patchCells([{ rowKey: 'p2', columnKey: 'energy', value: 9.85 }]);
    assert.equal(mount.querySelector('tr[data-row-key="p2"] td[data-col-key="energy"]').textContent, '4.50');
    win.flushRaf();
    assert.equal(mount.querySelector('tr[data-row-key="p2"] td[data-col-key="energy"]').textContent, '9.85');
    assert.equal(tdName.querySelector('input').value, 'Draft In Progress');

    grid.destroy();
  });

  it('supports scrub preview->commit single transactionId, DPR thumbnail dirty tracking, Alt+Up/Down reorder, and clean destroy()', () => {
    const txs = [];
    let drawCalls = 0;
    const reg = createDefaultRegistry();
    reg.extend('number', { name: 'opacity', min: 0, max: 1, step: 0.1, decimals: 2 });

    const grid = createGrid(/** @type {any} */ (mount), {
      registry: reg,
      reorderable: true,
      columns: [
        {
          key: 'thumb',
          label: 'Thumb',
          type: 'thumbnail',
          options: { size: 24 },
          getThumbnailKey: (row) => `${row.id}:${row.thumb}`,
          draw: () => { drawCalls += 1; },
        },
        { key: 'opacity', label: 'Opacity', type: 'opacity' },
        { key: 'expand', label: '', type: 'expand' },
        { key: 'mat', label: 'Matrix', type: 'matrix', options: { mode: 'numeric' } },
      ],
      rows: [
        { id: 'L1', thumb: 'v1', opacity: 0.5, mat: [[1, 0], [0, 1]] },
        { id: 'L2', thumb: 'v1', opacity: 0.8, mat: [[2, 0], [0, 2]] },
      ],
      onChange: (ev) => txs.push(ev),
    });

    const canvas = mount.querySelector('canvas.gc-thumb-canvas');
    assert.equal(canvas.width, 48);
    assert.equal(drawCalls, 2);

    grid.setRows([
      { id: 'L1', thumb: 'v1', opacity: 0.5, mat: [[1, 0], [0, 1]] },
      { id: 'L2', thumb: 'v1', opacity: 0.8, mat: [[2, 0], [0, 2]] },
    ]);
    assert.equal(drawCalls, 2);

    const tdOp = mount.querySelector('tr[data-row-key="L1"] td[data-col-key="opacity"]');
    tdOp.dispatchEvent(new MiniEvent('pointerdown', { button: 0, clientX: 100 }));
    win._invokeListeners(new MiniEvent('pointermove', { clientX: 112 }), false);
    win._invokeListeners(new MiniEvent('pointermove', { clientX: 140 }), false);
    win._invokeListeners(new MiniEvent('pointerup', { clientX: 140 }), false);

    const scrubEvents = txs.filter((t) => t.source === 'scrub');
    assert.ok(scrubEvents.length >= 2);
    assert.equal(scrubEvents[0].phase, 'preview');
    assert.equal(scrubEvents.at(-1).phase, 'commit');
    const sharedTxId = scrubEvents[0].transactionId;
    assert.ok(scrubEvents.every((e) => e.transactionId === sharedTxId));
    assert.equal(scrubEvents.at(-1).changes[0].value, 1);

    grid.setRowExpanded('L1', true);
    assert.ok(mount.querySelector('tr.gc-detail-row[data-detail-for="L1"] [data-grid-core-matrix]'));

    grid.focusCell(0, 1);
    const tdFocus = mount.querySelector('tr[data-row-key="L1"] td[data-col-key="opacity"]');
    tdFocus.dispatchEvent(new MiniEvent('keydown', { key: 'ArrowDown', altKey: true }));
    const rowOrder = Array.from(mount.querySelectorAll('tr.gc-row')).map((tr) => tr.dataset.rowKey);
    assert.deepEqual(rowOrder, ['L2', 'L1']);

    assert.equal(getRegisteredGridCounts().grids, 1);
    grid.destroy();
    grid.destroy();
    assert.equal(getRegisteredGridCounts().grids, 0);
    assert.equal(getRegisteredGridCounts().popovers, 0);
    assert.equal(win._listenerCount('pointermove'), 0);
    assert.equal(win._listenerCount('pointerup'), 0);
  });
});
