// "Mavzular": topic lists, the four-step answer session, score-free preparation and the full mock.
import { h, api, btn, link, card, muted, head, pills, stepper, select, field, content, track, state, store, onLeave, sleep, toast, uz, pair, curTrack } from '../core.js';
import { speak, listen, mic, wave, paceText, hush, hasVoice, toWav } from '../speech.js';
import { generalList, publicList } from './general.js';

const persona = () => store.get('persona', 'British'), col = r => r[0];
const words = list => list.map(([word, meaning = '', example = '']) => ({ word, meaning, example }));
export const wordTiles = list => h('div', { class: 'words' }, list.map(w => h('div', { class: 'word' }, h('strong', {}, w[0]), h('span', { class: 'small muted' }, w[1]))));
export const queueBtn = (list, source) => btn('Vocabulary’ga qo‘shish', async e => {
  e.target.disabled = true;
  try { const r = await api('/vocab/queue', { source: source.slice(0, 80), words: words(list) }); toast(r.added ? `${r.added} ta so‘z navbatga qo‘shildi.` : 'Bu so‘zlar allaqachon navbatda.'); } catch (x) { toast(x.message); e.target.disabled = false; }
});
function personaPicker() {
  const s = select([['British', 'British'], ['American', 'American'], ['Australian', 'Australian']], persona()), warn = h('p', { class: 'small muted' });
  const check = () => { warn.textContent = hasVoice(s.value) ? '' : 'Qurilmangda bu aksent yo‘q, boshqa inglizcha ovoz o‘qiydi. Edge brauzerida uchalasi ham bor.'; };
  s.addEventListener('change', () => { store.set('persona', s.value); check(); });
  setTimeout(check, 400);
  return card(h('div', { class: 'accent' }, field('Examiner aksenti', s), warn));
}

// ---------- lists ----------
export const topicRow = (title, sub, status, prepare, start) => h('li', { class: 'topic' }, h('div', {}, h('h2', {}, title), h('p', { class: 'small muted' }, sub)), h('strong', { class: 'small' }, status), prepare ? link('Prepare', prepare) : h('span', {}), link('Start', start, 'go'));
export async function topics([tab = 'part1']) {
  const kind = curTrack();
  if (kind === 'general') return generalList();
  if (kind === 'public') return publicList();
  const p = await api('/progress'), status = ref => p.latest.score?.[ref] ? `Oxirgi ball: ${p.latest.score[ref].band}` : p.latest.speaking?.[ref] ? 'Javob berilgan' : 'Boshlanmagan';
  if (kind === 'multilevel') {
    const sets = await content('multilevel');
    return [head('Mavzular', 'CEFR formati: Part 1.1, 1.2, 2 va 3 ketma-ket.'), card(h('ul', { class: 'list' }, sets.map(s => topicRow(uz(s), s.title, status('multilevel:' + s.id), null, '#/start/multilevel/' + s.id))))];
  }
  if (!['part1', 'part2', 'part3', 'mock'].includes(tab)) tab = 'part1';
  const nav = pills([['part1', 'Part 1', '#/topics/part1'], ['part2', 'Part 2', '#/topics/part2'], ['part3', 'Part 3', '#/topics/part3'], ['mock', 'To‘liq imtihon', '#/topics/mock']], tab);
  if (tab === 'mock') return [head('Mavzular', 'Uch qism birga, imtihondagidek 11–14 daqiqa.'), nav, h('div', { class: 'split' }, card(h('h3', {}, 'To‘liq imtihon'), h('ul', {}, ['Part 1: ikki mavzu, 8 ta savol', 'Part 2: 1 daqiqa tayyorgarlik, 2 daqiqa nutq', 'Part 3: shu mavzuda munozara'].map(t => h('li', {}, t))), muted(state.user.ai ? 'Examiner aytganingga qarab qo‘shimcha savol beradi. Ekranda taymer ko‘rinmaydi.' : 'Hozir tayyor savollar bilan ishlaydi: javobingga qarab savol berish uchun AI ulanishi kerak.'), h('div', {}, link('Imtihonni boshlash', '#/start/mock/full', 'go'))), personaPicker())];
  const list = await content(tab === 'part1' ? 'part1' : 'part2');
  return [head('Mavzular', `${list.length} ta mavzu. Start: javob berib, ball olasan. Prepare: avval o‘rganasan, ballsiz mashq.`), nav,
    card(h('ul', { class: 'list' }, list.map(t => topicRow(uz(t), tab === 'part3' ? `${t.meta[0]} · ${t.t3.length} ta savol` : t.title, status(`${tab}:${t.id}`), `#/prepare/${tab}/${t.id}`, `#/start/${tab}/${t.id}`)))), personaPicker()];
}

