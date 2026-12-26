import { html, useEffect, useMemo, useRef } from '../../vendor/preact-htm.js';
import { t } from '../i18n/index.js';
import { MASK_FORMULAS, blockPlan, countBits, sizeOf } from '../qr/tables.js';
import { layout } from '../qr/layout.js';
import { EXP, generator, remainder } from '../qr/gf.js';
import { STEPS } from '../lesson.js';
import * as store from '../store.js';
import { Depth, Icon } from './parts.js';
import { SampleSettings, SampleText } from './side.js';

const { state } = store;
const ROWS = 80;
const bin = (v, n) => v.toString(2).padStart(n, '0');
const shown = (s) => s.replaceAll(' ', '␣').replaceAll('\n', '↵');

const Formula = ({ lines }) => html`<code class="formula" dir="ltr">${lines.join('\n')}</code>`;
const Bytes = ({ title, list }) => html`<h4>${title}</h4><p class="bytes" dir="ltr">${list.map((b, i) => html`<span key=${i}>${b}</span>`)}</p>`;
const Table = ({ head, rows, mark }) => html`<div class="table" tabindex="0"><table>
  <thead><tr>${head.map((h) => html`<th key=${h}>${h}</th>`)}</tr></thead>
  <tbody>${rows.slice(0, ROWS).map((row, i) => html`<tr key=${i} class=${i === mark ? 'on' : ''}>${row.map((cell, j) => html`<td key=${j} dir="ltr">${cell}</td>`)}</tr>`)}</tbody>
</table></div>${rows.length > ROWS && html`<p class="quiet">${t('shownFirst', { n: ROWS })}</p>`}`;

function BitsTable({ items, mode }) {
  const name = { mode: 'rowMode', count: 'rowCount', end: 'rowEnd', fill: 'rowFill', pad: 'rowPad' };
  const rows = items.map((x) => [
    x.kind === 'char' ? shown(x.label) : t(name[x.kind]),
    x.kind === 'mode' ? t(`mode${mode[0].toUpperCase()}${mode.slice(1)}`) : x.kind === 'count' ? x.label : x.note,
    x.bits,
  ]);
  return html`<${Table} head=${[t('colPart'), t('colCalc'), t('colBits')]} rows=${rows} />`;
}

function Division({ sample }) {
  const { steps, gen } = useMemo(() => {
    const list = [];
    remainder(sample.blocks[0].data, sample.plan.ec, (s) => list.push([s.i + 1, s.lead, s.rest.join(' ')]));
    return { steps: list, gen: generator(sample.plan.ec) };
  }, [sample]);
  return html`
    <h4>${t('generator')}</h4><p class="bytes" dir="ltr">${gen.map((b, i) => html`<span key=${i}>${b}</span>`)}</p>
    <details><summary>${t('division')}</summary><${Table} head=${[t('colStep'), t('colLead'), t('colRest')]} rows=${steps} /></details>
    <details><summary>${t('powers')}</summary><p class="powers" dir="ltr">${Array.from({ length: 255 }, (_, i) => html`<span key=${i}>α<sup>${i}</sup> = ${EXP[i]}</span>`)}</p></details>`;
}

