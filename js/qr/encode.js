// Builds a QR code and keeps every intermediate result, because the lessons show them.
import { ALNUM, LEVEL_BITS, MASKS, MAX_VERSION, MODE_BITS, blockPlan, countBits, formatParts, versionParts } from './tables.js';
import { layout, T } from './layout.js';
import { remainder } from './gf.js';

const bin = (v, n) => v.toString(2).padStart(n, '0');

export function modeFor(text) {
  if (/^[0-9]+$/.test(text)) return 'num';
  if ([...text].every((ch) => ALNUM.includes(ch))) return 'alnum';
  return 'byte';
}

// Splits the text into groups that turn into bits together.
function groups(text, mode) {
  const out = [];
  if (mode === 'num') {
    for (let i = 0; i < text.length; i += 3) {
      const s = text.slice(i, i + 3);
      out.push({ label: s, note: String(+s), bits: bin(+s, [0, 4, 7, 10][s.length]) });
    }
  } else if (mode === 'alnum') {
    for (let i = 0; i < text.length; i += 2) {
      const a = ALNUM.indexOf(text[i]);
      if (i + 1 < text.length) {
        const b = ALNUM.indexOf(text[i + 1]);
        out.push({ label: text.slice(i, i + 2), note: `45·${a} + ${b} = ${45 * a + b}`, bits: bin(45 * a + b, 11) });
      } else out.push({ label: text[i], note: String(a), bits: bin(a, 6) });
    }
  } else {
    const enc = new TextEncoder();
    for (const ch of text) {
      const bytes = [...enc.encode(ch)];
      out.push({ label: ch, note: bytes.join(', '), bits: bytes.map((b) => bin(b, 8)).join('') });
    }
  }
  return out;
}

const lengthOf = (text, mode) => (mode === 'byte' ? new TextEncoder().encode(text).length : text.length);

function bitsNeeded(text, mode, version) {
  const n = lengthOf(text, mode);
  const body = mode === 'num' ? Math.floor(n / 3) * 10 + [0, 4, 7][n % 3] : mode === 'alnum' ? Math.floor(n / 2) * 11 + (n % 2) * 6 : n * 8;
  return n < 2 ** countBits(mode, version) ? 4 + countBits(mode, version) + body : Infinity;
}

export const fits = (text, version, level) => bitsNeeded(text, modeFor(text), version) <= blockPlan(version, level).data * 8;

export function smallestVersion(text, level) {
  for (let v = 1; v <= MAX_VERSION; v++) if (fits(text, v, level)) return v;
  return null;
}

// Penalty score of a finished grid: the four rules of the standard.
export function penalty(m, size) {
  let runs = 0, squares = 0, finders = 0, dark = 0;
  for (let dir = 0; dir < 2; dir++) {
    for (let i = 0; i < size; i++) {
      let run = 0, last = -1, window = 0;
      for (let j = 0; j < size; j++) {
        const v = dir ? m[j * size + i] : m[i * size + j];
        if (v === last) { run++; if (run === 5) runs += 3; else if (run > 5) runs++; } else { run = 1; last = v; }
        window = ((window << 1) | v) & 0x7ff;
        if (j >= 10 && (window === 0b10111010000 || window === 0b00001011101)) finders += 40;
      }
    }
  }
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
    const v = m[r * size + c];
    dark += v;
    if (r + 1 < size && c + 1 < size && v === m[r * size + c + 1] && v === m[(r + 1) * size + c] && v === m[(r + 1) * size + c + 1]) squares += 3;
  }
  const balance = Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
  return { runs, squares, finders, balance, total: runs + squares + finders + balance };
}

export function drawFormat(m, lay, level, mask) {
  const { bits } = formatParts(level, mask);
  lay.format.forEach((pair, i) => pair.forEach((cell) => { m[cell] = (bits >> i) & 1; }));
}

// Returns null when the text does not fit.
export function encode(text, { version, level = 'M', mask = null }) {
  if (!text || !fits(text, version, level)) return null;
  const mode = modeFor(text);
  const plan = blockPlan(version, level);
  const lay = layout(version);
  const { size } = lay;

  const items = [];
  let bits = '';
  const add = (kind, s, label = '', note = '') => { items.push({ kind, start: bits.length, end: bits.length + s.length, bits: s, label, note }); bits += s; };
  add('mode', bin(MODE_BITS[mode], 4), mode);
  add('count', bin(lengthOf(text, mode), countBits(mode, version)), String(lengthOf(text, mode)));
  for (const g of groups(text, mode)) add('char', g.bits, g.label, g.note);
  const capacity = plan.data * 8;
  add('end', '0'.repeat(Math.min(4, capacity - bits.length)));
  if (bits.length % 8) add('fill', '0'.repeat(8 - (bits.length % 8)));
  for (let i = 0; bits.length < capacity; i++) add('pad', bin(i % 2 ? 0x11 : 0xec, 8));

  const data = Array.from({ length: plan.data }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2));
  const blocks = plan.dataSizes.map((n, i) => {
    const d = data.slice(plan.starts[i], plan.starts[i] + n);
    return { data: d, ec: remainder(d, plan.ec) };
  });
  const codewords = plan.map.map(({ block, pos, ec }) => (ec ? blocks[block].ec[pos - plan.dataSizes[block]] : blocks[block].data[pos]));

  const plain = lay.base.slice(); // data without a mask and without format bits
  lay.order.forEach((cell, i) => { plain[cell] = i >> 3 < codewords.length ? (codewords[i >> 3] >> (7 - (i & 7))) & 1 : 0; });

  const scores = [];
  let best = null;
  for (let k = 0; k < 8; k++) {
    const m = plain.slice();
    for (const cell of lay.order) if (MASKS[k](Math.floor(cell / size), cell % size)) m[cell] ^= 1;
    drawFormat(m, lay, level, k);
    const score = penalty(m, size);
    scores.push(score);
    if (mask === null ? !best || score.total < scores[best.mask].total : k === mask) best = { mask: k, matrix: m };
  }
  return {
    text, version, level, mode, size, items, bits, data, blocks, codewords, plan, plain, scores,
    mask: best.mask, matrix: best.matrix,
    levelBits: LEVEL_BITS[level],
    format: formatParts(level, best.mask),
    versionInfo: version >= 7 ? versionParts(version) : null,
  };
}

export { T };