// ---------- what each part asks and teaches ----------
const shuffled = (a, n) => [...a].sort(() => Math.random() - 0.5).slice(0, n);
const cue = c => ({ part: 'Part 2', q: c.title, points: c.p.map(col), prep: 60, target: 120, max: 125, formula: true });
async function plan(part, id) {
  if (part === 'mock') {
    const [p1, cards] = await Promise.all([content('part1'), content('part2')]), c = shuffled(cards, 1)[0];
    return { title: 'To‘liq imtihon', quiet: true, words: [], learn: () => learn2(c), steps: [...shuffled(p1, 2).flatMap(t => t.q.slice(0, 4).map((q, i) => ({ part: 'Part 1', q: q[0], max: 45, follow: i === 3 }))), { ...cue(c), target: 0 }, ...c.t3.map((q, i) => ({ part: 'Part 3', q: q[0], max: 75, follow: i % 2 === 0 }))] };
  }
  const list = await content(part === 'part1' ? 'part1' : part === 'multilevel' ? 'multilevel' : 'part2'), t = list.find(x => x.id === id);
  if (!t) throw new Error('Bunday mavzu topilmadi.');
  if (part === 'part1') return { title: uz(t), words: t.v, learn: () => learn1(t), steps: t.q.map(q => ({ part: 'Part 1', q: q[0], target: 30, max: 45 })) };
  if (part === 'part2') return { title: uz(t), words: t.w, learn: () => learn2(t), steps: [cue(t)] };
  if (part === 'part3') return { title: uz(t), words: t.w.slice(0, 6), learn: () => learn3(t), steps: t.t3.map(q => ({ part: 'Part 3', q: q[0], target: 60, max: 80 })) };
  return { title: uz(t), mode: 'multilevel', words: [], learn: learnM, steps: [...t.p11.map(q => ({ part: 'Part 1.1', q: q[0], target: 30, max: 35 })), ...t.p12.map((q, i) => ({ part: 'Part 1.2', q: q[0], target: i ? 30 : 45, max: i ? 35 : 50, scene: t.pic.map(col) })),
    { part: 'Part 2', q: t.p2[0][0], points: t.p2.slice(1).map(col), prep: 60, target: 120, max: 125 }, { part: 'Part 3', q: `${t.topic[0][0]} Discuss both sides and give your opinion.`, points: [...t.pro.map(p => 'For: ' + p[0]), ...t.con.map(p => 'Against: ' + p[0])], prep: 60, target: 120, max: 125 }] };
}
const sayList = rows => h('ul', { class: 'list' }, rows.map(([a, b]) => h('li', { class: 'row' }, h('div', { class: 'grow' }, h('strong', {}, a), b && h('p', { class: 'muted' }, b)), listen(b || a, persona()))));
const sample = (title, text) => h('div', { class: 'stack mid' }, h('h2', {}, title), h('p', {}, text), h('div', { class: 'row' }, listen(text, persona(), 'Eshitish'), btn('To‘xtatish', hush)));
const learn1 = t => [h('div', { class: 'stack mid' }, h('h2', {}, `${t.v.length} ta so‘z`), wordTiles(t.v)), h('div', { class: 'stack mid' }, h('h2', {}, 'Qolip'), sayList(t.s)), sample('Namuna javob', t.m[0][0]), h('div', { class: 'stack mid' }, h('h2', {}, 'G‘oyalar'), h('ul', {}, t.i.map(x => h('li', {}, x[0])))), h('div', {}, queueBtn(t.v, uz(t)))];
const formula = () => h('div', { class: 'words' }, [['Past context', 'Qachon, qayerda, kim bilan?'], ['Core event', 'Asosiy voqea yoki tafsilot'], ['Emotional impact', 'Nima his qilding, nega muhim?']].map(([a, b], i) => h('div', { class: 'word' }, h('strong', {}, `${i + 1}. ${a}`), h('span', { class: 'small muted' }, b))));
const fold = (title, open, ...kids) => h('details', { open }, h('summary', {}, h('h2', { style: 'display:inline' }, title)), h('div', { style: 'padding-top:12px' }, kids));
const learn2 = c => [h('div', { class: 'stack mid' }, h('p', { class: 'q sm' }, c.title), h('ul', { class: 'muted' }, c.p.map(p => h('li', {}, p[0])))), h('div', { class: 'stack mid' }, h('h2', {}, 'Hikoya formulasi'), formula()),
  fold(`${c.w.length} ta so‘z`, true, h('ul', { class: 'list' }, c.w.map(w => h('li', { class: 'row' }, h('div', { class: 'grow' }, h('strong', {}, w[0]), h('span', { class: 'muted' }, ' · ' + w[1]), h('ul', { class: 'small muted' }, w.slice(2).map(e => h('li', {}, e)))), listen(w[0], persona()))))),
  fold(`${c.s.length} ta qolip`, false, sayList(c.s)), c.m.map((m, i) => fold(`Namuna javob ${i + 1}`, !i, sample('', m[0]))), h('div', {}, queueBtn(c.w, uz(c)))];
