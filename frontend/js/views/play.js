// Role-plays, tongue twisters and challenges between friends. All of it works without AI.
import { h, api, btn, link, card, muted, head, content, track, toast, uz, bar, onLeave } from '../core.js';
import { mic, speak, listen, similarity, saidWord, hush } from '../speech.js';
import { saveVoice } from './topics.js';

const NEED = 3; // target words that complete a role
const LEVEL = { 1: 'Oson', 2: 'O‘rtacha', 3: 'Qiyin' };
const secs = s => `${(+s).toFixed(1)} s`;
const act = fn => async e => { const b = e.currentTarget; b.disabled = true; try { await fn(); } catch (x) { toast(x.message); } b.disabled = false; };

export async function play() {
  const [roles, tw, p, duels] = await Promise.all([content('roles'), content('twisters'), api('/progress'), api('/duels')]), did = p.latest.role || {}, said = p.latest.twister || {};
  return [head('Rol va tez aytish', 'Boshqa odam rolida gapir yoki tilingni chiniqtir.'),
    h('h2', {}, 'Rolli o‘yinlar'), h('div', { class: 'cols steps' }, roles.map(r => h('a', { class: 'card role', href: '#/role/' + r.id }, h('span', { class: 'pic', 'aria-hidden': 'true' }, r.meta[0]), h('strong', {}, uz(r)), h('p', { class: 'small muted' }, r.title), h('p', { class: 'small', style: 'font-weight:600' }, did[r.id] ? 'O‘ynalgan' : `${r.meta[1]} · 20 XP`)))),
    h('div', { class: 'split' }, card(h('h2', {}, 'Tez aytish'), h('ul', { class: 'list' }, tw.map(t => h('li', { class: 'row between' }, h('div', { class: 'grow' }, h('strong', {}, t.title), h('p', { class: 'small muted' }, `${LEVEL[t.meta[0]]} · ${uz(t)}${said[t.id]?.score != null ? ` · oxirgi natija: ${said[t.id].score}%` : ''}`)), link('Aytish', '#/twister/' + t.id))))),
      card(h('h2', {}, 'Bellashuvlarim'), duels.length ? h('ul', { class: 'list' }, duels.map(d => h('li', { class: 'row between' }, h('div', { class: 'grow' }, h('strong', {}, tw.find(t => t.id === d.twister)?.title || ''), h('p', { class: 'small muted' }, `${d.by} boshlagan · ${d.size} kishi · ${d.place}-o‘rindasan`)), link('Ochish', '#/duel/' + d.id)))) : muted('Tez aytishni mashq qil, keyin natijang bilan do‘stingni bellashuvga chaqir.')))];
}

// ---- tongue twisters ----
/* One try: resolves {score, seconds} through done. Typed text is not a try: it says nothing about the tongue. */
function tryIt(t, done) {
  const box = h('div', {}), out = h('div', { role: 'status' });
  const go = () => box.replaceChildren(mic({ max: 30, label: 'Aytaman', onDone: r => {
    go();
    if (r.typed) return out.replaceChildren(h('p', { class: 'note warn' }, 'Bu mashq faqat ovoz bilan baholanadi. Chrome yoki Edge’da och va mikrofonga ruxsat ber.'));
    const score = Math.round(similarity(r.text, t.title) * 100), seconds = Math.min(120, Math.max(0.1, +(r.seconds - (r.firstVoice || 0) / 1000).toFixed(1)));
    out.replaceChildren(h('div', { class: 'stack mid' }, h('div', { class: 'row between' }, h('strong', {}, score >= 90 ? 'Aniq aytding! Endi tezroq ayt.' : score >= 60 ? 'Yaxshi. Yana bir marta, sekinroq.' : 'Bo‘lib-bo‘lib ayt, keyin tezlat.'), h('strong', {}, `${score}% · ${secs(seconds)}`)), bar(score), muted('Eshitildi: ' + r.text)));
    track('twister', t.id, { score, seconds, wpm: r.metrics.wpm });
    done({ score, seconds });
  } }));
  go();
  return [h('p', { class: 'q' }, t.title), h('div', { class: 'row' }, btn('Sekin eshitish', () => speak(t.title, 'British', 0.6)), listen(t.title, 'British', 'Eshitish')), h('p', { class: 'note' }, t.tip[0][0]), box, out];
}

export async function twister([id]) {
  const list = await content('twisters'), i = Math.max(0, list.findIndex(t => t.id === id)), t = list[i], next = list[(i + 1) % list.length], more = h('div', {});
  let best = null;
  const better = r => !best || r.score > best.score || r.score === best.score && r.seconds < best.seconds;
  const show = () => more.replaceChildren(card(h('h2', {}, 'Do‘stingni chaqir'), h('p', {}, `Eng yaxshi natijang: ${best.score}% · ${secs(best.seconds)}`), muted('Do‘sting havola orqali kirib, shu gapni aytadi. Havolani ochganlar ismingni (familiyasiz) va natijangni ko‘radi, ovozingni emas.'),
    h('div', {}, btn('Bellashuv ochish', act(async () => { const r = await api('/duels', { twister: t.id, ...best }); location.hash = '#/duel/' + r.id; }), 'go'))));
  return [head('Tez aytish', `${LEVEL[t.meta[0]]} · tovush: ${uz(t)}`, link('Hammasi', '#/play', 'white')), h('section', { class: 'card big stack' }, tryIt(t, r => { if (better(r)) best = r; show(); })), more, h('div', {}, link('Keyingisi', '#/twister/' + next.id))];
}

