// The how-to guide in the chosen language, from our own files guide/en.html and guide/zh.html.
import { lang } from '../i18n.js';
import { h } from '../ui.js';

export async function guideView(root) {
  const r = await fetch(`guide/${lang()}.html`); if (!r.ok) throw new Error('Something went wrong.');
  root.replaceChildren(...new DOMParser().parseFromString(await r.text(), 'text/html').body.childNodes);
  // A quick start film, only where one was put in the folder video
  const film = `video/quick_start_${lang()}`; fetch(film + '.jpg', { method: 'HEAD' }).then(r => { if (r.ok) root.querySelector('.intro')?.after(h('figure', { class: 'film' }, h('video', { controls: true, preload: 'none', playsInline: true, poster: film + '.jpg', src: film + '.mp4', 'aria-label': 'Quick start film' }), h('figcaption', {}, 'Quick start: from an empty app to a finished roster.'))); }).catch(() => {});
  // The part after # in the address belongs to the app's own pages, so the contents list scrolls by itself
  root.querySelector('nav').addEventListener('click', e => { const a = e.target.closest('a'); if (!a) return; e.preventDefault(); const to = root.querySelector(a.getAttribute('href')); to.tabIndex = -1; to.focus({ preventScroll: true }); to.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
}
// Paper shows every answer, also the closed ones
let shut = [];
addEventListener('beforeprint', () => { shut = [...document.querySelectorAll('.guide details:not([open])')]; shut.forEach(d => { d.open = true; }); });
addEventListener('afterprint', () => { shut.forEach(d => { d.open = false; }); shut = []; });
