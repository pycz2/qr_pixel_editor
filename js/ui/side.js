import { html } from '../../vendor/preact-htm.js';
import { t } from '../i18n/index.js';
import { LEVELS, LEVEL_PERCENT, MASKS, MASK_FORMULAS, sizeOf } from '../qr/tables.js';
import { layout, T } from '../qr/layout.js';
import { STEPS, STEP_OF_TYPE } from '../lesson.js';
import * as store from '../store.js';
import { AREA_COLOURS, explained } from './grid.js';
import { Depth } from './parts.js';

const { state, set } = store;
const dims = (version) => `${sizeOf(version)}×${sizeOf(version)}`;

// Text field and everything that depends on whether the text fits.
export function SampleText({ label, hint }) {
  const { text, sample, version } = state;
  const need = text ? store.neededVersion() : null;
  return html`<label class="field"><span>${label}</span>
      <textarea rows="2" dir="auto" value=${text} placeholder=${t('samplePlaceholder')} spellcheck="false"
        onInput=${(e) => store.changeSample({ text: e.target.value })}></textarea></label>
    ${!text && hint && html`<p class="quiet">${hint}</p>`}
    ${text && !sample && html`<p class="alert">${need ? t('tooBig', { size: dims(version), need: dims(need) }) : t('tooLong')}</p>
      ${need && html`<button type="button" onClick=${() => store.chooseSize(need)}>${t('useSize', { size: dims(need) })}</button>`}`}`;
}

export function SampleSettings() {
  const { level, mask, sample, version, text } = state;
  const need = text ? store.neededVersion() : null;
  return html`<details class="settings"><summary>${t('advanced')}</summary>
    <label class="field"><span>${t('level')}</span>
      <select value=${level} onChange=${(e) => store.changeSample({ level: e.target.value })}>
        ${LEVELS.map((l) => html`<option key=${l} value=${l}>${t('levelOption', { l, p: LEVEL_PERCENT[l] })}</option>`)}
      </select></label>
    <label class="field"><span>${t('mask')}</span>
      <select value=${mask ?? ''} onChange=${(e) => store.changeSample({ mask: e.target.value === '' ? null : +e.target.value })}>
        <option value="">${t('maskAuto')}${mask === null && sample ? ` (${sample.mask})` : ''}</option>
        ${MASKS.map((_, k) => html`<option key=${k} value=${k}>${k}</option>`)}
      </select></label>
    ${need && need !== version && sample && html`<button type="button" onClick=${() => store.chooseSize(need)}>${t('useSize', { size: dims(need) })}</button>`}
  </details>`;
}

export function Sample() {
  const { sample, cells, showSample } = state;
  let left = 0, extra = 0;
  if (sample) for (let i = 0; i < cells.length; i++) if (cells[i] !== sample.matrix[i]) cells[i] ? extra++ : left++;
  return html`<section class="block">
    <${SampleText} label=${t('sampleLabel')} hint=${t('sampleHint')} />
    ${sample && html`
      <p class="counts">${left || extra ? html`<span>${t('left', { n: left })}</span>${extra > 0 && html`<span class="bad">${t('extra', { n: extra })}</span>`}` : t('matches')}</p>
      <div class="row">
        <button type="button" class="main" disabled=${!left && !extra} onClick=${store.fillSample}>${t('fill')}</button>
        <label class="check"><input type="checkbox" checked=${showSample} onChange=${(e) => set({ showSample: e.target.checked })} />${t('sampleShow')}</label>
      </div>`}
    <${SampleSettings} />
  </section>`;
}

const AREA_KEY = {
  [T.FINDER]: 'Finder', [T.SEPARATOR]: 'Separator', [T.TIMING]: 'Timing', [T.ALIGN]: 'Align', [T.DARK]: 'Dark',
  [T.FORMAT]: 'Format', [T.VERSION]: 'Version', [T.REMAINDER]: 'Remainder',
};
const ITEM_KEY = { mode: 'itemMode', count: 'itemCount', char: 'itemChar', end: 'itemEnd', fill: 'itemFill', pad: 'itemPad', eci: 'itemEci', part: 'itemPart' };
const visibleSpaces = (s) => s.replaceAll(' ', '␣').replaceAll('\n', '↵');

