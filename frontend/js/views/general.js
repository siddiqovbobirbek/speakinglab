// General Speaking (eight steps) and Public Speaking tasks, both opened from "Mavzular".
import { h, api, btn, link, card, muted, head, content, track, toast, shuffle, uz, pair } from '../core.js';
import { listen, again, matches, clean, saidWord, paceText } from '../speech.js';
import { queueBtn, topicRow, wordTiles } from './topics.js';

const STEPS = [['Vocabulary', 'Mavzu so‘zlari'], ['Flashcards', 'Tez takrorlash'], ['Exercises', 'So‘zni joyiga qo‘yish'], ['Translations', 'O‘zbekchadan inglizchaga'], ['Idioms', '3 ta idioma'], ['Idiom Practice', 'Idiomani gapda ishlatish'], ['Speaking', '5 ta savolga ovozda javob'], ['Takeaways', 'Bugun nimani olding?']];
export async function generalList() {
  const [list, p] = await Promise.all([content('general'), api('/progress')]);
  return [head('General Speaking', `${list.length} ta mavzu. Har mavzuda 8 ta qadam, eng kattasi Speaking.`), card(h('ul', { class: 'list' }, list.map(t => { const n = (p.general_steps[t.id] || []).length; return topicRow(uz(t), t.title, n >= 8 ? 'Tugatilgan' : n ? `${n} / 8 qadam` : 'Boshlanmagan', null, '#/general/' + t.id); })))];
}
export async function general([id, step]) {
  const [list, p] = await Promise.all([content('general'), api('/progress')]), t = list.find(x => x.id === id);
  if (!t) return generalList();
  const done = new Set(p.general_steps[id] || []), next = STEPS.findIndex((_, i) => !done.has(i + 1)), n = +step;
  if (!(n >= 1 && n <= 8)) return [head(`General Speaking: ${uz(t)}`, 'Har mavzuda 8 ta qadam, eng kattasi Speaking.'),
    h('div', { class: 'cols', style: 'grid-template-columns:repeat(auto-fill,minmax(min(100%,210px),1fr))' }, STEPS.map(([a, b], i) => h('a', { class: 'card step-card' + (i === 6 ? ' dark' : ''), href: `#/general/${id}/${i + 1}` }, h('span', { class: 'n' }, i + 1), h('h2', {}, a), h('p', { class: 'small muted' }, b), h('span', { class: 'end' }, done.has(i + 1) ? 'Bajarildi' : i === next ? 'Hozir shu yerdasan' : '')))),
    h('div', { class: 'row' }, next < 0 ? link('So‘zlarni nutqda ishlatish', '#/vocab', 'go') : link(`Davom etish: ${STEPS[next][0]}`, `#/general/${id}/${next + 1}`, 'go'), link('Boshqa mavzu', '#/topics', 'white'))];
  const finish = btn(n < 8 ? 'Bajardim, keyingisi' : 'Mavzuni tugatish', async () => { finish.disabled = true; await track('general', id, { step: n }); location.hash = n < 8 ? `#/general/${id}/${n + 1}` : '#/general/' + id; }, 'go');
  return [head(`${n}. ${STEPS[n - 1][0]}`, `${uz(t)} · ${STEPS[n - 1][1]}`, link('Qadamlar', '#/general/' + id, 'white')), h('section', { class: 'card big stack' }, VIEW[n - 1](t)), h('div', {}, finish)];
}
const sayList = rows => h('ul', { class: 'list' }, rows.map(w => h('li', { class: 'row' }, h('div', { class: 'grow' }, h('strong', {}, w[0]), h('span', { class: 'muted' }, ' · ' + w[1]), h('p', {}, w[2])), listen(w[2]))));
// One spoken task: check(text) decides, sample is offered after each try.
function spoken(prompt, sub, sample, check) {
  const box = h('div', {}), out = h('div', { class: 'stack mid' });
  const go = () => again(box, { silence: 1600, max: 25, label: 'Aytish', onDone: r => { const ok = check(r.text); out.replaceChildren(h('p', { class: 'note ' + (ok ? 'ok' : 'warn') }, ok ? 'To‘g‘ri!' : `Sen aytding: “${r.text}”. Namuna: ${sample}`), h('div', { class: 'row' }, listen(sample, 'British', 'Namuna'), btn('Yana aytish', () => { out.replaceChildren(); go(); }))); } });
  go();
  return h('div', { class: 'stack mid' }, h('p', { class: 'q sm' }, prompt), sub && muted(sub), box, out);
}
const VIEW = [
  t => [wordTiles(t.v), sayList(t.v), h('div', {}, queueBtn(t.v, uz(t)))],
  t => { const deck = shuffle(t.v); let i = 0, back = false; const face = h('button', { class: 'card dark flip', type: 'button', onclick: () => { back = !back; paint(); } }), paint = () => face.replaceChildren(h('span', { class: 'muted' }, `Karta ${i + 1} / ${deck.length}`), h('span', { class: 'formula' }, back ? deck[i][0] : deck[i][1]), h('span', { class: 'tip' }, back ? deck[i][2] : 'Inglizchasini ayt, keyin bos')); paint(); return [face, h('div', {}, btn('Keyingi karta', () => { i = (i + 1) % deck.length; back = false; paint(); }))]; },
  t => t.e.map(([q, a]) => { const inp = h('input', { 'aria-label': 'Javob', style: 'width:180px' }), out = h('strong', { role: 'status', class: 'small' }); return h('form', { class: 'row', onsubmit: e => { e.preventDefault(); out.textContent = !inp.value ? 'Avval yoz' : clean(inp.value) === a ? 'To‘g‘ri' : `Javob: ${a}`; } }, h('span', { class: 'grow', style: 'min-width:220px' }, q), inp, h('button', { class: 'btn' }, 'Tekshirish'), out); }),
  t => t.tr.map(([uzb, en]) => spoken(uzb, '', en.split(' / ')[0], x => matches(x, en, 0.85))),
  t => sayList(t.idiom),
  t => t.idiom.map(([idiom, meaning, ex]) => spoken(idiom, `${meaning}. Shu idioma bilan o‘z gapingni tuz.`, ex, x => saidWord(idiom, x) && clean(x).split(' ').length > clean(idiom).split(' ').length)),
  t => t.q.map(([q]) => { const box = h('div', {}), out = h('div', {}); again(box, { target: 60, max: 120, onDone: r => { track('general', t.id, r.metrics); out.replaceChildren(h('div', { class: 'stack mid' }, h('p', { class: 'note' }, `${r.metrics.words} so‘z · ${paceText(r.metrics.wpm)} · ${r.metrics.pauses} ta uzun pauza`), r.url ? h('audio', { controls: true, src: r.url }) : '')); } }); return h('div', { class: 'stack mid' }, h('div', { class: 'row' }, h('p', { class: 'q sm grow' }, q), listen(q)), box, out); }),
  t => [h('ul', { class: 'read' }, t.k.map(x => h('li', {}, x[0]))), wordTiles(t.v)],
];

