import test from 'node:test';
import assert from 'node:assert/strict';
import en from '../js/i18n/en.js';

const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [[p + k, v]] : flat(v, `${p}${k}.`)));
const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
const source = new Map(flat(en));

for (const code of ['zh', 'hi', 'es', 'ar', 'fr', 'bn', 'pt', 'id', 'ur', 'ru']) {
  test(`${code}: every text is translated and keeps its placeholders`, async () => {
    const own = new Map(flat((await import(`../js/i18n/${code}.js`)).default));
    assert.deepEqual([...own.keys()], [...source.keys()]);
    for (const [key, text] of source) {
      assert.ok(own.get(key).trim(), key);
      assert.equal([...new Set(holes(own.get(key)).split(','))].join(), [...new Set(holes(text).split(','))].join(), key);
    }
  });
}

test('the offline list has every file of the page', async () => {
  const fs = await import('node:fs');
  const root = new URL('../', import.meta.url);
  const list = fs.readFileSync(new URL('sw.js', root), 'utf8');
  for (const dir of ['js', 'js/qr', 'js/ui']) for (const f of fs.readdirSync(new URL(dir, root))) if (f.endsWith('.js')) assert.ok(list.includes(`'${dir}/${f}'`), `${dir}/${f}`);
});
