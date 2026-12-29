import { askAge } from './kids.js';
import { h, api, btn, card, muted, head, select, field, content, state, store, onLeave, toast, track, uz, pair } from '../core.js';
import { again, speak } from '../speech.js';

const LEVELS = ['A2', 'B1', 'B2', 'C1'].map(x => [x, x]), PRACT = ['IELTS', 'Multilevel', 'General', 'Public Speaking'].map(x => [x, x]);
const FREE = [['morning', 'Ertalab'], ['afternoon', 'Tushdan keyin'], ['evening', 'Kechqurun'], ['weekend', 'Dam olish kunlari']];
const guide = async () => (await content('vocab')).map(t => ({ id: t.id, title: uz(t), words: t.w.slice(0, 5).map(w => w[0]), questions: t.q.map(q => q[0]) }));
const promptCard = t => card(h('h2', {}, t.title), h('ol', {}, t.questions.map(q => h('li', {}, q))), h('strong', {}, '5 ta majburiy so‘z'), h('div', { class: 'words' }, t.words.map(w => h('div', { class: 'word' }, h('strong', {}, w)))));

const MODES = {
  free: ['Erkin mavzu', 'Anything on your mind today', ['How has your day been so far?', 'What has been on your mind lately?', 'Tell me about something that made you smile this week.']],
  academic: ['Akademik', 'Education, science and society', ['Do you think universities prepare people for real life?', 'Which invention has changed society most, and why?', 'Should everyone learn a second language?']],
  daily: ['Kundalik', 'Everyday life: food, home, friends, free time', ['What do you usually cook or eat in the evening?', 'Who did you talk to most this week?', 'What do you do when you have a free hour?']],
  own: ['O‘zim yozaman', '', ['What interests you about this topic?', 'How did you first get into it?', 'What would you tell a beginner about it?']],
};
const MORE = ['Can you give me an example from your own life?', 'Why do you think that is?', 'How did that make you feel?', 'How might that change in the future?'];
export async function talk([mode]) {
  if (!MODES[mode]) mode = 'free';
  const structures = await content('structures'), log = h('div', { class: 'stack' }), box = h('div', {}), fixes = h('div', { class: 'stack mid' }, muted(state.user.ai ? 'Gapir, xatoni shu yerda sekin ko‘rsataman.' : 'AI ulansa, xatolaring shu yerda tuzatiladi.')), stats = h('ul', { class: 'list' });
  const history = [], used = new Set(), level = select(LEVELS, store.get('level', 'B1'));
  level.addEventListener('change', () => store.set('level', level.value));
  let seconds = 0, errors = 0, n = 0, on = true, topic = MODES[mode][1];
  const script = [...MODES[mode][2], ...MORE];
  onLeave(() => { on = false; });
  const paint = () => stats.replaceChildren(pair('Gapirgan vaqting', seconds < 60 ? `${Math.round(seconds)} soniya` : `${Math.round(seconds / 60)} daqiqa`), pair('Yangi xatolar', state.user.ai ? `${errors} ta` : '–'), pair('Ishlatgan chunklar', `${used.size} ta`));
  const turn = () => again(box, { max: 90, onDone: r => {
    seconds += r.seconds;
    structures.forEach(s => new RegExp(s.match[0][0], 'i').test(r.text.replace(/’/g, "'")) && used.add(s.id));
    history.push({ who: 'learner', text: r.text });
    log.append(h('div', { class: 'msg me-m' }, r.text));
    track('speaking', 'talk', { ...r.metrics });
    paint(); reply();
  } });
  const reply = async () => {
    box.replaceChildren(muted('Sherik o‘ylayapti…'));
    let text;
    if (state.user.ai) {
      try {
        const r = await api('/ai/partner', { topic, level: level.value, history: history.slice(-20) });
        text = r.reply;
        if (r.fix) { if (!errors++) fixes.replaceChildren(); fixes.prepend(h('div', {}, h('s', { class: 'muted' }, r.fix.quote), h('p', {}, h('strong', {}, r.fix.fix)))); while (fixes.children.length > 4) fixes.lastChild.remove(); }
      } catch (e) { if (on) box.replaceChildren(h('div', { class: 'stack mid' }, h('p', { class: 'note bad' }, e.message), h('div', {}, btn('Qayta urinish', reply)))); return; }
    } else text = script[n++];
    if (!on) return;
    paint();
    if (!text) return box.replaceChildren(h('p', { class: 'note ok' }, 'Savollar tugadi. Boshqa mavzuni och.'));
    history.push({ who: 'partner', text });
    log.append(h('div', { class: 'msg' }, text));
    turn();
    speak(text, store.get('persona', 'British'));
  };
  paint();
  if (mode === 'own') {
    const inp = h('input', { maxlength: 200, placeholder: 'Masalan: football, my dream job' });
    log.append(h('form', { class: 'stack mid', onsubmit: e => { e.preventDefault(); if (!inp.value.trim()) return toast('Mavzuni yoz.'); topic = inp.value.trim(); log.replaceChildren(h('h2', {}, topic)); reply(); } }, field('Nima haqida gaplashamiz?', inp), h('div', {}, h('button', { class: 'btn go' }, 'Boshlash'))));
  } else reply();
  return [head('AI bilan suhbat', 'Imtihon emas, sherik. Istalgan mavzuni och va gapir.'), h('nav', { class: 'pills' }, Object.entries(MODES).map(([k, m]) => h('a', { href: '#/talk/' + k, 'aria-current': k === mode && 'page' }, m[0])), h('a', { href: '#/partner' }, 'Tirik sherik')),
    h('div', { class: 'split' }, h('section', { class: 'card big stack' }, !state.user.ai && h('p', { class: 'note warn small' }, 'AI ulanmagan. Hozir tayyor savollar beraman, ular javobingga moslashmaydi.'), log, box), h('div', { class: 'stack' }, card(h('h2', {}, 'Kichik tuzatish'), fixes), card(h('h2', {}, 'Suhbatdan keyin'), stats), state.user.ai && card(field('Darajang', level))))];
}

