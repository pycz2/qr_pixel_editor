import { html, render, useEffect, useLayoutEffect, useReducer, useRef, useState } from '../vendor/preact-htm.js';
import { LANGUAGES, t } from './i18n/index.js';
import { MAX_VERSION, sizeOf } from './qr/tables.js';
import * as store from './store.js';
import { pack } from './pack.js';
import { codeFromPicture, savePng, saveSvg } from './image.js';
import { GridView } from './ui/grid.js';
import { Choice, Icon, IconButton, copyText } from './ui/parts.js';
import { Result } from './ui/result.js';
import { Sample, Structure } from './ui/side.js';
import { Lesson, Lessons } from './ui/lesson.js';

const { state } = store;

async function openPicture(file) {
  if (!file) return;
  store.notify('imageWait', null, 'busy');
  await new Promise((r) => setTimeout(r, 30));
  let found;
  try { found = await codeFromPicture(file); } catch { return store.notify('imageBad'); }
  if (!found) return store.notify('imageNone');
  store.openEditor();
  store.replaceGrid(found.version, found.cells);
  store.notify('imageDone');
}

async function share() {
  const link = `${location.origin}${location.pathname}#g=${pack(state.version, state.cells)}`;
  if (!(await copyText(link))) store.notify('copyFail', null, link);
  else if (link.length > 2000) store.notify('linkLong', { n: link.length });
  else store.notify('linkCopied');
}

function Menu() {
  const box = useRef(), file = useRef();
  useEffect(() => {
    const shut = (e) => { if (box.current?.open && (e.key === 'Escape' || (e.type === 'pointerdown' && !box.current.contains(e.target)))) box.current.open = false; };
    addEventListener('pointerdown', shut);
    addEventListener('keydown', shut);
    return () => { removeEventListener('pointerdown', shut); removeEventListener('keydown', shut); };
  }, []);
  const act = (fn) => () => { box.current.open = false; fn(); };
  const items = [
    ['loadImage', () => file.current.click()],
    ['savePng', () => savePng(state.cells, state.version)],
    ['saveSvg', () => saveSvg(state.cells, state.version)],
    ['share', share],
    ['onlyPatterns', store.keepPatterns],
    ['clearAll', store.clearAll],
  ];
  return html`<details class="menu" ref=${box}>
    <summary><${Icon} name="more" /><span>${t('more')}</span></summary>
    <div>${items.map(([key, fn]) => html`<button key=${key} type="button" onClick=${act(fn)}>${t(key)}</button>`)}</div>
    <input ref=${file} type="file" accept="image/*" hidden onChange=${(e) => { openPicture(e.target.files[0]); e.target.value = ''; }} />
  </details>`;
}

function Help() {
  const box = useRef();
  return html`<${IconButton} icon="help" label=${t('helpTitle')} onClick=${() => box.current.showModal()} />
    <dialog ref=${box} onClick=${(e) => { if (e.target === box.current) box.current.close(); }}><div>
      <h2>${t('helpTitle')}</h2>
      <p>${t('helpMouse')}</p><p>${t('helpTouch')}</p><p>${t('helpKeys')}</p>
      <button type="button" class="main" onClick=${() => box.current.close()}>${t('close')}</button>
    </div></dialog>`;
}

function Board() {
  const canvas = useRef(), view = useRef();
  const [said, say] = useState('');
  useEffect(() => {
    view.current = new GridView(canvas.current);
    view.current.onCursor = (cell) => {
      const n = sizeOf(state.version);
      say(t('cellSay', { r: Math.floor(cell / n), c: cell % n, v: t(state.cells[cell] ? 'black' : 'white') }));
    };
    return () => view.current.destroy();
  }, []);
  return html`<div class="board">
    <div class="toolbar" role="toolbar" aria-label=${t('helpTitle')}>
      <${Choice} label=${t('toolDraw')} value=${state.tool} onChange=${(tool) => store.set({ tool })}
        options=${[['draw', html`<${Icon} name="draw" /><b>${t('toolDraw')}</b>`], ['look', html`<${Icon} name="look" /><b>${t('toolLook')}</b>`]]} />
      <div class="group">
        <${IconButton} icon="undo" label=${t('undo')} disabled=${!state.past.length} onClick=${store.undo} />
        <${IconButton} icon="redo" label=${t('redo')} disabled=${!state.future.length} onClick=${store.redo} />
      </div>
      <div class="group">
        <${IconButton} icon="minus" label=${t('zoomOut')} onClick=${() => view.current.zoom(1 / 1.4)} />
        <${IconButton} icon="fit" label=${t('fit')} onClick=${() => view.current.fit()} />
        <${IconButton} icon="plus" label=${t('zoomIn')} onClick=${() => view.current.zoom(1.4)} />
      </div>
      <${Help} />
      <${Menu} />
    </div>
    <canvas ref=${canvas} tabindex="0" role="application" class=${state.tool === 'look' ? 'look' : ''} aria-label=${t('canvasLabel', { n: sizeOf(state.version) })}></canvas>
    <p class="unseen" aria-live="polite">${said}</p>
  </div>`;
}

