import test from 'node:test';
import assert from 'node:assert/strict';
import { encode } from '../js/qr/encode.js';
import { decode } from '../js/qr/decode.js';
import { STEPS, stepGoal, withEarlier } from '../js/lesson.js';

for (const version of [1, 2, 7]) {
  test(`version ${version}: any lesson can be opened first, and its own drawing finishes the work`, () => {
    const sample = encode('HELLO', { version, level: 'M', mask: null });
    const goals = STEPS.map((_, i) => stepGoal(sample, i));
    for (let i = 1; i < STEPS.length; i++) {
      const goal = goals[i], blank = new Uint8Array(sample.matrix.length);
      const cells = withEarlier(goals[i - 1], goal, blank);
      if (goal.id === 'finder' || goal.id === 'check') { assert.equal(cells, null); continue; }
      assert.ok(cells, goal.id);
      cells.forEach((v, c) => assert.equal(v, goals[i - 1].known[c] ? goals[i - 1].target[c] : 0));
      assert.equal(withEarlier(goals[i - 1], goal, cells), null, `${goal.id}: the offer goes away`);
      const drawn = cells.map((v, c) => (goal.focus[c] ? goal.target[c] : v));
      assert.equal(withEarlier(goals[i - 1], goal, drawn), null, `${goal.id}: still nothing to offer after the lesson`);
      if (goal.id === 'version') assert.equal(decode(drawn, version).text, 'HELLO');
    }
  });
}

test('one spoiled cell of an earlier lesson brings the offer back', () => {
  const sample = encode('HELLO', { version: 1, level: 'M', mask: null });
  const at = STEPS.indexOf('format'), before = stepGoal(sample, at - 1), goal = stepGoal(sample, at);
  const cells = withEarlier(before, goal, new Uint8Array(441));
  cells[0] ^= 1;
  assert.equal(withEarlier(before, goal, cells)[0], 1);
});