export async function partner([mode, id]) {
  if (state.user.age !== 'adult') return [head('Tirik sherik', 'Boshqa odam bilan ovozda suhbat.'), state.user.age ? h('section', { class: 'card stack', style: 'max-width:640px' }, h('p', {}, 'Bu bo‘lim faqat 18 yoshdan kattalar uchun: suhbatdoshlar bir-birini tanimaydi. Sen AI bilan suhbatda yoki sinfingda mashq qil.'), h('div', { class: 'row' }, h('a', { class: 'btn go', href: '#/talk' }, 'AI bilan suhbat'), h('a', { class: 'btn', href: '#/classes' }, 'Sinfim')))
    : askAge(() => dispatchEvent(new Event('hashchange')))];
  if (mode === 'room') return room(id);
  return [head('Tirik sherik', 'O‘zingdek o‘rganayotgan odam bilan ovozda gaplash.', h('a', { class: 'btn white', href: '#/talk' }, 'AI bilan suhbat')), await realPartner()];
}

async function realPartner() {
  const [p, topics] = await Promise.all([api('/partner/profile'), guide()]);
  const f = { gender: select([['', 'Tanlang'], ['male', 'Male'], ['female', 'Female']], p?.gender || ''), speak_with: select([['same', 'Same gender only'], ['anyone', 'Anyone']], p?.speak_with), level: select(LEVELS, p?.level || 'B1'), practise: select(PRACT, p?.practise), free: select(FREE, p?.free), about: h('input', { maxlength: 160, value: p?.about || '' }) };
  const visible = h('input', { type: 'checkbox', checked: p?.visible || false });
  const list = h('div', { class: 'stack' }), inbox = h('div', { class: 'stack' }), topic = select(topics.map(t => [t.id, t.title]));
  const q = { practise: select([['', 'Any practice'], ...PRACT]), free: select([['', 'Any time'], ...FREE]), level: select([['', 'Any level'], ...LEVELS]) }, online = h('input', { type: 'checkbox' });
  let ready = !!p;
  const load = async () => {
    if (!ready) return list.replaceChildren(muted('Sheriklarni ko‘rish uchun avval profilingni saqla.'));
    try {
      const rows = await api('/partner/list?' + new URLSearchParams({ practise: q.practise.value, free: q.free.value, level: q.level.value, online: online.checked }));
      list.replaceChildren(rows.length ? h('ul', { class: 'list' }, rows.map(r => h('li', { class: 'row between' }, h('div', { class: 'grow' }, h('p', {}, h('strong', {}, r.name), ' ', r.online && h('span', { class: 'small', style: 'color:var(--ok);font-weight:700' }, 'Online')), h('p', { class: 'small muted' }, `${r.level} · ${r.practise}${r.rated ? ` · Helpful & Polite: ${r.good}/${r.rated}` : ''}`), r.about && h('p', {}, r.about)),
        btn('Taklif yuborish', async e => { e.target.disabled = true; try { await api('/partner/invite', { to: r.id, topic: topic.value }); toast('Taklif yuborildi. Qabul qilinsa, “Suhbatlar”da ko‘rasan.'); poll(); } catch (x) { toast(x.message); e.target.disabled = false; } }))))
        : h('div', { class: 'stack' }, muted('Hozir mos sherik yo‘q.'), h('div', {}, h('a', { class: 'btn go', href: '#/talk' }, 'AI bilan gaplashish'))));
    } catch (e) { list.replaceChildren(muted(e.message)); }
  };
  let last = '';
  const act = (i, action, msg) => async () => { try { await api('/partner/invites/' + i.id, { action }); if (msg) toast(msg); poll(); } catch (e) { toast(e.message); } };
  const TXT = { pending: 'Javob kutilmoqda', declined: 'Rad etildi', closed: 'Yopilgan', spoke: 'We spoke' };
  const poll = async () => {
    const rows = await api('/partner/invites').catch(() => null);
    if (!rows || JSON.stringify(rows) === last) return;
    last = JSON.stringify(rows);
    inbox.replaceChildren(rows.length ? h('ul', { class: 'list' }, rows.slice(0, 8).map(i => h('li', { class: 'stack tight' }, h('div', {}, h('strong', {}, i.name), h('span', { class: 'muted' }, ' · ' + (topics.find(t => t.id === i.topic)?.title || i.topic))), h('div', { class: 'row' }, i.status === 'pending' && i.incoming ? [btn('Qabul qilish', act(i, 'accept'), 'go'), btn('Rad etish', act(i, 'decline'))] : i.status === 'accepted' ? h('a', { class: 'btn go', href: '#/partner/room/' + i.id }, 'Suhbatga kirish') : h('strong', { class: 'small' }, TXT[i.status]))))) : muted('Takliflar shu yerda ko‘rinadi.'));
  };
  [...Object.values(q), online].forEach(x => x.addEventListener('change', load));
  const iv = setInterval(poll, 5000); onLeave(() => clearInterval(iv));
  await Promise.all([load(), poll()]);
  const form = h('form', { class: 'stack', onsubmit: async e => {
    e.preventDefault();
    if (!f.gender.value) return toast('“I am” maydonini tanla.');
    try { await api('/partner/profile', { ...Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x.value])), visible: visible.checked }); ready = true; toast('Profil saqlandi.'); load(); } catch (x) { toast(x.message); }
  } }, field('I am', f.gender), field('I will speak with', f.speak_with), field('My level', f.level), field('I want to practise', f.practise), field('I am usually free', f.free), field('One line about you', f.about), h('label', { class: 'row small' }, visible, 'Show me to other students'), h('button', { class: 'btn go' }, 'Profilni saqlash'));
  return h('div', { class: 'split' }, h('div', { class: 'stack' }, card(h('h2', {}, 'Suhbatlar'), inbox), card(h('h2', {}, 'Sheriklar'), h('div', { class: 'cols', style: 'grid-template-columns:repeat(auto-fit,minmax(140px,1fr))' }, Object.values(q)), h('label', { class: 'row small' }, online, 'Online now'), field('Suhbat mavzusi', topic), list), rules()), card(h('h2', {}, 'Profilim'), form));
}
const rules = () => card(h('h2', {}, 'House rules'), h('ul', {}, ['Faqat inglizcha gapir va sherigingga ham vaqt ber.', 'Telefon raqami, manzil yoki ijtimoiy tarmoq profilini so‘rama va berma.', 'Noqulay bo‘lsa, suhbatdan chiq va Report bos. Bu odam senga boshqa ko‘rinmaydi.'].map(t => h('li', {}, t))));

