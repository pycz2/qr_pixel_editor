// Which cell of the grid does what. Cells are numbered row * size + column.
import { alignmentPositions, sizeOf, versionParts } from './tables.js';

export const T = { FINDER: 1, SEPARATOR: 2, TIMING: 3, ALIGN: 4, DARK: 5, FORMAT: 6, VERSION: 7, DATA: 8, REMAINDER: 9 };

const cache = new Map();
export function layout(version) {
  if (cache.has(version)) return cache.get(version);
  const size = sizeOf(version);
  const type = new Uint8Array(size * size);
  const base = new Uint8Array(size * size); // fixed patterns, everything else is white
  const at = (r, c) => r * size + c;
  const put = (r, c, t, v) => { type[at(r, c)] = t; base[at(r, c)] = v ? 1 : 0; };

  for (let i = 0; i < size; i++) { put(6, i, T.TIMING, i % 2 === 0); put(i, 6, T.TIMING, i % 2 === 0); }

  const pos = alignmentPositions(version);
  const centres = [];
  for (const r of pos) for (const c of pos) {
    if ((r === 6 && (c === 6 || c === size - 7)) || (r === size - 7 && c === 6)) continue;
    centres.push([r, c]);
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) put(r + dr, c + dc, T.ALIGN, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
  }
  for (const [r0, c0] of [[3, 3], [3, size - 4], [size - 4, 3]]) {
    for (let dr = -4; dr <= 4; dr++) for (let dc = -4; dc <= 4; dc++) {
      const r = r0 + dr, c = c0 + dc;
      if (r < 0 || c < 0 || r >= size || c >= size) continue;
      const d = Math.max(Math.abs(dr), Math.abs(dc));
      put(r, c, d === 4 ? T.SEPARATOR : T.FINDER, d !== 2 && d !== 4);
    }
  }
  // format[k] lists the two cells that hold bit k, the lowest bit first.
  const format = [];
  for (let i = 0; i < 15; i++) {
    const a = i < 6 ? at(i, 8) : i === 6 ? at(7, 8) : i === 7 ? at(8, 8) : i === 8 ? at(8, 7) : at(8, 14 - i);
    const b = i < 8 ? at(8, size - 1 - i) : at(size - 15 + i, 8);
    format.push([a, b]);
    type[a] = type[b] = T.FORMAT;
    base[a] = base[b] = 0;
  }
  put(size - 8, 8, T.DARK, 1);

  const versionCells = [];
  if (version >= 7) {
    const { bits } = versionParts(version);
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3), b = Math.floor(i / 3), v = (bits >> i) & 1;
      put(b, a, T.VERSION, v);
      put(a, b, T.VERSION, v);
      versionCells.push([at(b, a), at(a, b)]);
    }
  }

  // Zigzag: pairs of columns from the right, up and down in turn, column 6 skipped.
  const order = [];
  const bitOf = new Int32Array(size * size).fill(-1);
  let up = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    for (let i = 0; i < size; i++) {
      const r = up ? size - 1 - i : i;
      for (const c of [right, right - 1]) if (!type[at(r, c)]) { bitOf[at(r, c)] = order.length; order.push(at(r, c)); }
    }
    up = !up;
  }
  const whole = order.length & ~7;
  order.forEach((cell, i) => { type[cell] = i < whole ? T.DATA : T.REMAINDER; });

  const result = { version, size, type, base, order, bitOf, format, versionCells, centres, alignment: pos };
  cache.set(version, result);
  return result;
}
