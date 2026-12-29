// Small DOM, API and routing helpers shared by every view. Text is always inserted as text nodes, never as HTML.
export const state = { user: null };

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (['value', 'checked', 'disabled', 'hidden', 'srcObject'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter(k => k != null && k !== false));
  return el;
}

const PATHS = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', video: 'M4 6h11v12H4zM15 10l5-3v10l-5-3', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', chat: 'M4 5h16v11H9l-5 4z',
  copy: 'M8 4h12v12H8zM4 8v12h12', lines: 'M4 5h16M4 10h11M4 15h16M4 20h8', wave: 'M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4', book: 'M6 4h13v16H7a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1zM5 17a2 2 0 0 1 2-2h12',
  star: 'M12 3l2.700 5.700 6.300.8-4.600 4.300 1.200 6.200-5.600-3.100-5.600 3.100 1.200-6.200L3 9.500l6.300-.8z',
  smile: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.500 14c1 1.500 2 2 3.500 2s2.500-.5 3.500-2M9 9.500h.01M15 9.500h.01', user: 'M12 12a4.500 4.500 0 1 0 0-9 4.500 4.500 0 0 0 0 9zM4 21c0-4.500 3.500-6.500 8-6.500s8 2 8 6.500',
  bolt: 'M13 3L5 14h6l-1 7 8-11h-6z', flag: 'M6 21V4h12l-2.500 4L18 12H6',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 20c0-4 3-6 7-6s7 2 7 6M16 3.500a4 4 0 0 1 0 7.500M18 14.500c2.500.7 4 2.500 4 5.500',
  heart: 'M12 20s-8-5-8-11a4.500 4.500 0 0 1 8-2.500A4.500 4.500 0 0 1 20 9c0 6-8 11-8 11z', chart: 'M4 20h16M4 15l5-5 4 3 7-8', shield: 'M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z', play: 'M7 4l13 8-13 8z', menu: 'M4 6h16M4 12h16M4 18h16',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', PATHS[name]);
  svg.append(p);
  return svg;
}

// Emoji look different, and often poor, on each system, so the site brings its own pictures (tools/emoji.py). A missing one falls back to the emoji.
export const pic = (emoji, cls = '', dir = 'e') => {
  const name = [...emoji].filter(c => c !== '\ufe0f').map(c => c.codePointAt(0).toString(16)).join('-');
  const img = h('img', { src: `/img/${dir}/${name}.webp`, alt: '', class: 'pic ' + cls, draggable: 'false', onerror: () => img.replaceWith(h('span', { class: 'pic ' + cls, 'aria-hidden': 'true' }, emoji)) });
  return img;
};
export const btn = (label, onclick, cls = '', props = {}) => h('button', { type: 'button', class: 'btn ' + cls, onclick, ...props }, label);
export const link = (label, href, cls = '') => h('a', { class: 'btn ' + cls, href }, label);
export const card = (...kids) => h('section', { class: 'card stack' }, ...kids);
export const muted = (...kids) => h('p', { class: 'muted' }, ...kids);
export const field = (label, input) => h('label', { class: 'f' }, label, input);
export const select = (options, value) => {
  const s = h('select', {}, options.map(([v, t]) => h('option', { value: v }, t)));
  s.value = value ?? options[0][0];
  return s;
};
export const pills = (items, current) => h('nav', { class: 'pills' }, items.map(([id, label, href]) => h('a', { href, 'aria-current': id === current && 'page' }, label)));
export const stepper = (items, at) => h('ol', { class: 'stepper' }, items.map((t, i) => h('li', { 'aria-current': i === at && 'step' }, `${i + 1}. ${t}`)));
export const pair = (a, b) => h('li', { class: 'row between' }, h('span', {}, a), h('strong', {}, b));
export const uz = x => x.uz?.[0][0] || x.title;
export const head = (title, sub, ...right) => h('header', { class: 'row between' }, h('div', { class: 'stack tight' }, h('h1', {}, title), sub && muted(sub)), h('div', { class: 'row' }, right));
export const bar = (pct, cls = '') => h('div', { class: 'bar ' + cls }, h('i', { style: `width:${Math.max(0, Math.min(100, pct))}%` }));

let toastTimer;
export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 4000);
}

export async function api(path, body) {
  const form = body instanceof FormData;
  let r;
  try {
    r = await fetch('/api' + path, body === undefined ? {} : { method: 'POST', body: form ? body : JSON.stringify(body), headers: form ? {} : { 'Content-Type': 'application/json' } });
  } catch { throw new Error('Serverga ulanib bo‘lmadi. Internetni tekshir.'); }
  const data = await r.json().catch(() => null);
  if (r.ok) return data;
  if (r.status === 401 && state.user) { state.user = null; dispatchEvent(new Event('hashchange')); }
  const err = new Error(typeof data?.detail === 'string' ? data.detail : r.status === 422 ? 'Ma’lumotlar to‘liq yoki to‘g‘ri kiritilmagan.' : 'Xatolik yuz berdi. Qayta urinib ko‘r.');
  err.status = r.status;
  throw err;
}

const cache = {};
export const content = name => cache[name] ??= api('/content/' + name).catch(e => { delete cache[name]; throw e; });
export const forget = name => { delete cache[name]; };
export const TRACKS = [['ielts', 'IELTS'], ['general', 'General'], ['multilevel', 'Multilevel'], ['public', 'Public Speaking']];
export const curTrack = () => { const t = store.get('track', 'ielts'); return TRACKS.some(x => x[0] === t) ? t : 'ielts'; };
export const forTrack = list => list.filter(x => !x.for || x.for[0][0].split(' ').includes(curTrack()));
export const track = (kind, ref, data = {}) => api('/events', { kind, ref, data }).then(r => {
  if (r.xp || r.badges?.length) toast([r.xp && `+${r.xp} XP`, r.level && `${r.level}-darajaga chiqding!`, r.badges.length && `Yangi nishon: ${r.badges.join(', ')}`].filter(Boolean).join(' · '));
  dispatchEvent(new Event('xp'));
  return r;
}).catch(e => toast(e.message));

// Clean-up callbacks run when the learner leaves a page: stop the microphone, voices, timers and calls.
let leaving = [];
export const onLeave = fn => leaving.push(fn);
export const leave = () => { const l = leaving; leaving = []; l.forEach(fn => fn()); };
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};
export const shuffle = a => a.map(v => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
export const isDue = s => s.due != null && s.due * 1000 <= Date.now();
export const dueText = s => s.due == null ? (s.step > 3 ? 'O‘zlashtirildi' : '') : isDue(s) ? 'Takrorlash vaqti keldi' : `${Math.ceil((s.due * 1000 - Date.now()) / 864e5)} kundan keyin takrorlanadi`;