async function room(id) {
  const [invites, topics] = await Promise.all([api('/partner/invites'), guide()]), inv = invites.find(i => i.id === id);
  if (!inv || !['accepted', 'spoke'].includes(inv.status)) return [head('Suhbat topilmadi'), h('div', {}, h('a', { class: 'btn', href: '#/partner' }, 'Ortga'))];
  const t = topics.find(x => x.id === inv.topic) || topics[0], status = h('p', { role: 'status' }, 'Mikrofon yoqilgach, sheriging bilan ulanasan.'), audio = h('audio', { autoplay: true, hidden: true }), after = h('div', { class: 'stack' });
  let ws, pc, stream, closed = false;
  const drop = () => { pc?.close(); pc = null; audio.srcObject = null; };
  const hang = () => { closed = true; ws?.close(); drop(); stream?.getTracks().forEach(x => x.stop()); };
  onLeave(hang);
  const iceServers = await api('/partner/ice');
  const peer = () => {
    drop();
    pc = new RTCPeerConnection({ iceServers });
    stream.getTracks().forEach(x => pc.addTrack(x, stream));
    pc.onicecandidate = e => e.candidate && ws.send(JSON.stringify({ type: 'ice', c: e.candidate }));
    pc.ontrack = e => { audio.srcObject = e.streams[0]; };
    const me = pc;
    pc.onconnectionstatechange = () => { if (me !== pc) return; if (me.connectionState === 'connected') status.textContent = `${inv.name} bilan ulanding. Gapir!`; if (me.connectionState === 'failed') status.textContent = 'Ulanib bo‘lmadi. Internetni tekshirib, qayta kir.'; };
    return pc;
  };
  const start = btn('Suhbatni boshlash', async () => {
    start.disabled = true;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { start.disabled = false; return toast('Mikrofonga ruxsat ber.'); }
    if (closed) return stream.getTracks().forEach(x => x.stop());
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/room/${id}`);
    let held = [], chain = Promise.resolve();
    const send = m => ws.send(JSON.stringify(m)), flush = async () => { for (const c of held.splice(0)) await pc.addIceCandidate(c); };
    const handle = async m => {
      if (m.type === 'joined') { const p = peer(); await p.setLocalDescription(await p.createOffer()); send({ type: 'offer', d: p.localDescription }); }
      else if (m.type === 'offer') { held = []; const p = peer(); await p.setRemoteDescription(m.d); await flush(); await p.setLocalDescription(await p.createAnswer()); send({ type: 'answer', d: p.localDescription }); }
      else if (m.type === 'answer') { await pc?.setRemoteDescription(m.d); await flush(); }
      else if (m.type === 'ice') { pc?.remoteDescription ? await pc.addIceCandidate(m.c) : held.push(m.c); }
      else if (m.type === 'left') { drop(); status.textContent = 'Sherik chiqib ketdi.'; }
    };
    ws.onopen = () => { status.textContent = 'Sherik kutilmoqda…'; stop.hidden = false; start.hidden = true; };
    ws.onmessage = e => { chain = chain.then(() => handle(JSON.parse(e.data))).catch(x => { console.error(x); status.textContent = 'Ulanishda xatolik. Qayta kir.'; }); };
    ws.onclose = () => { if (!closed) { drop(); stream.getTracks().forEach(x => x.stop()); status.textContent = 'Aloqa uzildi.'; start.hidden = false; start.disabled = false; stop.hidden = true; } };
  }, 'go');
  const say = (action, msg) => btn({ spoke: 'We spoke', good: 'Helpful & Polite', bad: 'Foydali bo‘lmadi' }[action], async e => { try { await api('/partner/invites/' + id, { action }); toast(msg); e.target.disabled = true; } catch (x) { toast(x.message); } });
  const reason = h('input', { maxlength: 500, 'aria-label': 'Shikoyat sababi', placeholder: 'Nima bo‘ldi?' });
  const stop = btn('Tugatish', () => { hang(); stop.hidden = true; status.textContent = 'Suhbat tugadi.'; after.replaceChildren(card(h('h2', {}, 'Suhbat qanday o‘tdi?'), h('div', { class: 'row' }, say('spoke', 'Suhbat qayd etildi.'), say('good', 'Rahmat, baho saqlandi.'), say('bad', 'Baho saqlandi.')))); }, 'ink', { hidden: true });
  return [head(`${inv.name} bilan suhbat`, 'Audio brauzerlar orasida to‘g‘ridan-to‘g‘ri uzatiladi va yozib olinmaydi.'), h('div', { class: 'split' }, h('div', { class: 'stack' }, card(status, audio, h('div', { class: 'row' }, start, stop)), after, promptCard(t)),
    h('div', { class: 'stack' }, rules(), card(h('h2', {}, 'Report'), reason, btn('Shikoyat qilish', async () => { try { await api('/partner/invites/' + id, { action: 'report', reason: reason.value }); hang(); toast('Shikoyat mentorga yuborildi.'); location.hash = '#/partner'; } catch (e) { toast(e.message); } }))))];
}

