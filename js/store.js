// The whole state of the page and everything that can change it.
import { decode } from './qr/decode.js';
import { encode, fits, smallestVersion } from './qr/encode.js';
import { layout } from './qr/layout.js';
import { pack, unpack } from './pack.js';
import { STEPS, stepGoal, withEarlier } from './lesson.js';
import { detectLanguage, setLanguage } from './i18n/index.js';
import { cameraReads } from './image.js';

const KEY = 'qr-cells';
const HISTORY = 200;
const listeners = new Set();
let saveTimer = 0, cameraTimer = 0, noticeTimer = 0;

const prefs = (() => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } })();
const oneOf = (list, value, other) => (list.includes(value) ? value : other);

// The editor and the lessons each have a drawing, a text and a history of their own.
function place(from, version, cells, text) {
  const grid = unpack(from?.grid);
  return {
    version: grid?.version ?? version,
    cells: grid?.cells ?? cells,
    past: [],
    future: [],
    text: typeof from?.text === 'string' ? from.text : text,
    level: oneOf(['L', 'M', 'Q', 'H'], from?.level, 'M'),
    mask: oneOf([0, 1, 2, 3, 4, 5, 6, 7], from?.mask, null),
  };
}
let away = place(prefs.learn, 1, new Uint8Array(layout(1).size ** 2), 'HELLO');

export const state = {
  ...place(prefs, 1, layout(1).base.slice(), ''),
  mode: 'edit',
  done: STEPS.filter((id) => prefs.learn?.done?.includes?.(id)),
  rev: 0,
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
  before: null,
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
  if (gk !== goalKey) {
    goalKey = gk;
    s.goal = gk ? stepGoal(s.sample, s.lesson) : null;
    s.before = gk && s.lesson ? stepGoal(s.sample, s.lesson - 1) : null;
  }
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 300);
}
function saveNow() {
  clearTimeout(saveTimer);
  const { done, showSample, structure, depth, lang, theme } = state;
  const kept = ({ version, cells, text, level, mask }) => ({ grid: pack(version, cells), text, level, mask });
  const [edit, learn] = state.mode === 'edit' ? [state, away] : [away, state];
  try { localStorage.setItem(KEY, JSON.stringify({ ...kept(edit), learn: { ...kept(learn), done }, showSample, structure, depth, lang, theme })); } catch {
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
// In the lessons the person draws the patterns too, so a new grid there has none.
export const chooseSize = (version) => {
  if (version !== state.version) replaceGrid(version, state.mode === 'learn' ? new Uint8Array(layout(version).size ** 2) : emptyGrid(version));
};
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

// The address names the open part of the page: nothing, #learn or #learn=mask.
export const lessonLink = (step) => `#learn=${STEPS[step]}`;
function show(mode, lesson) {
  if (mode !== state.mode) {
    const back = Object.fromEntries(Object.keys(away).map((k) => [k, state[k]]));
    Object.assign(state, away, { mode, notice: null });
    away = back;
    stroke = null;
  }
  Object.assign(state, { lesson, picked: null });
  changed();
}
function go(hash) {
  if (location.hash !== hash) history.pushState(null, '', location.pathname + location.search + hash);
  route();
}
export const openEditor = () => { if (state.mode !== 'edit') go(''); };
export const openLessons = () => go('#learn');
export const openLesson = (step) => go(lessonLink(step));
export function finishLesson() {
  const { lesson, done } = state;
  state.done = STEPS.filter((id, i) => i === lesson || done.includes(id));
  if (lesson < STEPS.length - 1) openLesson(lesson + 1); else openLessons();
}
export function restartLessons() {
  state.done = [];
  clearAll();
  openLesson(0);
}
export const missingEarlier = () => (state.goal ? withEarlier(state.before, state.goal, state.cells) : null);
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

function route() {
  const [, learn, id] = location.hash.match(/^#(learn)(?:=(\w+))?$/) ?? [];
  const step = STEPS.indexOf(id);
  show(learn ? 'learn' : 'edit', step < 0 ? null : step);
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
  route();
  addEventListener('hashchange', route);
}