const onList = () => state.mode === 'learn' && state.lesson === null;

function Header() {
  return html`<header>
    <h1>${t('title')}</h1>
    <nav>
      <a href="#" aria-current=${state.mode === 'edit' ? 'page' : undefined}>${t('tabEdit')}</a>
      <a href="#learn" aria-current=${state.mode === 'learn' ? 'page' : undefined}>${t('tabLearn')}</a>
    </nav>
    ${!onList() && html`<label><span>${t('size')}</span><select value=${state.version} onChange=${(e) => store.chooseSize(+e.target.value)}>
      ${Array.from({ length: MAX_VERSION }, (_, i) => html`<option key=${i} value=${i + 1}>${sizeOf(i + 1)}×${sizeOf(i + 1)}</option>`)}
    </select></label>`}
    <label><span>${t('language')}</span><select value=${state.lang} onChange=${(e) => store.chooseLanguage(e.target.value)}>
      ${Object.entries(LANGUAGES).map(([code, name]) => html`<option key=${code} value=${code} lang=${code}>${name}</option>`)}
    </select></label>
    <label><span>${t('theme')}</span><select value=${state.theme} onChange=${(e) => store.chooseTheme(e.target.value)}>
      ${['auto', 'light', 'dark'].map((k) => html`<option key=${k} value=${k}>${t(`theme${k[0].toUpperCase()}${k.slice(1)}`)}</option>`)}
    </select></label>
  </header>`;
}

function Notice() {
  const { notice } = state;
  return html`<div class="notice" role="status" hidden=${!notice}>${notice && html`<p>${t(notice.key, notice.args)}</p>
    ${notice.extra && notice.extra !== 'busy' && html`<input readonly value=${notice.extra} onFocus=${(e) => e.target.select()} />`}
    <${IconButton} icon="close" label=${t('close')} onClick=${() => store.notify(null)} />`}</div>`;
}

function App() {
  const [, redraw] = useReducer((n) => n + 1, 0);
  const [drop, setDrop] = useState(false);
  // Before the first paint: a later subscription would miss quick input right after loading.
  useLayoutEffect(() => store.subscribe(redraw), []);
  useEffect(() => {
    const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
    const picture = (list) => [...(list ?? [])].find((f) => f.type.startsWith('image/'));
    const events = {
      keydown: (e) => {
        if (!(e.ctrlKey || e.metaKey) || typing() || onList()) return;
        const back = e.code === 'KeyZ' && !e.shiftKey, forth = (e.code === 'KeyZ' && e.shiftKey) || (e.code === 'KeyY' && e.ctrlKey);
        if (back || forth) { e.preventDefault(); (back ? store.undo : store.redo)(); }
      },
      paste: (e) => { const f = picture(e.clipboardData?.files); if (f) { e.preventDefault(); openPicture(f); } },
      dragover: (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); setDrop(true); } },
      dragleave: (e) => { if (!e.relatedTarget) setDrop(false); },
      drop: (e) => {
        if (!e.dataTransfer?.types.includes('Files')) return;
        e.preventDefault();
        setDrop(false);
        const f = picture(e.dataTransfer.files);
        if (f) openPicture(f); else store.notify('imageBad');
      },
    };
    for (const [name, fn] of Object.entries(events)) addEventListener(name, fn);
    return () => { for (const [name, fn] of Object.entries(events)) removeEventListener(name, fn); };
  }, []);
  const inLesson = state.lesson !== null;
  return html`<${Header} />
    ${onList() ? html`<main class="all-lessons"><${Lessons} /></main>` : html`<main class=${inLesson ? 'in-lesson' : ''}>
      <div class="work"><${Board} /><${Result} /></div>
      <aside>
        ${inLesson ? html`<${Lesson} />` : html`
          <${Sample} />
          <${Structure} />
          <section class="block"><p>${t('lessonIntro')}</p><button type="button" onClick=${store.openLessons}>${t('lessonOpen')}</button></section>`}
        ${inLesson && html`<${Structure} />`}
        <footer><p>${t('privacy')}</p></footer>
      </aside>
    </main>`}
    <${Notice} />
    ${drop && html`<div class="drop">${t('dropHere')}</div>`}`;
}

await store.start();
render(html`<${App} />`, document.getElementById('app'));

if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
