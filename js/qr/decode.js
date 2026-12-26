// Reads a grid whose size is known and explains what is wrong when it cannot.
import { ALNUM, LEVELS, MASKS, blockPlan, countBits, formatParts } from './tables.js';
import { layout, T } from './layout.js';
import { correct } from './gf.js';
import { drawFormat } from './encode.js';

const FORMATS = LEVELS.flatMap((level) => Array.from({ length: 8 }, (_, mask) => ({ level, mask, bits: formatParts(level, mask).bits })));
const popcount = (v) => { let n = 0; for (; v; v &= v - 1) n++; return n; };

// Format candidates of both copies, the closest first. At most 3 wrong bits can be repaired.
function readFormat(cells, lay) {
  const found = [];
  for (const copy of [0, 1]) {
    let bits = 0;
    lay.format.forEach((pair, i) => { bits |= cells[pair[copy]] << i; });
    for (const f of FORMATS) {
      const distance = popcount(bits ^ f.bits);
      if (distance <= 3) found.push({ ...f, distance });
    }
  }
  found.sort((a, b) => a.distance - b.distance);
  return found.filter((f, i) => found.findIndex((g) => g.level === f.level && g.mask === f.mask) === i);
}

const ECI_LABELS = {
  1: 'iso-8859-1', 3: 'iso-8859-1', 4: 'iso-8859-2', 5: 'iso-8859-3', 6: 'iso-8859-4', 7: 'iso-8859-5', 8: 'iso-8859-6',
  9: 'iso-8859-7', 10: 'iso-8859-8', 11: 'iso-8859-9', 13: 'windows-874', 15: 'iso-8859-13', 16: 'iso-8859-14', 17: 'iso-8859-15',
  18: 'iso-8859-16', 20: 'shift_jis', 21: 'windows-1250', 22: 'windows-1251', 23: 'windows-1252', 24: 'windows-1256', 25: 'utf-16be',
  26: 'utf-8', 27: 'ascii', 28: 'big5', 29: 'gb18030', 30: 'euc-kr', 32: 'gb18030',
};

function textOf(bytes, eci) {
  const u8 = Uint8Array.from(bytes);
  const labels = eci !== null && ECI_LABELS[eci] ? [ECI_LABELS[eci]] : ['utf-8', 'shift_jis', 'iso-8859-1'];
  for (const label of labels) {
    try { return { text: new TextDecoder(label, { fatal: true, ignoreBOM: true }).decode(u8), label }; } catch { /* next encoding */ }
  }
  return { text: new TextDecoder('iso-8859-1').decode(u8), label: 'iso-8859-1' };
}

// Turns the repaired data bytes into text. Throws an Error with a short code on broken data.
export function parse(data, version) {
  const total = data.length * 8;
  let at = 0;
  const items = [];
  const take = (n) => {
    if (at + n > total) throw new Error('truncated');
    let v = 0;
    for (let i = 0; i < n; i++, at++) v = v * 2 + ((data[at >> 3] >> (7 - (at & 7))) & 1);
    return v;
  };
  const push = (kind, start, label = '') => items.push({ kind, start, end: at, label });
  let text = '', eci = null, part = null;
  const modes = [];
  while (total - at >= 4) {
    const start = at;
    const code = take(4);
    if (code === 0) { push('end', start); break; }
    if (code === 7) {
      let v = take(8);
      if ((v & 0xc0) === 0x80) v = ((v & 0x3f) << 8) | take(8);
      else if ((v & 0xe0) === 0xc0) v = ((v & 0x1f) << 16) | take(16);
      eci = v;
      push('eci', start, String(v));
      continue;
    }
    if (code === 3) { part = { index: take(4) + 1, total: take(4) + 1 }; take(8); push('part', start, `${part.index}/${part.total}`); continue; }
    if (code === 5) { push('mode', start, 'FNC1'); continue; }
    if (code === 9) { take(8); push('mode', start, 'FNC1'); continue; }
    const mode = { 1: 'num', 2: 'alnum', 4: 'byte', 8: 'kanji' }[code];
    if (!mode) throw new Error('mode');
    modes.push(mode);
    push('mode', start, mode);
    const countStart = at;
    const count = take(countBits(mode, version));
    push('count', countStart, String(count));
    if (mode === 'num') {
      for (let left = count; left > 0; left -= 3) {
        const s = at, n = Math.min(3, left), v = take([0, 4, 7, 10][n]);
        if (v >= 10 ** n) throw new Error('symbol');
        const chars = String(v).padStart(n, '0');
        text += chars; push('char', s, chars);
      }
    } else if (mode === 'alnum') {
      for (let left = count; left > 0; left -= 2) {
        const s = at, v = take(left > 1 ? 11 : 6);
        if (v >= (left > 1 ? 45 * 45 : 45)) throw new Error('symbol');
        const chars = left > 1 ? ALNUM[Math.floor(v / 45)] + ALNUM[v % 45] : ALNUM[v];
        text += chars; push('char', s, chars);
      }
    } else if (mode === 'kanji') {
      for (let i = 0; i < count; i++) {
        const s = at, v = take(13);
        let code2 = (Math.floor(v / 0xc0) << 8) | v % 0xc0;
        code2 += code2 < 0x1f00 ? 0x8140 : 0xc140;
        const ch = new TextDecoder('shift_jis').decode(Uint8Array.of(code2 >> 8, code2 & 255));
        text += ch; push('char', s, ch);
      }
    } else {
      const s = at, bytes = [];
      for (let i = 0; i < count; i++) bytes.push(take(8));
      const { text: chunk, label } = textOf(bytes, eci);
      text += chunk;
      if (label === 'utf-8') {
        const enc = new TextEncoder();
        let p = s;
        for (const ch of chunk) { const n = enc.encode(ch).length * 8; items.push({ kind: 'char', start: p, end: p + n, label: ch }); p += n; }
      } else if (chunk.length === count) [...chunk].forEach((ch, i) => items.push({ kind: 'char', start: s + i * 8, end: s + i * 8 + 8, label: ch }));
      else items.push({ kind: 'char', start: s, end: at, label: chunk });
    }
  }
  const next = (at + 7) & ~7;
  if (next > at) items.push({ kind: 'fill', start: at, end: Math.min(next, total), label: '' });
  for (let p = next; p < total; p += 8) items.push({ kind: 'pad', start: p, end: p + 8, label: '' });
  return { text, items, part, modes };
}

