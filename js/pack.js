// The grid as a short string for links and for the browser storage.
import { sizeOf } from './qr/tables.js';

export function pack(version, cells) {
  const bytes = new Uint8Array(Math.ceil(cells.length / 8));
  cells.forEach((v, i) => { if (v) bytes[i >> 3] |= 128 >> (i & 7); });
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return `${version}.${btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`;
}

// Returns null for anything that is not a complete grid.
export function unpack(text) {
  const m = /^(\d{1,2})\.([\w-]+)$/.exec(text ?? '');
  const version = m ? +m[1] : 0;
  if (version < 1 || version > 40) return null;
  const n = sizeOf(version) ** 2;
  let s;
  try { s = atob(m[2].replaceAll('-', '+').replaceAll('_', '/')); } catch { return null; }
  if (s.length !== Math.ceil(n / 8)) return null;
  return { version, cells: Uint8Array.from({ length: n }, (_, i) => (s.charCodeAt(i >> 3) >> (7 - (i & 7))) & 1) };
}