// Tables and formulas with the numbers of this very code.
function Work({ id, sample, depth }) {
  const v = sample.version, { plan } = sample;
  if (id === 'bits' && depth > 1) return html`<${BitsTable} mode=${sample.mode} items=${sample.items.filter((x) => ['mode', 'count', 'char'].includes(x.kind))} />`;
  if (id === 'pad' && depth > 1) return html`<${Bytes} title=${t('dataBytes')} list=${depth > 2 ? sample.data : sample.data.map((b) => bin(b, 8))} />`;
  if (id === 'ecc' && depth > 1) {
    return html`<${Table} head=${[t('colBlock'), t('colData'), t('colCheck')]} rows=${sample.blocks.map((b, i) => [i + 1, b.data.join(' '), b.ec.join(' ')])} />
      ${depth > 2 && html`<${Formula} lines=${['α = 2', 'α⁸ = α⁴ + α³ + α² + 1', 'αⁱ · αʲ = α^((i + j) mod 255)', `g(x) = (x − α⁰)(x − α¹)…(x − α^${plan.ec - 1})`]} /><${Division} sample=${sample} />`}`;
  }
  if (id === 'order' && depth > 1) return html`<${Bytes} title=${t('allBytes')} list=${sample.codewords} />`;
  if (id === 'mask' && depth === 2) return html`<h4>${t('colRule')}</h4><${Formula} lines=${[MASK_FORMULAS[sample.mask]]} />`;
  if (id === 'mask' && depth === 3) {
    return html`<${Table} mark=${sample.mask} head=${[t('colMask'), t('colRule'), t('colPenalty'), t('colRuns'), t('colSquares'), t('colSimilar'), t('colBalance')]}
      rows=${sample.scores.map((s, k) => [k, MASK_FORMULAS[k], s.total, s.runs, s.squares, s.finders, s.balance])} />`;
  }
  if (depth < 3) return null;
  const n = sizeOf(v);
  const lines = {
    size: [`n = 17 + 4·v = 17 + 4·${v} = ${n}`],
    finder: ['max(|r − 3|, |c − 3|) ≠ 2  →  1'],
    timing: ['k mod 2 = 0  →  1', `r = 4·v + 9 = ${4 * v + 9}, c = 8`],
    align: v > 1 && [`⌊v / 7⌋ + 2 = ${Math.floor(v / 7) + 2}`, 'max(|r − r₀|, |c − c₀|) ≠ 1  →  1'],
    place: [`8·${plan.total} + ${layout(v).order.length - 8 * plan.total} = ${layout(v).order.length}`],
    format: [
      `${sample.level} = ${bin(sample.levelBits, 2)}, ${sample.mask} = ${bin(sample.mask, 3)}`,
      `${bin(sample.format.data, 5)}0000000000 mod 10100110111 = ${bin(sample.format.rem, 10)}`,
      `    ${bin(sample.format.raw, 15)}`, 'XOR 101010000010010', `  = ${bin(sample.format.bits, 15)}`,
    ],
    version: v > 6 && [`${v} = ${bin(v, 6)}`, `${bin(v, 6)}000000000000 mod 1111100100101 = ${bin(sample.versionInfo.rem, 12)}`],
  }[id];
  return lines ? html`<${Formula} lines=${lines} />` : null;
}

export function Lessons() {
  const { done } = state, heading = useRef();
  const next = STEPS.findIndex((id) => !done.includes(id));
  useEffect(() => { scrollTo(0, 0); heading.current.focus({ preventScroll: true }); }, []);
  return html`<section class="lessons">
    <h2 tabindex="-1" ref=${heading}>${t('lessonOpen')}</h2>
    <p>${t('lessonIntro')}</p>
    ${done.length > 0 && html`<div class="progress"><p>${t('lessonsDone', { n: done.length, m: STEPS.length })}</p>
      <progress max=${STEPS.length} value=${done.length} aria-label=${t('lessonsDone', { n: done.length, m: STEPS.length })}></progress></div>`}
    <div class="row">
      ${next >= 0 && html`<button type="button" class="main" onClick=${() => store.openLesson(next)}>${done.length ? t('lessonsGo', { t: t(`steps.${STEPS[next]}.t`) }) : t('lessonsStart')}</button>`}
      ${done.length > 0 && html`<button type="button" onClick=${store.restartLessons}>${t('lessonsAgain')}</button>`}
    </div>
    <ol>${STEPS.map((id, i) => html`<li key=${id}><a href=${store.lessonLink(i)}>
      <span class="number">${i + 1}</span><span>${t(`steps.${id}.t`)}</span>
      ${done.includes(id) && html`<span class="passed"><${Icon} name="ok" />${t('lessonDone')}</span>`}
    </a></li>`)}</ol>
    <footer><p>${t('privacy')}</p></footer>
  </section>`;
}