const learn3 = c => [h('div', { class: 'stack mid' }, h('h2', {}, 'Savollar'), h('ul', {}, c.t3.map(q => h('li', {}, q[0])))), h('div', { class: 'stack mid' }, h('h2', {}, '6 ta so‘z'), wordTiles(c.w.slice(0, 6))),
  h('div', { class: 'stack mid' }, h('h2', {}, 'Qolip'), sayList([['I\'d say …, mainly because …', 'I\'d say it depends on the person, mainly because we all learn differently.'], ['Compared to the past, …', 'Compared to the past, people have far more choices.'], ['That said, …', 'That said, there are some exceptions.']])), muted('Fikr → sabab → misol → boshqa tomoni. Har javob taxminan bir daqiqa.')];
const learnM = () => [h('div', { class: 'stack mid' }, h('h2', {}, 'Qolip'), sayList([['The first scene shows …, whereas the second …', 'The first scene shows a crowded street, whereas the second one is calm.'], ['On the one hand, … On the other hand, …', 'On the one hand, it saves time. On the other hand, it costs more.'], ['All things considered, …', 'All things considered, I would choose the second option.']])), h('div', {}, link('B2/C1 qoliplari', '#/structures/multilevel'))];

// ---------- the examiner loop ----------
async function ask(host, { steps, quiet, started }) {
  let gone = false;
  onLeave(() => { gone = true; });
  const turns = [], queue = [...steps], who = persona();
  let n = 0;
  const frame = (s, ...kids) => host.replaceChildren(h('section', { class: 'card big stack' }, h('div', { class: 'stack tight' }, muted(queue.length || n > 1 ? `${s.part} · Savol ${n} / ${n + queue.length}` : s.part), h('p', { class: 'q' }, s.q)),
    s.scene ? h('div', { class: 'words' }, s.scene.map((t, i) => h('div', { class: 'word' }, h('strong', {}, `Scene ${i + 1}`), t))) : '', s.points ? h('ul', { class: 'muted' }, s.points.map(p => h('li', {}, p))) : '', kids));
  while (queue.length) {
    const s = queue.shift(); n++;
    if (n === 1) {
      const clock = h('div', { class: 'clock' }, quiet || !s.target ? '' : `${Math.floor(s.target / 60)}:${String(s.target % 60).padStart(2, '0')}`);
      await new Promise(ok => frame(s, h('div', { class: 'mic' }, wave(), clock, btn('Start', async e => { e.target.disabled = true; for (const k of [3, 2, 1]) { clock.textContent = k; await sleep(700); if (gone) return; } ok(); }, 'go'))));
      started?.();
    }
    frame(s, h('div', { class: 'mic' }, wave(), muted('Examiner savolni o‘qiyapti…')));
    await speak(s.q, who);
    if (gone) return null;
    let notes = '';
    if (s.prep) {
      notes = h('textarea', { placeholder: 'Eslatmalar', 'aria-label': 'Eslatmalar' });
      await new Promise(ok => {
        let left = s.prep;
        const t = h('div', { class: 'clock', role: 'timer' }), paint = () => { t.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; }, iv = setInterval(() => { left--; paint(); if (left <= 0) end(); }, 1000), end = () => { clearInterval(iv); ok(); };
        onLeave(end); paint();
        frame(s, s.formula ? formula() : '', notes, h('div', { class: 'mic' }, muted('Tayyorgarlik vaqti'), t, btn('Tayyorman', end, 'go')));
      });
      if (gone) return null;
    }
    const r = await new Promise(ok => frame(s, notes, mic({ auto: true, target: quiet ? 0 : s.target, max: s.max, onDone: ok })));
    if (gone) return null;
    turns.push({ ...r, part: s.part, question: s.q, answer: r.text });
    if (s.follow && state.user.ai) {
      frame(s, muted('Examiner o‘ylayapti…'));
      try { const f = await api('/ai/followup', { part: s.part, persona: who, history: turns.slice(-4).flatMap(t => [{ who: 'examiner', text: t.question }, { who: 'learner', text: t.answer }]) }); queue.unshift({ part: s.part, q: f.question, max: s.max }); } catch { /* the prepared questions carry on */ }
      if (gone) return null;
    }
  }
  return turns;
}
function summary(turns) {
  const timed = turns.filter(t => t.seconds >= 3), sum = (k, a = turns) => a.reduce((s, t) => s + t.metrics[k], 0), secs = sum('seconds', timed);
  return { seconds: sum('seconds'), words: sum('words'), wpm: secs ? Math.round(sum('words', timed) / secs * 60) : 0, pauses: sum('pauses'), fillers: sum('fillers'), repeats: sum('repeats') };
}
const longest = turns => turns.filter(t => t.blob && t.seconds >= 3).sort((a, b) => b.seconds - a.seconds)[0];
export const saveVoice = turns => { // the longest answer represents today's voice on "O‘sishim"
  const best = longest(turns);
  if (!best || ['kid', 'teen'].includes(state.user.age)) return; // under 18: the voice stays on the device
  const f = new FormData(); f.append('file', best.blob, 'speech'); f.append('peaks', best.peaks.join(','));
  api('/recordings', f).catch(e => console.warn(e.message));
};
const COMP = [['seconds', 'Gapirgan vaqting', v => `${v} soniya`], ['wpm', 'Nutq tezligi', v => v ? `${v} so‘z/daqiqa · ${paceText(v)}` : 'O‘lchanmadi'], ['pauses', 'Uzun pauzalar', v => `${v} ta`], ['fillers', 'um, uh, you know', v => `${v} ta`], ['repeats', 'Takrorlangan so‘z', v => `${v} ta`]];

