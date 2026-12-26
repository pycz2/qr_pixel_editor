// The whole state of the page and everything that can change it.
import { decode } from './qr/decode.js';
import { encode, fits, smallestVersion } from './qr/encode.js';
import { layout } from './qr/layout.js';
import { pack, unpack } from './pack.js';
import { STEPS, stepGoal } from './lesson.js';
import { detectLanguage, setLanguage } from './i18n/index.js';
import { cameraReads } from './image.js';

const KEY = 'qr-cells';
const HISTORY = 200;
const listeners = new Set();
let saveTimer = 0, cameraTimer = 0, noticeTimer = 0;

const prefs = (() => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } })();
const saved = unpack(prefs.grid);

export const state = {
  version: saved?.version ?? 1,
  cells: saved?.cells ?? layout(1).base.slice(),
  rev: 0,
  past: [],
  future: [],
  text: typeof prefs.text === 'string' ? prefs.text : '',
  level: ['L', 'M', 'Q', 'H'].includes(prefs.level) ? prefs.level : 'M',
  mask: Number.isInteger(prefs.mask) && prefs.mask >= 0 && prefs.mask < 8 ? prefs.mask : null,
  showSample: prefs.showSample !== false,
  structure: prefs.structure === true,
  depth: [1, 2, 3].includes(prefs.depth) ? prefs.depth : 1,
  lang: prefs.lang ?? detectLanguage(),
  theme: ['light', 'dark'].includes(prefs.theme) ? prefs.theme : 'auto',
  tool: 'draw',
  lesson: null,
  picked: null,
  notice: null,
  camera: true,
  result: null,
  sample: null,
  goal: null,
};

export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => fn());

let sampleKey = '', goalKey = '';
function refresh() {
  const s = state;
  const key = JSON.stringify([s.text, s.version, s.level, s.mask]);
  if (key !== sampleKey) {
    sampleKey = key;
    s.sample = encode(s.text, { version: s.version, level: s.level, mask: s.mask });
  }
  const gk = s.lesson === null || !s.sample ? '' : `${s.lesson}|${key}`;
  if (gk !== goalKey) { goalKey = gk; s.goal = gk ? stepGoal(s.sample, s.lesson) : null; }
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 300);
}
function saveNow() {
  clearTimeout(saveTimer);
  const { version, cells, text, level, mask, showSample, structure, depth, lang, theme } = state;
  try { localStorage.setItem(KEY, JSON.stringify({ grid: pack(version, cells), text, level, mask, showSample, structure, depth, lang, theme })); } catch {
    if (!save.told) { save.told = true; notify('storageFail'); }
  }
}
addEventListener('pagehide', saveNow);

export function set(patch) {
  Object.assign(state, patch);
  refresh();
  save();
  emit();
}

function changed() {
  const s = state;
  s.rev++;
  s.result = decode(s.cells, s.version);
  clearTimeout(cameraTimer);
  if (s.result.ok && s.result.patternCount) {
    const rev = s.rev;
    cameraTimer = setTimeout(async () => {
      const ok = await cameraReads(s.cells, s.version).catch(() => !s.result.patterns.finder.length);
      if (rev === s.rev && ok !== s.camera) set({ camera: ok });
    }, 200);
  } else s.camera = true;
  set({});
}

const snapshot = () => ({ version: state.version, cells: state.cells.slice() });
function remember() {
  state.past.push(snapshot());
  if (state.past.length > HISTORY) state.past.shift();
  state.future = [];
}

let stroke = null;
export function startStroke() { stroke = { before: snapshot(), dirty: false }; }
export function paint(cell, value) {
  if (state.cells[cell] === value) return;
  if (stroke && !stroke.dirty) {
    stroke.dirty = true;
    state.past.push(stroke.before);
    if (state.past.length > HISTORY) state.past.shift();
    stroke.future = state.future;
    state.future = [];
  }
  state.cells[cell] = value;
}
export const painted = changed;
export function endStroke() { stroke = null; }
// The second finger came down: the person wants to move the grid, so take the stroke back.
export function cancelStroke() {
  if (stroke?.dirty) { state.cells = stroke.before.cells; state.past.pop(); state.future = stroke.future; changed(); }
  stroke = null;
}

export function toggleCell(cell) {
  remember();
  state.cells[cell] ^= 1;
  changed();
}
export function replaceGrid(version, cells) {
  remember();
  Object.assign(state, { version, cells, picked: null });
  changed();
}
function travel(from, to) {
  if (!from.length) return;
  to.push(snapshot());
  Object.assign(state, from.pop(), { picked: null });
  changed();
}
export const undo = () => travel(state.past, state.future);
export const redo = () => travel(state.future, state.past);

export const emptyGrid = (version) => layout(version).base.slice();
export const chooseSize = (version) => { if (version !== state.version) replaceGrid(version, emptyGrid(version)); };
export const keepPatterns = () => replaceGrid(state.version, emptyGrid(state.version));
export const clearAll = () => replaceGrid(state.version, new Uint8Array(state.cells.length));
export const fillSample = () => { if (state.sample) replaceGrid(state.version, state.sample.matrix.slice()); };

// The size follows the text only while the person has drawn nothing.
export function changeSample(patch) {
  Object.assign(state, patch);
  if (state.text && state.result.reason === 'untouched') {
    const need = smallestVersion(state.text, state.level);
    if (need && need !== state.version) {
      state.cells = state.result.blank ? new Uint8Array(layout(need).size ** 2) : emptyGrid(need);
      state.version = need;
      state.picked = null;
      return changed();
    }
  }
  set({});
}
export const sampleFits = () => fits(state.text, state.version, state.level);
export const neededVersion = () => smallestVersion(state.text, state.level);

export function openLesson(step = 0) {
  state.lesson = step;
  if (!state.text) changeSample({ text: 'HELLO' }); else changeSample({});
}
export const goStep = (step) => set({ lesson: Math.max(0, Math.min(STEPS.length - 1, step)) });
export function drawStep() {
  const { goal, cells, version } = state;
  const next = cells.slice();
  goal.focus.forEach((on, i) => { if (on) next[i] = goal.target[i]; });
  replaceGrid(version, next);
}

export function notify(key, args, extra) {
  clearTimeout(noticeTimer);
  state.notice = key ? { key, args, extra } : null;
  if (key && !extra) noticeTimer = setTimeout(() => notify(null), 7000);
  emit();
}

export async function chooseLanguage(lang) {
  try { await setLanguage(lang); } catch { lang = 'en'; await setLanguage(lang); }
  set({ lang });
}
export function chooseTheme(theme) {
  if (theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme;
  set({ theme });
}

function openHash() {
  if (!location.hash.startsWith('#g=')) return;
  const grid = unpack(location.hash.slice(3));
  history.replaceState(null, '', location.pathname + location.search);
  if (!grid) return notify('linkBad');
  replaceGrid(grid.version, grid.cells);
  notify('linkOpened');
}

export async function start() {
  changed();
  await chooseLanguage(state.lang);
  chooseTheme(state.theme);
  openHash();
  addEventListener('hashchange', openHash);
}
