// The grid on a canvas: drawing, zoom and all input.
import { layout, T } from '../qr/layout.js';
import { MASKS, blockPlan } from '../qr/tables.js';
import * as store from '../store.js';

const { state } = store;
const MARGIN = 4;
export const AREA_COLOURS = {
  finder: ['#1e40af', '#d3e0ff'], timing: ['#0f766e', '#bdf0e6'], align: ['#6d28d9', '#e4d8ff'], format: ['#b45309', '#fde2b8'],
  version: ['#be185d', '#fcd0e3'], data: ['#374151', '#f1f3f6'], ec: ['#166534', '#cdeed4'], remainder: ['#57534e', '#dedbd8'],
};
const AREA_OF = {
  [T.FINDER]: 'finder', [T.SEPARATOR]: 'finder', [T.TIMING]: 'timing', [T.DARK]: 'timing', [T.ALIGN]: 'align',
  [T.FORMAT]: 'format', [T.VERSION]: 'version', [T.REMAINDER]: 'remainder',
};
const RED = '#d92626', PALE = '#b9c6e3', BLUE = '#2743c9';

// The code whose bytes explain the cells: the sample if there is one, otherwise what was read.
export const explained = () => (state.sample ? state.sample : state.result?.plan ? state.result : null);

// Cells that must be marked: wrong ones and, with a sample, the ones not painted yet.
function marks() {
  const { cells, goal, sample, showSample, result, lesson } = state;
  const wrong = [], missing = [];
  if (goal || (lesson === null && sample && showSample)) {
    const target = goal ? goal.target : sample.matrix;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] === target[i] || (goal && !goal.known[i] && !goal.focus[i])) continue;
      (cells[i] ? wrong : missing).push(i);
    }
  } else if (result && result.reason !== 'untouched') {
    const lay = layout(state.version);
    for (const group of Object.values(result.patterns)) {
      const absent = group.filter((i) => !cells[i]);
      const dark = group.length ? lay.type.reduce((n, t, i) => n + (lay.base[i] && t === lay.type[group[0]] ? 1 : 0), 0) : 0;
      // More than half is missing: this pattern is simply not drawn yet.
      wrong.push(...group.filter((i) => cells[i] || absent.length * 2 <= dark));
    }
    if (result.plan && (result.ok || result.failed < result.blocks)) wrong.push(...result.formatWrong, ...result.wrong);
  }
  return { wrong, missing };
}