// Wrong cells of the fixed patterns, by kind.
export function patternErrors(cells, lay) {
  const out = { finder: [], timing: [], align: [], version: [] };
  const key = { [T.FINDER]: 'finder', [T.SEPARATOR]: 'finder', [T.TIMING]: 'timing', [T.ALIGN]: 'align', [T.DARK]: 'timing', [T.VERSION]: 'version' };
  for (let i = 0; i < cells.length; i++) {
    const k = key[lay.type[i]];
    if (k && cells[i] !== lay.base[i]) out[k].push(i);
  }
  return out;
}

function tryFormat(cells, lay, format) {
  const { version, size, order } = lay;
  const plan = blockPlan(version, format.level);
  const mask = MASKS[format.mask];
  const blocks = plan.dataSizes.map((n) => new Array(n + plan.ec));
  const raw = new Array(plan.total);
  for (let i = 0; i < plan.total; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) {
      const cell = order[i * 8 + b];
      v = (v << 1) | (cells[cell] ^ (mask(Math.floor(cell / size), cell % size) ? 1 : 0));
    }
    raw[i] = v;
    blocks[plan.map[i].block][plan.map[i].pos] = v;
  }
  const fixes = blocks.map((b) => correct(b, plan.ec, plan.fixable));
  const wrong = [];
  for (let i = 0; i < plan.total; i++) {
    const { block, pos } = plan.map[i];
    if (!fixes[block]) continue;
    const diff = raw[i] ^ blocks[block][pos];
    for (let b = 0; diff && b < 8; b++) if ((diff >> (7 - b)) & 1) wrong.push(order[i * 8 + b]);
  }
  const ideal = cells.slice();
  drawFormat(ideal, lay, format.level, format.mask);
  const formatWrong = lay.format.flat().filter((cell) => ideal[cell] !== cells[cell]);
  const failed = fixes.filter((f) => !f).length;
  const base = {
    level: format.level, mask: format.mask, plan, formatWrong, wrong,
    blocks: plan.count, failed,
    fixedBytes: fixes.reduce((n, f) => n + (f ? f.length : 0), 0),
    worst: Math.max(0, ...fixes.map((f) => (f ? f.length : 0))),
  };
  if (failed) return { ok: false, reason: 'damage', ...base };
  try {
    const parsed = parse(blocks.flatMap((b, i) => b.slice(0, plan.dataSizes[i])), version);
    if (!parsed.text) return { ok: false, reason: 'empty', ...base };
    return { ok: true, ...base, ...parsed };
  } catch {
    return { ok: false, reason: 'content', ...base };
  }
}

export function decode(cells, version) {
  const lay = layout(version);
  const patterns = patternErrors(cells, lay);
  const patternCount = Object.values(patterns).reduce((n, a) => n + a.length, 0);
  const common = { version, patterns, patternCount };
  // Nothing but the ready-made patterns, or nothing at all: the person has not started yet.
  let same = true, blank = true;
  for (let i = 0; i < cells.length && (same || blank); i++) { if (cells[i] !== lay.base[i]) same = false; if (cells[i]) blank = false; }
  if (same || blank) return { ok: false, reason: 'untouched', blank, ...common };
  let first = null;
  for (const format of readFormat(cells, lay)) {
    const r = tryFormat(cells, lay, format);
    if (r.ok) return { ...common, ...r };
    first ??= r;
  }
  return first ? { ...common, ...first } : { ok: false, reason: 'format', ...common };
}
