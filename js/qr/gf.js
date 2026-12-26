// Arithmetic of GF(256) with the QR polynomial x^8 + x^4 + x^3 + x^2 + 1, and Reed-Solomon codes.
export const EXP = new Uint8Array(512);
export const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x <<= 1;
  if (x & 256) x ^= 0x11d;
}
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];

export const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
const inv = (a) => EXP[255 - LOG[a]];

// Generator polynomial, highest power first, the leading 1 included.
export function generator(degree) {
  let g = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(g.length + 1).fill(0);
    g.forEach((v, j) => {
      next[j] ^= v;
      next[j + 1] ^= mul(v, EXP[i]);
    });
    g = next;
  }
  return g;
}

// Remainder of data·x^degree divided by the generator. onStep receives each step of the division.
export function remainder(data, degree, onStep) {
  const g = generator(degree);
  const buf = [...data, ...new Array(degree).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const lead = buf[i];
    if (lead) for (let j = 0; j < g.length; j++) buf[i + j] ^= mul(g[j], lead);
    onStep?.({ i, lead, rest: buf.slice(i + 1, i + 1 + degree) });
  }
  return buf.slice(data.length);
}

// Repairs a block in place. Returns the list of wrong positions, or null if there are too many errors.
export function correct(block, ec, limit) {
  const n = block.length;
  const syn = new Array(ec).fill(0);
  let clean = true;
  for (let i = 0; i < ec; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) s = mul(s, EXP[i]) ^ block[j];
    syn[i] = s;
    if (s) clean = false;
  }
  if (clean) return [];
  // Berlekamp-Massey: sigma holds the lowest power first.
  let sigma = [1], prev = [1], L = 0, m = 1, b = 1;
  for (let i = 0; i < ec; i++) {
    let d = syn[i];
    for (let j = 1; j <= L; j++) d ^= mul(sigma[j] ?? 0, syn[i - j]);
    if (!d) { m++; continue; }
    const old = sigma;
    const k = mul(d, inv(b));
    const next = sigma.slice();
    prev.forEach((v, j) => { next[j + m] = (next[j + m] ?? 0) ^ mul(k, v); });
    for (let j = 0; j < next.length; j++) next[j] ??= 0;
    sigma = next;
    if (2 * L <= i) { L = i + 1 - L; prev = old; b = d; m = 1; } else m++;
  }
  if (L > limit) return null;
  const evalLow = (p, x) => p.reduceRight((acc, v) => mul(acc, x) ^ v, 0);
  const positions = [];
  for (let j = 0; j < n; j++) if (evalLow(sigma, EXP[(255 - (n - 1 - j)) % 255]) === 0) positions.push(j);
  if (positions.length !== L) return null;
  // Forney's formula for the error values.
  const omega = new Array(ec).fill(0);
  for (let i = 0; i < ec; i++) for (let j = 0; j <= i && j < sigma.length; j++) omega[i] ^= mul(sigma[j], syn[i - j]);
  for (const j of positions) {
    const x = EXP[n - 1 - j];
    const xi = inv(x);
    let der = 0;
    for (let k = 1; k < sigma.length; k += 2) der ^= mul(sigma[k], EXP[(LOG[xi] * (k - 1)) % 255]);
    if (!der) return null;
    block[j] ^= mul(x, mul(evalLow(omega, xi), inv(der)));
  }
  for (let i = 0; i < ec; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) s = mul(s, EXP[i]) ^ block[j];
    if (s) return null;
  }
  return positions;
}
