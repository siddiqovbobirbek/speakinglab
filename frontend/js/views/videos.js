import { h, api, btn, link, card, muted, head, field, content, track, store, state, toast, icon, forTrack } from '../core.js';
import { listen } from '../speech.js';

export async function videos([id]) {
  const [all, p] = await Promise.all([content('videos'), api('/progress')]), list = forTrack(all), seen = p.latest.video || {}, today = list.find(x => !seen[x.id]);
  const v = all.find(x => x.id === id) || today || list[0], get = k => v[k]?.[0][0] || '', key = `notes:${state.user.id}:${v.id}`;
  const notes = h('textarea', { 'aria-label': 'Eslatma', placeholder: 'Asosiy fikrni o‘z so‘zing bilan yoz' });
  notes.value = store.get(key, '');
  notes.addEventListener('input', () => store.set(key, notes.value));
  const finish = btn(seen[v.id] ? 'Dars tugatilgan' : 'Darsni tugatdim', async () => {
    if (notes.value.trim().length < 10) return toast('Avval kamida bitta gap eslatma yoz.');
    finish.disabled = true;
    await track('video', v.id);
    finish.textContent = 'Dars tugatilgan';
    api('/vocab/queue', { source: v.title, words: v.v.map(([word, meaning, example]) => ({ word, meaning, example })) }).then(r => toast(r.added ? `Dars tugadi. ${r.added} ta ibora Vocabulary’ga o‘tdi.` : 'Dars tugadi.')).catch(e => toast(e.message));
  }, 'ink', { disabled: !!seen[v.id] });
  const url = get('url'), yt = url.match(/(?:youtu\.be\/|v=|embed\/)([\w-]{11})/);
  const screen = h('section', { class: 'card dark player' }, h('p', { class: 'muted' }, v.meta[0] || 'Professor videosi hali yuklanmagan'), url ? h('button', { class: 'disc', style: 'border:0;cursor:pointer', 'aria-label': 'Videoni boshlash', onclick: () => screen.replaceWith(yt ? h('iframe', { src: `https://www.youtube-nocookie.com/embed/${yt[1]}?autoplay=1`, title: v.title, allow: 'autoplay; fullscreen', allowfullscreen: true }) : h('video', { controls: true, autoplay: true, src: url })) }, icon('play')) : h('p', { style: 'max-width:34ch;align-self:center;text-align:center' }, 'Video kelguncha pastdagi konspekt bilan o‘rgan.'), h('div', { class: 'display' }, v.title));
  const mark = x => seen[x.id] ? 'Ko‘rildi' : x === today ? 'Bugun' : x.meta[2];
  return [head('Video darslar', 'Professor darsini ko‘r, asosiy fikrni yoz, keyin darrov mashq qil.'), h('div', { class: 'split' },
    h('div', { class: 'stack' }, screen, h('div', { class: 'card row' }, h('div', { class: 'grow', style: 'min-width:200px' }, h('h2', {}, 'Darsdan keyin'), muted('Shu mavzuni ovozda mashq qil')), link('Shu mavzuni mashq qilish', get('next'), 'go')),
      card(h('h2', {}, 'Konspekt'), h('ul', {}, v.h.map(x => h('li', {}, x[0]))), h('div', { class: 'note row' }, h('span', { class: 'grow' }, v.m[0][0]), listen(v.m[0][0])), h('ul', { class: 'list' }, v.v.map(w => h('li', {}, h('strong', {}, w[0]), h('span', { class: 'muted' }, ' · ' + w[1])))))),
    h('div', { class: 'stack' }, card(h('h2', {}, 'Darslar'), h('ul', { class: 'list' }, list.map(x => h('li', {}, h('a', { href: '#/videos/' + x.id, class: 'row between', style: 'text-decoration:none', 'aria-current': x === v && 'page' }, h('div', { class: 'grow' }, h('strong', { style: x === v && 'text-decoration:underline;text-decoration-color:var(--go);text-decoration-thickness:3px;text-underline-offset:4px' }, x.title), x.meta[1] && h('p', { class: 'small muted' }, x.meta[1])), h('span', { class: 'small', style: 'font-weight:600' }, mark(x))))))),
      card(h('h2', {}, 'Eslatmam'), notes, finish), card(h('h2', {}, 'Materiallar'), get('pdf') ? h('a', { class: 'btn', href: get('pdf'), target: '_blank' }, 'PDF konspekt') : btn('Konspektni PDF qilish', () => print()), get('mp3') && h('audio', { controls: true, src: get('mp3') }))))];
}
