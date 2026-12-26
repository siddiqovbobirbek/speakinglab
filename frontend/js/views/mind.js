import { h, api, btn, link, card, muted, head, content, track, onLeave, toast } from '../core.js';

const AREAS = { confidence: ['Qo‘rquvni kamaytirish', 'Avval yolg‘iz, keyin AI bilan, keyin odam oldida'], energy: ['Energiya va diqqat', 'Mashqdan oldin qisqa tayyorgarlik'], stage: ['Imtihon va sahna', 'Nutqdan oldingi 10 daqiqa rejasi'] };
export async function mind([id]) {
  const [all, vids, p] = await Promise.all([content('mindset'), content('videos'), api('/progress')]), t = all.find(x => x.id === id);
  if (AREAS[id]) return [head(...AREAS[id], link('Ortga', '#/mind', 'white')), h('div', { class: 'cols' }, all.filter(x => x.meta[0] === id).map(x => h('a', { class: 'card stack mid', href: '#/mind/' + x.id }, h('h3', {}, x.title), muted(x.intro[0][0]))))];
  if (t) return exercise(t);
  const w = vids.find(v => v.id === 'speaking-anxiety');
  let level = p.confidence?.last || 0;
  const bars = [1, 2, 3, 4, 5].map(i => h('button', { type: 'button', style: `--i:${i - 1}`, 'aria-label': `${i} / 5`, onclick: async () => { level = i; paint(); await track('checkin', '', { confidence: i, scale: 5 }); toast('Belgilandi. O‘zgarishini O‘sishim’da ko‘rasan.'); } }, i));
  const paint = () => bars.forEach((b, i) => { b.classList.toggle('on', i < level); b.setAttribute('aria-pressed', String(i + 1 === level)); });
  paint();
  return [head('Ishonch', 'Til bilishning o‘zi yetmaydi. Hayajon, energiya va diqqatni ham mashq qilamiz.'), h('div', { class: 'split', style: 'align-items:stretch' },
    h('div', { class: 'stack' }, card(h('h2', {}, 'Hozir gapirishga ishonching qancha?'), h('div', { class: 'trust' }, bars), h('div', { class: 'row between' }, h('span', {}, 'Qo‘rqyapman'), h('span', {}, 'Bemalol'))),
      h('div', { class: 'cols', style: 'grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr))' }, Object.entries(AREAS).map(([k, [a, b]]) => h('a', { class: 'card stack tight', href: '#/mind/' + k }, h('h2', {}, a), h('p', { class: 'small muted' }, b))))),
    w && h('section', { class: 'card dark stack' }, h('div', { class: 'stack mid' }, muted('Workshop'), h('h3', { style: 'font-size:29px' }, 'Hayajonni kuchga aylantirish'), muted(w.meta[0] ? [w.meta[0], w.meta[1]].filter(Boolean).join(', ') : 'Video hali yuklanmagan, konspekti tayyor')), h('div', {}, link(w.url?.[0][0] ? 'Workshopni ko‘rish' : 'Konspektni ochish', '#/videos/' + w.id, 'go'))))];
}
function exercise(t) {
  const stage = h('section', { class: 'card big', style: 'text-align:center' }), rounds = +t.repeat[0][0];
  const start = () => {
    let round = 0, i = 0, left = +t.step[0][0];
    const num = h('div', { class: 'breath', role: 'timer' }), name = h('h3', {}), tip = muted('');
    const paint = () => { const s = t.step[i]; num.textContent = left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : left; name.textContent = s[1]; tip.textContent = s[2]; };
    const next = () => { if (++i >= t.step.length) { i = 0; round++; } if (round >= rounds) { clearInterval(iv); track('mindset', t.id); stage.replaceChildren(h('div', { class: 'stack' }, h('h3', {}, 'Tayyorsan. Endi gapir.'), h('div', {}, link('Mavzu tanlash', '#/topics', 'go')))); return false; } left = +t.step[i][0]; return true; };
    const iv = setInterval(() => { if (--left > 0 || next()) paint(); }, 1000);
    onLeave(() => clearInterval(iv));
    stage.replaceChildren(h('div', { class: 'stack mid' }, num, name, tip, t.step[0][0] > 10 ? h('div', {}, btn('Keyingi qadam', () => next() && paint())) : '')); paint();
  };
  stage.append(btn('Boshlash', start, 'go'));
  return [head(t.title, t.intro[0][0], link('Ortga', '#/mind/' + t.meta[0], 'white')), stage];
}