export class GridView {
  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.pointers = new Map();
    this.mode = null;
    this.cursor = null;
    this.space = false;
    this.version = 0;
    this.off = store.subscribe(() => this.refresh());
    this.watch = new ResizeObserver(() => this.resize());
    this.watch.observe(canvas);
    const on = (target, name, fn, opts) => { target.addEventListener(name, fn, opts); this.cleanup.push(() => target.removeEventListener(name, fn, opts)); };
    this.cleanup = [];
    on(canvas, 'pointerdown', (e) => this.down(e));
    on(canvas, 'pointermove', (e) => this.move(e));
    on(canvas, 'pointerup', (e) => this.up(e));
    on(canvas, 'pointercancel', (e) => this.up(e, true));
    on(canvas, 'wheel', (e) => this.wheel(e), { passive: false });
    on(canvas, 'contextmenu', (e) => e.preventDefault());
    on(canvas, 'keydown', (e) => this.key(e));
    on(canvas, 'blur', () => { canvas.classList.remove('by-pointer'); this.cursor = null; this.queue(); });
    on(window, 'keydown', (e) => {
      if (e.code !== 'Space' || ![document.body, canvas].includes(document.activeElement)) return;
      if (canvas.matches(':hover') || document.activeElement === canvas) e.preventDefault();
      if (!this.space) { this.space = true; canvas.classList.add('moving'); }
    });
    on(window, 'keyup', (e) => { if (e.code === 'Space') { this.space = false; canvas.classList.remove('moving'); } });
    this.resize();
  }

  destroy() { this.off(); this.watch.disconnect(); this.cleanup.forEach((fn) => fn()); cancelAnimationFrame(this.frame); }

  get size() { return layout(state.version).size; }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    const wasFit = !this.scale || this.scale <= this.fitScale() * 1.01;
    this.w = w;
    this.h = h;
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    if (wasFit) this.fit(); else { this.clamp(); this.draw(); }
  }
  refresh() {
    if (this.version !== state.version) { this.version = state.version; this.cursor = null; this.fit(); }
    this.queue();
  }
  queue() { cancelAnimationFrame(this.frame); this.frame = requestAnimationFrame(() => this.draw()); }

  fitScale() { return Math.min(this.w, this.h) / (this.size + MARGIN * 2); }
  fit() {
    if (!this.w) return;
    this.version = state.version;
    this.scale = this.fitScale();
    this.x = (this.w - this.size * this.scale) / 2;
    this.y = (this.h - this.size * this.scale) / 2;
    this.draw();
  }
  clamp() {
    const paper = (this.size + MARGIN * 2) * this.scale, m = MARGIN * this.scale;
    const side = (pos, space) => (paper <= space ? (space - paper) / 2 + m : Math.min(m, Math.max(space - paper + m, pos)));
    this.x = side(this.x, this.w);
    this.y = side(this.y, this.h);
  }
  zoom(factor, cx = this.w / 2, cy = this.h / 2) {
    const next = Math.max(this.fitScale(), Math.min(64, this.scale * factor)), k = next / this.scale;
    this.x = cx - (cx - this.x) * k;
    this.y = cy - (cy - this.y) * k;
    this.scale = next;
    this.clamp();
    this.queue();
  }

  spot(e) { const b = this.canvas.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; }
  cellAt({ x, y }) {
    const c = Math.floor((x - this.x) / this.scale), r = Math.floor((y - this.y) / this.scale);
    return r >= 0 && c >= 0 && r < this.size && c < this.size ? r * this.size + c : null;
  }
  pick(cell) { if (state.structure && cell !== null && cell !== state.picked) store.set({ picked: cell }); }

  down(e) {
    const p = this.spot(e);
    this.canvas.classList.add('by-pointer');
    if (e.pointerType !== 'touch') this.canvas.focus({ preventScroll: true });
    this.cursor = null;
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 2) {
      if (this.mode === 'draw') store.cancelStroke();
      this.mode = 'pinch';
      return;
    }
    if (this.pointers.size > 2) return;
    this.from = p;
    this.moved = false;
    if (e.button === 1 || this.space || state.tool === 'look') { this.mode = 'pan'; e.preventDefault(); return; }
    if (e.button !== 0) return;
    // A finger may be the first of two, so its cell changes only when it moves or lifts.
    this.mode = 'draw';
    store.startStroke();
    this.colour = null;
    this.last = null;
    if (e.pointerType !== 'touch') this.stroke(p);
  }
  stroke(p) {
    const cell = this.cellAt(p);
    if (cell === null) { this.last = null; return; }
    this.colour ??= 1 - state.cells[cell];
    const n = this.size;
    let r1 = Math.floor(cell / n), c1 = cell % n;
    let [r, c] = this.last ?? [r1, c1];
    const dr = Math.abs(r1 - r), dc = Math.abs(c1 - c), sr = r < r1 ? 1 : -1, sc = c < c1 ? 1 : -1;
    let err = dc - dr;
    const before = state.cells.slice();
    for (;;) {
      store.paint(r * n + c, this.colour);
      if (r === r1 && c === c1) break;
      const e2 = 2 * err;
      if (e2 > -dr) { err -= dr; c += sc; }
      if (e2 < dc) { err += dc; r += sr; }
    }
    this.last = [r1, c1];
    if (state.structure) state.picked = cell;
    if (before.some((v, i) => v !== state.cells[i])) store.painted();
  }
  move(e) {
    const p = this.spot(e), old = this.pointers.get(e.pointerId);
    if (!old) { if (e.pointerType !== 'touch') this.pick(this.cellAt(p)); return; }
    if (this.mode === 'pinch' && this.pointers.size === 2) {
      const [a0, b0] = [...this.pointers.values()];
      this.pointers.set(e.pointerId, p);
      const [a, b] = [...this.pointers.values()];
      const dist = (u, v) => Math.hypot(u.x - v.x, u.y - v.y) || 1;
      this.x += (a.x + b.x - a0.x - b0.x) / 2;
      this.y += (a.y + b.y - a0.y - b0.y) / 2;
      this.zoom(dist(a, b) / dist(a0, b0), (a.x + b.x) / 2, (a.y + b.y) / 2);
      return;
    }
    this.pointers.set(e.pointerId, p);
    if (Math.hypot(p.x - this.from.x, p.y - this.from.y) > 5) this.moved = true;
    if (this.mode === 'pan') {
      this.x += p.x - old.x;
      this.y += p.y - old.y;
      this.clamp();
      this.queue();
    } else if (this.mode === 'draw') {
      if (e.pointerType !== 'touch') this.stroke(p);
      else if (this.moved) { if (!this.last && this.colour === null) this.stroke(this.from); this.stroke(p); }
    }
  }
  up(e, cancelled = false) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);
    if (this.mode === 'draw') {
      if (cancelled) store.cancelStroke();
      else if (e.pointerType === 'touch' && !this.moved) this.stroke(p);
      store.endStroke();
      this.mode = null;
    } else if (this.mode === 'pan' && !this.moved) this.pick(this.cellAt(p));
    if (!this.pointers.size) this.mode = null; else if (this.mode === 'pinch') this.mode = 'rest';
  }
  wheel(e) {
    e.preventDefault();
    const step = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY, p = this.spot(e);
    this.zoom(Math.exp(-Math.max(-120, Math.min(120, step)) * (e.ctrlKey ? 0.01 : 0.002)), p.x, p.y);
  }
  key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    this.canvas.classList.remove('by-pointer');
    const n = this.size, move = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (move) {
      const from = this.cursor ?? (state.picked !== null ? state.picked : null);
      const r = from === null ? 0 : Math.max(0, Math.min(n - 1, Math.floor(from / n) + move[0]));
      const c = from === null ? 0 : Math.max(0, Math.min(n - 1, (from % n) + move[1]));
      this.cursor = r * n + c;
      this.reveal(r, c);
      this.pick(this.cursor);
      this.onCursor?.(this.cursor);
    } else if (e.key === 'Enter' && this.cursor !== null) { store.toggleCell(this.cursor); this.onCursor?.(this.cursor); }
    else if (e.key === '+' || e.key === '=') this.zoom(1.3);
    else if (e.key === '-') this.zoom(1 / 1.3);
    else if (e.key === '0') this.fit();
    else return;
    e.preventDefault();
    this.queue();
  }
  reveal(r, c) {
    const s = this.scale, x = this.x + c * s, y = this.y + r * s;
    if (x < s) this.x += s - x; else if (x + 2 * s > this.w) this.x -= x + 2 * s - this.w;
    if (y < s) this.y += s - y; else if (y + 2 * s > this.h) this.y -= y + 2 * s - this.h;
    this.clamp();
  }

  draw() {
    if (!this.w) return;
    const { g, scale: s } = this, n = this.size, { cells, goal, structure } = state, lay = layout(state.version);
    if (cells.length !== n * n) return;
    const dpr = window.devicePixelRatio || 1, px = (v) => Math.round(v * dpr) / dpr;
    const X = (c) => px(this.x + c * s), Y = (r) => px(this.y + r * s);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    g.fillStyle = '#fff';
    g.fillRect(X(-MARGIN), Y(-MARGIN), X(n + MARGIN) - X(-MARGIN), Y(n + MARGIN) - Y(-MARGIN));
    const c0 = Math.max(0, Math.floor(-this.x / s)), c1 = Math.min(n - 1, Math.floor((this.w - this.x) / s));
    const r0 = Math.max(0, Math.floor(-this.y / s)), r1 = Math.min(n - 1, Math.floor((this.h - this.y) / s));
    const visible = (i) => { const r = Math.floor(i / n), c = i % n; return r >= r0 && r <= r1 && c >= c0 && c <= c1; };
    const box = (i, inset = 0) => { const r = Math.floor(i / n), c = i % n; g.fillRect(X(c) + inset, Y(r) + inset, X(c + 1) - X(c) - inset * 2, Y(r + 1) - Y(r) - inset * 2); };

    const plan = structure ? explained()?.plan ?? blockPlan(state.version, state.level) : null;
    const areaOf = (i) => AREA_OF[lay.type[i]] ?? (plan.map[lay.bitOf[i] >> 3].ec ? 'ec' : 'data');
    for (let r = r0; r <= r1; r++) {
      const y = Y(r), h = Y(r + 1) - y;
      for (let c = c0; c <= c1; c++) {
        const i = r * n + c;
        if (structure) {
          g.fillStyle = AREA_COLOURS[areaOf(i)][cells[i] ? 0 : 1];
          g.fillRect(X(c), y, X(c + 1) - X(c), h);
        } else if (cells[i]) {
          let e = c;
          while (e < c1 && cells[r * n + e + 1]) e++;
          g.fillStyle = '#000';
          g.fillRect(X(c), y, X(e + 1) - X(c), h);
          c = e;
        }
      }
    }

    const { wrong, missing } = marks();
    g.fillStyle = PALE;
    g.globalAlpha = structure ? 0.45 : 1;
    for (const i of missing) {
      if (!visible(i)) continue;
      if (structure) g.fillStyle = AREA_COLOURS[areaOf(i)][0];
      box(i);
    }
    g.globalAlpha = 1;

    if (goal?.id === 'mask') {
      const flips = MASKS[state.sample.mask];
      g.fillStyle = 'rgba(39, 67, 201, .34)';
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (goal.focus[r * n + c] && flips(r, c)) box(r * n + c);
    }
    // In a lesson everything that does not belong to the step fades.
    if (goal && goal.count && goal.id !== 'check') {
      g.fillStyle = 'rgba(255, 255, 255, .72)';
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (!goal.focus[r * n + c]) box(r * n + c);
    }

    if (s >= 4) {
      g.fillStyle = 'rgba(84, 122, 196, .38)';
      const t = 1 / dpr;
      for (let c = Math.max(0, c0); c <= c1 + 1; c++) g.fillRect(X(c), Y(r0), t, Y(r1 + 1) - Y(r0));
      for (let r = r0; r <= r1 + 1; r++) g.fillRect(X(c0), Y(r), X(c1 + 1) - X(c0), t);
    }

    if (goal?.id === 'place' && s >= 6) this.bytes(g, lay, X, Y, visible);
    if ((goal || structure) && s >= 11) this.rulers(g, X, Y, r0, r1, c0, c1);

    // Wrong cells: a cross, so that the mark does not depend on colour vision.
    g.lineCap = 'round';
    for (const i of wrong) {
      if (!visible(i)) continue;
      const r = Math.floor(i / n), c = i % n, x = X(c), y = Y(r), w = X(c + 1) - x;
      if (s < 6) { g.fillStyle = RED; g.fillRect(x, y, w, w); continue; }
      const m = w * 0.26;
      for (const [colour, width] of [['#fff', Math.max(3, w * 0.24)], [RED, Math.max(1.5, w * 0.13)]]) {
        g.strokeStyle = colour;
        g.lineWidth = width;
        g.beginPath();
        g.moveTo(x + m, y + m); g.lineTo(x + w - m, y + w - m);
        g.moveTo(x + w - m, y + m); g.lineTo(x + m, y + w - m);
        g.stroke();
      }
    }

    const frame = structure ? state.picked : null;
    for (const [i, width] of [[frame, 2], [this.cursor, 3]]) {
      if (i === null || i === undefined || i >= n * n) continue;
      const r = Math.floor(i / n), c = i % n;
      g.strokeStyle = '#fff'; g.lineWidth = width + 2; g.strokeRect(X(c), Y(r), X(c + 1) - X(c), Y(r + 1) - Y(r));
      g.strokeStyle = BLUE; g.lineWidth = width; g.strokeRect(X(c), Y(r), X(c + 1) - X(c), Y(r + 1) - Y(r));
    }
  }

  // Outlines and numbers of bytes along the snake.
  bytes(g, lay, X, Y, visible) {
    const n = this.size, byte = (r, c) => (r < 0 || c < 0 || r >= n || c >= n || lay.bitOf[r * n + c] < 0 ? -1 : lay.bitOf[r * n + c] >> 3);
    g.fillStyle = BLUE;
    const total = lay.order.length >> 3;
    lay.order.forEach((i, bit) => {
      if (!visible(i)) return;
      const r = Math.floor(i / n), c = i % n, b = bit >> 3;
      if (byte(r - 1, c) !== b) g.fillRect(X(c), Y(r) - 0.75, X(c + 1) - X(c), 1.5);
      if (byte(r, c - 1) !== b) g.fillRect(X(c) - 0.75, Y(r), 1.5, Y(r + 1) - Y(r));
      if (byte(r + 1, c) === -1) g.fillRect(X(c), Y(r + 1) - 0.75, X(c + 1) - X(c), 1.5);
      if (byte(r, c + 1) === -1) g.fillRect(X(c + 1) - 0.75, Y(r), 1.5, Y(r + 1) - Y(r));
    });
    if (this.scale < 13) return;
    g.font = `600 ${Math.min(15, this.scale * (total > 100 ? 0.42 : 0.55))}px ui-monospace, Menlo, Consolas, monospace`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let b = 0; b < total; b++) {
      const i = lay.order[b * 8];
      if (!visible(i)) continue;
      const r = Math.floor(i / n), c = i % n, x = (X(c) + X(c + 1)) / 2, y = (Y(r) + Y(r + 1)) / 2;
      g.fillStyle = state.cells[i] ? '#fff' : BLUE;
      g.fillText(String(b), x, y + 0.5);
    }
  }
  rulers(g, X, Y, r0, r1, c0, c1) {
    const s = this.scale, step = s >= 17 ? 1 : 2;
    g.fillStyle = '#5b6b91';
    g.font = `${Math.min(12, s * 0.62)}px ui-monospace, Menlo, Consolas, monospace`;
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    for (let c = c0; c <= c1; c++) if (c % step === 0) g.fillText(String(c), (X(c) + X(c + 1)) / 2, Math.max(Y(0) - s * 0.7, 8));
    g.textAlign = 'right';
    for (let r = r0; r <= r1; r++) if (r % step === 0) g.fillText(String(r), Math.max(X(0) - s * 0.35, 18), (Y(r) + Y(r + 1)) / 2);
  }
}