export function Lesson() {
  const { sample, goal, lesson, depth, cells, version, level } = state;
  const id = STEPS[lesson], heading = useRef();
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest('.lesson').scrollIntoView({ block: 'start' });
  }, [lesson]);

  let body = null;
  if (sample && goal) {
    const plan = blockPlan(version, level), lay = layout(version);
    const args = {
      size: lay.size, v: version, level, data: plan.data, total: plan.total, ec: plan.ec * plan.count, dark: 4 * version + 9,
      list: lay.alignment.join(', '), n: lay.centres.length, mode: t(`mode${sample.mode[0].toUpperCase()}${sample.mode.slice(1)}`), cb: countBits(sample.mode, version),
      blocks: plan.count, per: plan.ec, fix: plan.fixable, half: Math.floor(plan.ec / 2), rem: lay.order.length - 8 * plan.total, cells: lay.order.length,
      k: sample.mask, bits: id === 'version' ? sample.versionInfo && bin(sample.versionInfo.bits, 18) : bin(sample.format.bits, 15),
    };
    const larger = id === 'align' ? 2 : id === 'version' ? 7 : 1, absent = version < larger;
    const largerSize = `${sizeOf(larger)}×${sizeOf(larger)}`, earlier = absent ? null : store.missingEarlier();
    let left = 0, extra = 0;
    for (let i = 0; i < cells.length; i++) if (goal.focus[i] && cells[i] !== goal.target[i]) cells[i] ? extra++ : left++;
    body = html`
      <p>${t(`steps.${id}.a`, args)}</p>
      ${absent ? html`<p class="note">${t(`steps.${id}.none`)}</p>
        <button type="button" onClick=${() => store.chooseSize(larger)}>${t('useSize', { size: largerSize })}</button>` : html`
        ${depth > 1 && html`<p>${t(`steps.${id}.b`, args)}</p>`}
        ${depth > 2 && html`<p>${t(`steps.${id}.c`, args)}</p>`}
        <${Work} id=${id} sample=${sample} depth=${depth} />`}
      ${id === 'size' && html`<button type="button" onClick=${store.clearAll}>${t('startClean')}</button>`}
      ${earlier && html`<p class="note">${t('earlier')}</p><button type="button" onClick=${() => store.replaceGrid(version, earlier)}>${t('drawEarlier')}</button>`}
      ${!absent && html`<p class="step-state ${goal.count && !left && !extra ? 'good' : ''}" role="status">${!goal.count ? t('stepNothing') : left || extra ? t('stepLeft', { n: left, m: extra }) : t('stepDone')}</p>`}
      ${goal.count > 0 && (left > 0 || extra > 0) && html`<button type="button" onClick=${store.drawStep}>${t('drawStep')}</button>`}`;
  }
  return html`<section class="block lesson">
    <div class="row spread"><span class="quiet">${t('lessonStep', { i: lesson + 1, n: STEPS.length })}</span>
      <a href="#learn">${t('lessonSteps')}</a></div>
    <progress max=${STEPS.length} value=${lesson + 1} aria-label=${t('lessonStep', { i: lesson + 1, n: STEPS.length })}></progress>
    <h2 tabindex="-1" ref=${heading}>${t(`steps.${id}.t`)}</h2>
    <${Depth} />
    ${(lesson === 0 || !sample) && html`<${SampleText} label=${t('lessonText')} /><${SampleSettings} />`}
    ${body}
    <div class="row steps-nav">
      <button type="button" disabled=${lesson === 0} onClick=${() => store.openLesson(lesson - 1)}>${t('back')}</button>
      <button type="button" class="main" onClick=${store.finishLesson}>${t(lesson < STEPS.length - 1 ? 'next' : 'lessonClose')}</button>
    </div>
  </section>`;
}