function Cell({ cell }) {
  const { version, depth, cells } = state;
  const lay = layout(version), type = lay.type[cell], n = lay.size, r = Math.floor(cell / n), c = cell % n;
  const src = explained();
  const lines = [], formulas = [];
  let area = AREA_KEY[type], step = STEP_OF_TYPE[type];
  if (type === T.DATA) {
    area = 'Data';
    if (!src) lines.push(t('needCode'));
    else {
      const bit = lay.bitOf[cell], index = bit >> 3, where = src.plan.map[index];
      if (where.ec) { area = 'Ec'; step = 'ecc'; } else if (src.items) {
        const at = (src.plan.starts[where.block] + where.pos) * 8 + (bit & 7);
        const item = src.items.find((x) => at >= x.start && at < x.end);
        if (item) lines.push(t(ITEM_KEY[item.kind], { x: visibleSpaces(item.label) }));
      }
      if (depth > 1) {
        lines.push(t('cellByte', { i: index, b: (bit & 7) + 1 }));
        if (src.plan.count > 1) lines.push(t('cellBlock', { b: where.block + 1, n: src.plan.count }));
      }
    }
  }
  if ((type === T.DATA || type === T.REMAINDER) && src && depth > 1) {
    const on = MASKS[src.mask](r, c);
    lines.push(t(on ? 'cellMaskOn' : 'cellMaskOff', { k: src.mask }));
    if (depth > 2) {
      lines.push(t('cellValue', { a: cells[cell], b: cells[cell] ^ (on ? 1 : 0) }));
      formulas.push(MASK_FORMULAS[src.mask], `r = ${r}, c = ${c}`);
    }
  }
  if (type === T.FORMAT && depth > 1) lines.push(t('cellFormatBit', { b: 15 - lay.format.findIndex((pair) => pair.includes(cell)) }));
  const colour = AREA_COLOURS[{ Finder: 'finder', Separator: 'finder', Timing: 'timing', Dark: 'timing', Align: 'align', Format: 'format', Version: 'version', Data: 'data', Ec: 'ec', Remainder: 'remainder' }[area]];
  return html`<div class="cell-info">
    <h3><i class="swatch" style=${{ background: colour[0] }}></i>${t(`area${area}`)}</h3>
    <p class="quiet">${t('cellTitle', { r, c })}</p>
    <p>${t(`area${area}Text`)}</p>
    ${lines.map((line) => html`<p key=${line}>${line}</p>`)}
    ${formulas.map((f) => html`<code key=${f} class="formula" dir="ltr">${f}</code>`)}
    <button type="button" class="link" onClick=${() => store.openLesson(STEPS.indexOf(step))}>${t('learnMore')}</button>
  </div>`;
}

export function Structure() {
  const { structure, picked, version } = state;
  const legend = [['finder', 'Finder'], ['timing', 'Timing'], version > 1 && ['align', 'Align'], ['format', 'Format'], version > 6 && ['version', 'Version'], ['data', 'Data'], ['ec', 'Ec']].filter(Boolean);
  return html`<section class="block">
    <label class="check switch"><input type="checkbox" checked=${structure} onChange=${(e) => set({ structure: e.target.checked, picked: null })} />${t('structure')}</label>
    ${structure && html`
      <ul class="legend">${legend.map(([k, name]) => html`<li key=${k}><i class="swatch" style=${{ background: AREA_COLOURS[k][0] }}></i>${t(`area${name}`)}</li>`)}</ul>
      <${Depth} />
      ${picked === null ? html`<p class="quiet">${t('pickCell')}</p>` : html`<${Cell} cell=${picked} />`}`}
  </section>`;
}