// Metrics, the AI marks and the learner's own answers. Resolves the score for the before/after view.
function feedback(turns, m, { ref, mode, before, score = true }) {
  const ai = h('div', { class: 'stack' }), better = turns.map(() => h('div', {}));
  const node = h('div', { class: 'stack' }, ai, card(h('h2', {}, before ? 'Avval va hozir' : 'O‘lchangan ko‘rsatkichlar'), h('ul', { class: 'list' }, COMP.map(([k, t, f]) => pair(t, before && before[k] !== m[k] ? `${f(before[k])} → ${f(m[k])}` : f(m[k]))))),
    card(h('h2', {}, 'Javoblaring'), h('ul', { class: 'list' }, turns.map((t, i) => h('li', { class: 'stack mid' }, h('strong', {}, t.question), h('p', {}, t.answer), t.url ? h('audio', { controls: true, src: t.url }) : '', better[i])))));
  if (!score) return node;
  if (!state.user.ai) { ai.append(h('p', { class: 'note warn' }, 'Ball va xatolar tahlili uchun AI ulanishi kerak. Pastdagi raqamlar o‘z yozuvingdan o‘lchandi.')); return node; }
  ai.append(card(muted('AI javoblaringni o‘qiyapti…')));
  const best = longest(turns);
  (best ? toWav(best.blob).catch(() => '') : Promise.resolve('')).then(wav => api('/ai/evaluate', { wav, mode: mode || 'ielts', ref, metrics: m, turns: turns.map(t => ({ question: t.question, answer: t.answer })) })).then(r => {
    const crit = (name, s, c) => h('div', { class: 'card stack tight' }, h('h3', {}, s), h('strong', {}, name), h('p', { class: 'small muted' }, c));
    ai.replaceChildren(h('div', { class: 'cols', style: 'grid-template-columns:repeat(auto-fill,minmax(min(100%,220px),1fr))' }, crit('Fluency & Coherence', r.fluency.score, r.fluency.comment), crit('Lexical Resource', r.lexical.score, r.lexical.comment), crit('Grammatical Range & Accuracy', r.grammar.score, r.grammar.comment), r.pronunciation ? crit('Pronunciation', r.pronunciation.score, r.pronunciation.comment) : crit('Pronunciation', '–', best ? 'Bu safar baholab bo‘lmadi.' : 'Kamida 3 soniyalik ovozli javob kerak.')), h('p', { class: 'card' }, r.summary),
      r.pronunciation?.words.length ? card(h('h2', {}, 'Talaffuz'), h('ul', { class: 'list' }, r.pronunciation.words.map(w => h('li', { class: 'row' }, h('div', { class: 'grow' }, h('strong', {}, w.word), muted(w.tip)), listen(w.word, persona()))))) : '',
      r.errors.length ? card(h('h2', {}, 'Xatolar'), h('ul', { class: 'list' }, r.errors.map(e => h('li', {}, h('p', {}, h('s', { class: 'muted' }, e.quote), ' → ', h('strong', {}, e.fix)), muted(e.why)))), muted('Grammatik xatolaring Grammar bo‘limida mashqqa tushdi.')) : '');
    r.upgrades.forEach(u => better[u.index]?.replaceChildren(h('div', { class: 'note ok row' }, h('span', { class: 'grow' }, h('strong', {}, 'Band 8.5 varianti: '), u.text), listen(u.text, persona()))));
  }).catch(e => ai.replaceChildren(h('p', { class: 'note bad' }, e.message)));
  return node;
}