export async function duel([id]) {
  const d = await api('/duels/' + encodeURIComponent(id || '-')), list = await content('twisters'), t = list.find(x => x.id === d.twister), board = h('div', {});
  const paint = x => board.replaceChildren(card(h('h2', {}, 'Natijalar'), h('ol', { class: 'ranks' }, x.board.map((r, i) => h('li', { class: 'rank' + (r.me ? ' me-r' : '') }, h('span', { class: 'n' + (i < 3 ? ' top3' : '') }, i + 1), h('strong', { class: 'grow' }, r.name + (r.me ? ' (sen)' : '')), h('strong', {}, `${r.score}% · ${secs(r.seconds)}`)))),
    h('p', { class: 'small muted' }, 'Avval aniqlik, teng bo‘lsa tezlik hisoblanadi. Eng yaxshi urinish qoladi. Bellashuv 14 kun ochiq.')));
  const invite = async () => { const text = `Shu gapni mendan aniqroq ayta olasanmi? “${t.title}”`, url = `${location.origin}/#/duel/${d.id}`; try { if (navigator.share) return await navigator.share({ text, url }); await navigator.clipboard.writeText(`${text} ${url}`); toast('Havola nusxalandi.'); } catch (e) { if (e.name !== 'AbortError') toast('Havola: ' + url); } };
  paint(d);
  return [head(d.mine ? 'Bellashuving' : `${d.by} seni bellashuvga chaqirdi`, 'Kim aniqroq va tezroq aytadi?', btn('Do‘stni chaqirish', invite, 'ink'), link('Ortga', '#/play', 'white')), h('div', { class: 'split' }, h('section', { class: 'card big stack' }, tryIt(t, async r => { try { await api('/duels/' + d.id, r); paint(await api('/duels/' + d.id)); } catch (e) { toast(e.message); } })), board)];
}

// ---- role-plays ----
export async function role([id]) {
  const list = await content('roles'), r = list.find(x => x.id === id) || list[0], used = new Set(), turns = [], host = h('section', { class: 'card big stack' }), log = h('div', { class: 'stack mid' });
  let gone = false;
  onLeave(() => { gone = true; });
  const words = r.w.map(([w, m]) => h('div', { class: 'word' }, h('strong', {}, w), h('span', { class: 'small muted' }, m)));
  const line = ([en, tr]) => [h('div', { class: 'row', style: 'flex-wrap:nowrap' }, h('span', { class: 'pic', 'aria-hidden': 'true' }, '💬'), h('p', { class: 'q sm grow' }, en), listen(en)), h('details', {}, h('summary', { class: 'small' }, 'Tarjimasi'), muted(tr))];
  const ask = i => {
    if (i >= r.ask.length) return finish();
    const q = r.ask[i];
    host.replaceChildren(h('p', { class: 'small muted' }, `${i + 1} / ${r.ask.length}`), ...line(q), mic({ max: 60, label: 'Javob berish', onDone: a => {
      turns.push(a);
      r.w.forEach(([w], j) => { if (!used.has(w) && saidWord(w, a.text)) { used.add(w); words[j].classList.add('on'); } });
      log.append(h('div', { class: 'msg small' }, q[0]), h('div', { class: 'msg small me-m' }, a.text));
      ask(i + 1);
    } }));
    speak(q[0]);
  };
  const finish = () => {
    const seconds = Math.round(turns.reduce((s, a) => s + a.seconds, 0)), n = turns.reduce((s, a) => s + a.metrics.words, 0);
    track('role', r.id, { seconds, words: n, used: used.size }); saveVoice(turns);
    host.replaceChildren(h('span', { class: 'pic huge', 'aria-hidden': 'true' }, r.meta[0]), ...line(r.end[0]), h('p', { class: 'note ' + (used.size >= NEED ? 'ok' : '') }, used.size >= NEED ? `Vazifa bajarildi: ${used.size} ta kalit so‘z ishlatding.` : `${used.size} ta kalit so‘z ishlatding. Yana o‘yna va kamida ${NEED} tasini qo‘sh.`), h('p', {}, `${n} ta so‘z${seconds ? `, ${seconds} soniya` : ''} gapirding.`),
      h('div', { class: 'row' }, btn('Yana o‘ynash', () => { used.clear(); turns.length = 0; words.forEach(w => w.classList.remove('on')); log.replaceChildren(); hush(); ask(0); }, 'go'), link('Boshqa rol', '#/play')));
    if (!gone) speak(r.end[0][0]);
  };
  host.append(h('span', { class: 'pic huge', 'aria-hidden': 'true' }, r.meta[0]), h('p', { class: 'read' }, r.scene[0][0]), h('p', { class: 'note' }, h('strong', {}, 'Vazifang: '), r.goal[0][0]), h('div', {}, btn('Boshlash', () => ask(0), 'go')));
  return [head(uz(r), `${r.title} · ${r.meta[1]}`, link('Ortga', '#/play', 'white')), h('div', { class: 'split' }, h('div', { class: 'stack' }, host, log), card(h('h2', {}, `Kalit so‘zlar: kamida ${NEED} tasini ishlat`), words))];
}
