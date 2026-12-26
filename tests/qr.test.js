import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { encode, fits, smallestVersion } from '../js/qr/encode.js';
import { decode } from '../js/qr/decode.js';
import { layout, T } from '../js/qr/layout.js';
import { LEVELS, blockPlan, rawBits } from '../js/qr/tables.js';

// Codes made by another library (npm "qrcode"), so our mistakes cannot cancel out.
const refs = JSON.parse(fs.readFileSync(new URL('./reference-codes.json', import.meta.url)));
const unpack = (r) => {
  const n = (17 + 4 * r.version) ** 2, b = Buffer.from(r.bits, 'base64');
  return Uint8Array.from({ length: n }, (_, i) => (b[i >> 3] >> (7 - (i & 7))) & 1);
};
const sandbox = { module: { exports: {} }, Uint8ClampedArray };
sandbox.exports = sandbox.module.exports;
vm.runInNewContext(`(function (root) { ${fs.readFileSync(new URL('../vendor/jsQR.js', import.meta.url), 'utf8')} }).call(this)`, sandbox);
const jsQR = sandbox.module.exports.default ?? sandbox.module.exports;

function rng(seed) { return () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) >> 8) / 0x7fffff; }

test('reads every reference code without a single correction', () => {
  assert.equal(refs.length, 161);
  for (const r of refs) {
    const d = decode(unpack(r), r.version);
    assert.equal(d.ok, true, `${r.version}${r.level}: ${d.reason}`);
    assert.equal(d.text, r.text);
    assert.equal(d.level + d.mask, r.level + r.mask);
    assert.equal(d.wrong.length + d.formatWrong.length + d.patternCount, 0);
  }
});

test('builds the same grid as the other library, cell by cell', () => {
  for (const r of refs) {
    if (r.kanji) continue;
    const e = encode(r.text, { version: r.version, level: r.level, mask: r.mask });
    assert.ok(Buffer.from(e.matrix).equals(Buffer.from(unpack(r))), `${r.version}${r.level}`);
  }
});

test('data cells match the published capacity', () => {
  for (let v = 1; v <= 40; v++) assert.equal(layout(v).order.length, rawBits(v));
  assert.equal(blockPlan(40, 'L').data, 2956);
  assert.equal(fits('a'.repeat(2953), 40, 'L'), true);
  assert.equal(fits('a'.repeat(2954), 40, 'L'), false);
  assert.equal(smallestVersion('9'.repeat(7089), 'L'), 40);
  assert.equal(smallestVersion('9'.repeat(7090), 'L'), null);
});

test('repairs damage up to the limit and lists exactly the damaged cells', () => {
  const rnd = rng(7);
  for (let v = 1; v <= 40; v++) for (const level of LEVELS) {
    const e = encode('QR 12', { version: v, level });
    const plan = blockPlan(v, level), lay = layout(v), cells = e.matrix.slice(), hit = [];
    for (let b = 0; b < plan.count; b++) {
      const mine = plan.map.map((m, i) => [m, i]).filter(([m]) => m.block === b).map(([, i]) => i);
      for (let k = 0; k < plan.fixable; k++) {
        const i = mine.splice(Math.min(mine.length - 1, Math.floor(rnd() * mine.length)), 1)[0];
        const flips = 1 + Math.floor(rnd() * 254);
        for (let bit = 0; bit < 8; bit++) if ((flips >> bit) & 1) { const c = lay.order[i * 8 + 7 - bit]; cells[c] ^= 1; hit.push(c); }
      }
    }
    const d = decode(cells, v);
    assert.equal(d.text, 'QR 12', `${v}${level}`);
    assert.equal([...d.wrong].sort((a, b) => a - b).join(), hit.sort((a, b) => a - b).join());
  }
});

test('says why a grid cannot be read', () => {
  const lay = layout(2);
  assert.equal(decode(lay.base.slice(), 2).reason, 'untouched');
  assert.equal(decode(new Uint8Array(625), 2).reason, 'untouched');
  const e = encode('HELLO WORLD', { version: 2, level: 'M' });
  const broken = e.matrix.slice();
  for (const c of lay.order.slice(0, 200)) broken[c] ^= 1;
  assert.equal(decode(broken, 2).reason, 'damage');
  const corner = e.matrix.slice();
  corner[0] ^= 1;
  const d = decode(corner, 2);
  assert.equal(d.ok, true);
  assert.deepEqual(d.patterns.finder, [0]);
});

test('one ruined copy of the format information does not matter', () => {
  const e = encode('HELLO', { version: 1, level: 'Q' });
  const cells = e.matrix.slice();
  layout(1).format.forEach(([a]) => { cells[a] = 0; });
  assert.equal(decode(cells, 1).text, 'HELLO');
});

test('random noise is almost never taken for a code', () => {
  const rnd = rng(99), lay = layout(1);
  let hits = 0;
  for (let i = 0; i < 3000; i++) {
    const c = lay.base.slice();
    for (let k = 0; k < c.length; k++) if (lay.type[k] >= T.FORMAT) c[k] = rnd() > 0.5 ? 1 : 0;
    if (decode(c, 1).ok) hits++;
  }
  assert.ok(hits <= 3, `${hits} false readings`);
});

test('jsQR reads what we draw', () => {
  for (const v of [1, 2, 6, 7, 14, 21, 32, 40]) {
    const text = `Код${v}`;
    const e = encode(text, { version: v, level: 'L' });
    const s = 4, n = (e.size + 8) * s, px = new Uint8ClampedArray(n * n * 4).fill(255);
    e.matrix.forEach((on, i) => {
      if (!on) return;
      const r = Math.floor(i / e.size) + 4, c = (i % e.size) + 4;
      for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const p = ((r * s + y) * n + c * s + x) * 4; px[p] = px[p + 1] = px[p + 2] = 0; }
    });
    assert.equal(jsQR(px, n, n)?.data, text, `version ${v}`);
  }
});

test('live decoding is fast enough for the largest grid', () => {
  const e = encode('a'.repeat(1200), { version: 40, level: 'H' });
  const c = e.matrix.slice();
  for (let i = 0; i < 300; i++) c[layout(40).order[i * 90]] ^= 1;
  decode(c, 40);
  const t = performance.now();
  for (let i = 0; i < 5; i++) assert.equal(decode(c, 40).ok, true);
  assert.ok((performance.now() - t) / 5 < 80);
});
