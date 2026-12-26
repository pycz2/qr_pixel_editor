import { html, useState } from '../../vendor/preact-htm.js';
import { t } from '../i18n/index.js';
import { set, state } from '../store.js';

const ICONS = {
  draw: 'M4 20l1-4L16 5l3 3L8 19l-4 1zM14 7l3 3',
  look: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  help: 'M9 9a3 3 0 115 2.2c-1.2 1-2 1.5-2 3.1M12 18.2v.1',
  more: 'M4 6h16M4 12h16M4 18h16',
  ok: 'M5 13l5 5L20 7',
  warn: 'M12 5v9M12 18.4v.1',
  no: 'M6 6l12 12M18 6L6 18',
  close: 'M6 6l12 12M18 6L6 18',
};
export const Icon = ({ name }) => html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d=${ICONS[name]} /></svg>`;

export const IconButton = ({ icon, label, ...rest }) => html`<button type="button" class="icon-button" title=${label} aria-label=${label} ...${rest}><${Icon} name=${icon} /></button>`;

export function Choice({ label, value, options, onChange }) {
  return html`<div class="choice" role="radiogroup" aria-label=${label}>
    ${options.map(([v, text]) => html`<label key=${v} class=${v === value ? 'on' : ''}><input type="radio" name=${label} checked=${v === value} onChange=${() => onChange(v)} /><span>${text}</span></label>`)}
  </div>`;
}

export const Depth = () => html`<${Choice} label=${t('depth')} value=${state.depth} onChange=${(depth) => set({ depth })}
  options=${[1, 2, 3].map((d) => [d, t(`depth${d}`)])} />`;

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export function CopyButton({ text, label }) {
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);
  const copy = async () => {
    if (await copyText(text)) { setDone(true); setTimeout(() => setDone(false), 1600); } else setFailed(true);
  };
  if (failed) return html`<label class="by-hand">${t('copyFail')}<input readonly value=${text} onFocus=${(e) => e.target.select()} /></label>`;
  return html`<button type="button" onClick=${copy}>${done ? t('copied') : label}</button>`;
}