export async function publicList() {
  const [list, p] = await Promise.all([content('public'), api('/progress')]);
  return [head('Public Speaking', `${list.length} ta mashq. Har biri bitta ko‘nikma uchun.`), card(h('ul', { class: 'list' }, list.map(t => topicRow(uz(t), t.title, p.latest.public?.[t.id] ? 'Mashq qilingan' : `${t.sec[0][0]} soniya`, null, '#/public/' + t.id))))];
}
export async function publicTask([id]) {
  const t = (await content('public')).find(x => x.id === id);
  if (!t) return publicList();
  const goal = +t.sec[0][0], box = h('div', {}), out = h('div', {});
  const go = () => again(box, { target: goal, max: goal + 40, label: 'Nutqni boshlash', onDone: r => {
    track('public', t.id, r.metrics);
    out.replaceChildren(card(h('h2', {}, 'Natija'), r.url ? h('audio', { controls: true, src: r.url }) : '', h('ul', { class: 'list' }, pair('Vaqt', r.metrics.seconds ? `${r.metrics.seconds} / ${goal} soniya` : 'O‘lchanmadi'), pair('Tezlik (sahnada 110–150 qulay)', r.metrics.wpm ? `${r.metrics.wpm} so‘z/daqiqa` : '–'), pair('Uzun pauzalar', `${r.metrics.pauses} ta`), pair('Ortiqcha so‘zlar', `${r.metrics.fillers} ta`)), h('div', { class: 'row' }, btn('Yana bir bor', () => { out.replaceChildren(); go(); }, 'go'), link('Boshqa mashq', '#/topics'))));
  } });
  go();
  return [head(uz(t), t.title), h('section', { class: 'card big stack' }, h('p', { class: 'q' }, t.q[0][0]), h('div', { class: 'words' }, t.step.map(([a, b], i) => h('div', { class: 'word' }, h('strong', {}, `${i + 1}. ${a}`), h('span', { class: 'small muted' }, b)))), box), out];
}
