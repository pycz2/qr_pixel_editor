// Pictures in and out: load a code from a picture, test the drawing like a camera, save PNG and SVG.
import { sizeOf } from './qr/tables.js';
import { decode } from './qr/decode.js';
import { layout, T } from './qr/layout.js';

let loading;
function jsQR() {
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/jsQR.js', import.meta.url).href;
    s.onload = () => resolve(window.jsQR);
    s.onerror = () => { loading = undefined; reject(new Error('jsQR')); };
    document.head.append(s);
  });
  return loading;
}

function drawTo(cells, version, scale) {
  const n = sizeOf(version), canvas = document.createElement('canvas');
  canvas.width = canvas.height = (n + 8) * scale;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#000';
  cells.forEach((v, i) => { if (v) g.fillRect(((i % n) + 4) * scale, (Math.floor(i / n) + 4) * scale, scale, scale); });
  return canvas;
}

// Gives the drawing to an ordinary reader that has to find the code by itself.
// One reader is pickier than real cameras, so it gets several tries: straight and slightly turned.
async function readerFinds(cells, version) {
  const read = await jsQR();
  const n = sizeOf(version), code = drawTo(cells, version, 4);
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true });
  for (const [scale, turn] of n > 90 ? [[4, 0], [4, 0.1]] : [[4, 0], [6, 0.1], [5, -0.3], [8, 0.2]]) {
    const w = canvas.width = canvas.height = Math.ceil((n + 8) * scale * 1.35);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, w);
    g.translate(w / 2, w / 2);
    g.rotate(turn);
    const side = (n + 8) * scale;
    g.drawImage(code, -side / 2, -side / 2, side, side);
    const px = g.getImageData(0, 0, w, w);
    if (read(px.data, w, w, { inversionAttempts: 'dontInvert' })) return true;
  }
  return false;
}

export async function cameraReads(cells, version) {
  if (await readerFinds(cells, version)) return true;
  // The reader misses some very large codes even when they are perfect. Then its answer says nothing.
  const { base, type } = layout(version);
  const fixed = new Set([T.FINDER, T.SEPARATOR, T.TIMING, T.ALIGN, T.DARK, T.VERSION]);
  if (await readerFinds(cells.map((v, i) => (fixed.has(type[i]) ? base[i] : v)), version)) return false;
  return cells.reduce((n, v, i) => n + (type[i] === T.FINDER && v !== base[i] ? 1 : 0), 0) < 5;
}

// Coefficients of the projection that sends the unit square to the four corners.
function projection([a, b, c, d]) {
  const dx3 = a.x - b.x + c.x - d.x, dy3 = a.y - b.y + c.y - d.y;
  const dx1 = b.x - c.x, dx2 = d.x - c.x, dy1 = b.y - c.y, dy2 = d.y - c.y;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / den, h = (dx1 * dy3 - dx3 * dy1) / den;
  const m = [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y];
  return (u, v) => { const w = g * u + h * v + 1; return [(m[0] * u + m[1] * v + m[2]) / w, (m[3] * u + m[4] * v + m[5]) / w]; };
}

export function readCells(px, w, h, version, loc) {
  const n = sizeOf(version), at = projection([loc.topLeftCorner, loc.topRightCorner, loc.bottomRightCorner, loc.bottomLeftCorner]);
  const lum = new Float32Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    let sum = 0;
    for (const dy of [0.35, 0.5, 0.65]) for (const dx of [0.35, 0.5, 0.65]) {
      const [x, y] = at((c + dx) / n, (r + dy) / n);
      const p = (Math.max(0, Math.min(h - 1, Math.floor(y))) * w + Math.max(0, Math.min(w - 1, Math.floor(x)))) * 4;
      sum += px[p] * 0.299 + px[p + 1] * 0.587 + px[p + 2] * 0.114;
    }
    lum[r * n + c] = sum / 9;
  }
  // The threshold is local, so shadows on a photo do not matter.
  const cells = new Uint8Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    let lo = 255, hi = 0;
    for (let y = Math.max(0, r - 5); y <= Math.min(n - 1, r + 5); y++) for (let x = Math.max(0, c - 5); x <= Math.min(n - 1, c + 5); x++) {
      const v = lum[y * n + x];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    cells[r * n + c] = lum[r * n + c] < (lo + hi) / 2 ? 1 : 0;
  }
  // White on black pictures come out inverted.
  const lay = layout(version);
  let same = 0, all = 0;
  cells.forEach((v, i) => { if (lay.type[i] === T.FINDER) { all++; if (v === lay.base[i]) same++; } });
  return same * 2 < all ? cells.map((v) => 1 - v) : cells;
}

const mirror = (cells, n) => cells.map((_, i) => cells[(i % n) * n + Math.floor(i / n)]);

// Returns { version, cells }, or null if no code reads. Throws if the file is not a picture.
export async function codeFromPicture(blob) {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  try {
    img.src = url;
    await img.decode();
  } finally { URL.revokeObjectURL(url); }
  const read = await jsQR();
  const iw = img.naturalWidth || 1000, ih = img.naturalHeight || 1000, big = Math.max(iw, ih);
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true });
  const tried = new Set();
  for (const limit of [1200, 2400, 600, 350]) {
    const k = Math.min(1, limit / big), w = Math.max(1, Math.round(iw * k)), h = Math.max(1, Math.round(ih * k));
    if (tried.has(w)) continue;
    tried.add(w);
    // A white margin helps when the picture is cropped right to the edge of the code.
    const pad = Math.ceil(Math.max(w, h) * 0.05) + 8;
    canvas.width = w + pad * 2;
    canvas.height = h + pad * 2;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, pad, pad, w, h);
    const px = g.getImageData(0, 0, canvas.width, canvas.height);
    const found = read(px.data, px.width, px.height);
    if (!found) continue;
    const { version } = found;
    const cells = readCells(px.data, px.width, px.height, version, found.location);
    if (decode(cells, version).ok) return { version, cells };
    const flipped = mirror(cells, sizeOf(version));
    if (decode(flipped, version).ok) return { version, cells: flipped };
  }
  return null;
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
export function savePng(cells, version) {
  const scale = Math.max(4, Math.ceil(1024 / (sizeOf(version) + 8)));
  drawTo(cells, version, scale).toBlob((blob) => download(blob, 'qr-code.png'), 'image/png');
}
export function svgText(cells, version) {
  const n = sizeOf(version);
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (!cells[r * n + c]) continue;
    let e = c;
    while (e + 1 < n && cells[r * n + e + 1]) e++;
    d += `M${c + 4} ${r + 4}h${e - c + 1}v1H${c + 4}z`;
    c = e;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 8} ${n + 8}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n + 8}v${n + 8}H0z"/><path d="${d}"/></svg>`;
}
export const saveSvg = (cells, version) => download(new Blob([svgText(cells, version)], { type: 'image/svg+xml' }), 'qr-code.svg');
