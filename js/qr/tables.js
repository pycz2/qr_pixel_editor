// Tables and bit formulas from ISO/IEC 18004.
export const LEVELS = ['L', 'M', 'Q', 'H'];
export const LEVEL_PERCENT = { L: 7, M: 15, Q: 25, H: 30 };
export const LEVEL_BITS = { L: 1, M: 0, Q: 3, H: 2 };
export const MAX_VERSION = 40;

const EC_PER_BLOCK = {
  L: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  M: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  Q: [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  H: [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
};
const BLOCKS = {
  L: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  M: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  Q: [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  H: [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
};

export const sizeOf = (version) => 17 + 4 * version;

export function alignmentPositions(version) {
  if (version === 1) return [];
  const n = Math.floor(version / 7) + 2;
  const step = version === 32 ? 26 : Math.ceil((sizeOf(version) - 13) / (n * 2 - 2)) * 2;
  const out = [];
  for (let i = 0, p = sizeOf(version) - 7; i < n - 1; i++, p -= step) out.unshift(p);
  return [6, ...out];
}

// Number of cells left for data and error correction bits.
export function rawBits(version) {
  let n = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const a = Math.floor(version / 7) + 2;
    n -= (25 * a - 10) * a - 55;
    if (version >= 7) n -= 36;
  }
  return n;
}

const blockCache = new Map();
// How the codewords of one version and level split into blocks.
export function blockPlan(version, level) {
  const key = version + level;
  if (blockCache.has(key)) return blockCache.get(key);
  const total = rawBits(version) >> 3;
  const ec = EC_PER_BLOCK[level][version - 1];
  const count = BLOCKS[level][version - 1];
  const short = Math.floor(total / count);
  const shortCount = count - (total % count);
  const dataSizes = Array.from({ length: count }, (_, i) => short - ec + (i < shortCount ? 0 : 1));
  // map[i] says which block and which position the i-th codeword on the grid has.
  const map = [];
  const longest = dataSizes[count - 1];
  for (let p = 0; p < longest; p++) for (let b = 0; b < count; b++) if (p < dataSizes[b]) map.push({ block: b, pos: p, ec: false });
  for (let p = 0; p < ec; p++) for (let b = 0; b < count; b++) map.push({ block: b, pos: dataSizes[b] + p, ec: true });
  const starts = [];
  dataSizes.reduce((sum, s, i) => ((starts[i] = sum), sum + s), 0);
  // Small versions keep some check bytes only to detect errors, not to fix them.
  const reserve = { '1L': 3, '1M': 2, '1Q': 1, '1H': 1, '2L': 2, '3L': 1 }[key] ?? 0;
  const plan = {
    total, ec, count, dataSizes, starts, map,
    data: total - ec * count,
    fixable: Math.floor((ec - reserve) / 2),
  };
  blockCache.set(key, plan);
  return plan;
}

export const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];
export const MASK_FORMULAS = [
  '(r + c) mod 2 = 0',
  'r mod 2 = 0',
  'c mod 3 = 0',
  '(r + c) mod 3 = 0',
  '(⌊r/2⌋ + ⌊c/3⌋) mod 2 = 0',
  '(r·c) mod 2 + (r·c) mod 3 = 0',
  '((r·c) mod 2 + (r·c) mod 3) mod 2 = 0',
  '((r + c) mod 2 + (r·c) mod 3) mod 2 = 0',
];

export const FORMAT_POLY = 0b10100110111;
export const FORMAT_XOR = 0b101010000010010;
export const VERSION_POLY = 0b1111100100101;

function bch(value, poly, extra) {
  let rem = value << extra;
  const top = 31 - Math.clz32(poly);
  for (let i = 31 - Math.clz32(rem || 1); i >= top; i = 31 - Math.clz32(rem || 1)) rem ^= poly << (i - top);
  return rem;
}
export function formatParts(level, mask) {
  const data = (LEVEL_BITS[level] << 3) | mask;
  const rem = bch(data, FORMAT_POLY, 10);
  const raw = (data << 10) | rem;
  return { data, rem, raw, bits: raw ^ FORMAT_XOR };
}
export function versionParts(version) {
  const rem = bch(version, VERSION_POLY, 12);
  return { data: version, rem, bits: (version << 12) | rem };
}

export const ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
export const MODE_BITS = { num: 1, alnum: 2, byte: 4, kanji: 8 };
export function countBits(mode, version) {
  const i = version < 10 ? 0 : version < 27 ? 1 : 2;
  return { num: [10, 12, 14], alnum: [9, 11, 13], byte: [8, 16, 16], kanji: [8, 10, 12] }[mode][i];
}
