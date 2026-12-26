// The lesson: which cells belong to each step and what they must look like.
import { layout, T } from './qr/layout.js';

export const STEPS = ['size', 'finder', 'timing', 'align', 'bits', 'pad', 'ecc', 'order', 'place', 'mask', 'format', 'version', 'check'];
const TYPES = {
  finder: [T.FINDER, T.SEPARATOR],
  timing: [T.TIMING, T.DARK],
  align: [T.ALIGN],
  place: [T.DATA, T.REMAINDER],
  mask: [T.DATA, T.REMAINDER],
  format: [T.FORMAT],
  version: [T.VERSION],
};
export const STEP_OF_TYPE = {
  [T.FINDER]: 'finder', [T.SEPARATOR]: 'finder', [T.TIMING]: 'timing', [T.DARK]: 'timing', [T.ALIGN]: 'align',
  [T.FORMAT]: 'format', [T.VERSION]: 'version', [T.DATA]: 'place', [T.REMAINDER]: 'order',
};

// focus: cells of this step. known: cells of this step and all steps before it.
export function stepGoal(sample, index) {
  const lay = layout(sample.version);
  const id = STEPS[index];
  const now = new Set(id === 'check' ? Object.values(T) : TYPES[id] ?? []);
  const before = new Set(STEPS.slice(0, index + 1).flatMap((s) => TYPES[s] ?? []));
  const target = index < STEPS.indexOf('mask') ? sample.plain : sample.matrix;
  const n = target.length;
  const focus = new Uint8Array(n), known = new Uint8Array(n);
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (now.has(lay.type[i])) { focus[i] = 1; count++; }
    if (before.has(lay.type[i])) known[i] = 1;
  }
  return { id, target, focus, known, count };
}

// Lessons open in any order, so the grid may lack what the lessons before this one draw.
// Returns the grid with those cells filled in, or null when they are all in place.
export function withEarlier(before, goal, cells) {
  if (!before || goal.id === 'check') return null;
  let ready = true;
  const next = cells.slice();
  for (let i = 0; i < cells.length; i++) {
    if (!before.known[i]) continue;
    next[i] = before.target[i];
    // The mask lesson repaints cells of the lesson before it: either look is right.
    if (cells[i] !== before.target[i] && cells[i] !== goal.target[i]) ready = false;
  }
  return ready ? null : next;
}
