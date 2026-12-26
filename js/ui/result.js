import { html } from '../../vendor/preact-htm.js';
import { t } from '../i18n/index.js';
import { state } from '../store.js';
import { CopyButton, Icon } from './parts.js';

function webLink(text) {
  try {
    const url = new URL(text.trim());
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

function problems(r) {
  const list = [];
  const p = r.patterns;
  if (r.reason === 'format') list.push(t('whyFormat'));
  if (r.reason === 'damage') list.push(t('whyDamage', r));
  if (r.reason === 'content') list.push(t('whyContent'));
  if (r.reason === 'empty') list.push(t('whyEmpty'));
  for (const [key, cells] of [['errFinder', p.finder], ['errTiming', p.timing], ['errAlign', p.align], ['errVersion', p.version], ['errFormat', r.formatWrong ?? []]]) {
    if (cells.length) list.push(t(key, { n: cells.length }));
  }
  if (r.wrong?.length) list.push(t('errData', { n: r.wrong.length }));
  if (r.ok && r.worst) list.push(t('margin', { a: r.worst, b: r.plan.fixable }));
  return list;
}

export function Result() {
  const r = state.result;
  const idle = r.reason === 'untouched';
  const kind = idle ? 'idle' : !r.ok ? 'no' : state.camera ? 'ok' : 'warn';
  const link = r.ok && webLink(r.text);
  return html`<section class="result ${kind}" aria-label=${t('resultTitle')}>
    <p class="status" role="status"><${Icon} name=${idle ? 'draw' : kind} />${t({ idle: 'stStart', no: 'stNo', ok: 'stReads', warn: 'stWarn' }[kind])}</p>
    ${idle && state.mode === 'edit' && html`<p>${t('startHint')}</p>`}
    ${r.ok && html`<output class="text" dir="auto">${r.text}</output>
      <div class="row">
        <${CopyButton} key=${r.text} text=${r.text} label=${t('copy')} />
        ${link && html`<a class="button" href=${link} target="_blank" rel="noopener noreferrer">${t('open')}</a>`}
      </div>
      ${r.part && html`<p>${t('part', { i: r.part.index, n: r.part.total })}</p>`}`}
    ${!idle && problems(r).length > 0 && html`<ul>${problems(r).map((line) => html`<li key=${line}>${line}</li>`)}</ul>`}
  </section>`;
}