const STEPS = ['Savol-javob', 'Ball va izoh', 'O‘rganish', 'Qayta javob'];
export async function start([part, id]) {
  const p = await plan(part, id), ref = `${part}:${id}`, bar = h('div', {}), host = h('div', { class: 'stack' });
  const at = i => { bar.replaceChildren(stepper(STEPS, i)); scrollTo(0, 0); };
  const queueWords = () => p.words.length && api('/vocab/queue', { source: p.title, words: words(p.words) }).then(r => r.added && toast(`${r.added} ta so‘z Vocabulary’ga o‘tdi.`)).catch(() => {});
  const round = async before => {
    const turns = await ask(host, { steps: p.steps, quiet: p.quiet, started: before ? null : queueWords });
    if (!turns) return;
    const m = summary(turns);
    track('speaking', ref, m); saveVoice(turns);
    at(before ? 3 : 1);
    host.replaceChildren(feedback(turns, m, { ref, mode: p.mode, before }), card(h('h2', {}, before ? 'Mavzu tugadi' : 'Darsdan keyin yana javob berasan'), h('div', { class: 'row' }, before ? [link('Boshqa mavzu', '#/topics', 'go'), link('So‘zlarni ishlatish', '#/vocab')] : btn('O‘rganishga o‘tish', () => { at(2); host.replaceChildren(h('section', { class: 'card big stack' }, p.learn(), h('div', {}, btn('Qayta javob berish', () => { hush(); at(3); round(m); }, 'go')))); }, 'go'))));
  };
  at(0); round(null);
  return [head(p.title, 'Ball olib ketib qolmaysan: o‘rganib, yana bir bor javob berasan.'), bar, host];
}
export async function prepare([part, id]) {
  const p = await plan(part, id), bar = h('div', {}, stepper(['O‘rganish', 'Ballsiz mashq'], 0)), host = h('div', { class: 'stack' });
  const practise = async () => {
    hush(); bar.replaceChildren(stepper(['O‘rganish', 'Ballsiz mashq'], 1)); scrollTo(0, 0);
    const turns = await ask(host, { steps: p.steps });
    if (turns) host.replaceChildren(feedback(turns, summary(turns), { score: false }), card(h('h2', {}, 'Endi ball olib ko‘r'), h('div', { class: 'row' }, link('Start', `#/start/${part}/${id}`, 'go'), link('Mavzular', '#/topics/' + part))));
  };
  host.append(h('section', { class: 'card big stack' }, p.learn(), h('div', {}, btn('Ballsiz mashqni boshlash', practise, 'go'))));
  return [head(`Tayyorgarlik: ${p.title}`, 'Avval o‘rganasan, keyin ballsiz mashq qilasan.'), bar, host];
}
