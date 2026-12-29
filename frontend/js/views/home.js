import { h, api, btn, link, card, muted, head, field, select, bar, toast, state, icon, content, uz, pair, curTrack, forTrack } from '../core.js';
import { wave } from '../speech.js';
import { planCard } from './plan.js';
import { shareCard } from './share.js';
import { askAge, AGES } from './kids.js';

const WEEK = { video: 'video dars', topic: 'mavzu', shadowing: 'shadowing' };
const TILES = [['topics', 'grid', 'Mavzular', 'Savolga javob ber, o‘rgan, qayta javob ber'], ['talk', 'chat', 'AI bilan suhbat', 'Istalgan mavzuda erkin gap'], ['play', 'bolt', 'Rol va tez aytish', 'Detektiv bo‘l, do‘stingni bellashuvga chaqir'], ['structures', 'copy', 'Structures va Chunks', 'Tabiiy gap qoliplari'], ['grammar', 'lines', 'Grammar', 'Gapirish uchun grammatika'], ['shadowing', 'wave', 'Shadowing', 'Native ortidan takrorla'], ['vocab', 'book', 'Vocabulary', 'So‘zni gapda ishlat'], ['plan', 'flag', 'Imtihon rejasi', 'Sanagacha har kunga uch vazifa'], ['classes', 'users', 'Sinf va liga', 'Do‘stlar bilan birga mashq'], ['mind', 'heart', 'Ishonch', 'Hayajon, energiya, diqqat'], ['growth', 'chart', 'O‘sishim va mentor', 'O‘zingdagi farqni eshit'], ['videos', 'video', 'Video darslar', 'Professorlardan qisqa darslar']];

async function todayTopic(p) {
  const kind = curTrack(), list = await content({ ielts: 'part1', general: 'general', multilevel: 'multilevel', public: 'public' }[kind]);
  const seen = x => kind === 'ielts' ? p.latest.speaking?.['part1:' + x.id] : kind === 'multilevel' ? p.latest.speaking?.['multilevel:' + x.id] : kind === 'public' ? p.latest.public?.[x.id] : (p.general_steps[x.id] || []).length >= 8;
  const t = list.find(x => !seen(x)) || list[0];
  return [uz(t), { ielts: '#/start/part1/', general: '#/general/', multilevel: '#/start/multilevel/', public: '#/public/' }[kind] + t.id];
}
export async function home() {
  const [p, msgs, vids, q, exam] = await Promise.all([api('/progress'), api('/messages'), content('videos'), api('/daily'), api('/plan')]), g = p.game, [topic, href] = await todayTopic(p);
  const note = msgs.find(m => m.from_mentor), done = p.week.reduce((s, w) => s + w.done, 0), goal = p.week.reduce((s, w) => s + w.goal, 0);
  const today = new Date().toDateString(), watched = Object.values(p.latest.video || {}).some(v => new Date(v.ts * 1000).toDateString() === today), next = forTrack(vids).find(v => !p.latest.video?.[v.id]);
  return [!state.user.age && askAge(() => dispatchEvent(new Event('hashchange'))), head(`Salom, ${state.user.name.split(' ')[0]}`, 'Bugungi reja: ozroq o‘rganamiz, ko‘proq gapiramiz.'),
    h('div', { class: 'split', style: 'align-items:stretch' },
      h('section', { class: 'card dark big stack' }, h('div', { class: 'stack tight' }, muted('Bugungi mavzu'), h('div', { class: 'display' }, topic)),
        h('div', { class: 'ratio' }, h('div', {}, h('i', {}), h('strong', {}, '20% o‘rganish'), h('p', { class: 'small muted' }, 'Dars, 5 daqiqa')), h('div', {}, h('i', {}), h('strong', {}, '80% mashq'), h('p', { class: 'small muted' }, 'Savol-javob va shadowing, 20 daqiqa'))),
        h('div', {}, link(watched ? 'Mavzuni boshlash' : 'Bugungi rejani boshlash', watched || !next ? href : '#/videos/' + next.id, 'go'))),
      card(h('h2', {}, 'Mentorim'), h('p', {}, note ? `${note.author}: “${note.text}”` : 'Mentoring hali yozmagan. Savoling bo‘lsa, o‘zing birinchi yoz.'), h('div', { class: 'stack mid', style: 'border-top:1px solid var(--line);padding-top:14px' }, h('div', { class: 'row between' }, 'Bu haftaki reja', h('strong', {}, `${done} / ${goal}`)), bar(done / goal * 100)), h('div', { class: 'stack mid' }, h('div', { class: 'row between' }, `${g.level}-daraja: ${g.title}`, h('strong', {}, `${g.xp} / ${g.next} XP`)), bar((g.xp - g.from) / (g.next - g.from) * 100)))),
    planCard(exam, p),
    h('a', { class: 'card daily', href: '#/daily' }, h('span', { class: 'star' }, icon('star')), h('div', { class: 'grow' }, h('p', { class: 'small' }, g.daily_done ? 'Kunlik savol · bugun javob berding' : 'Kunlik savol · 30 XP'), h('h3', {}, q.title), h('p', { class: 'small' }, uz(q))), h('span', { class: 'btn ' + (g.daily_done ? 'white' : 'ink') }, g.daily_done ? 'Yana javob berish' : 'Javob berish')),
    h('div', { class: 'cols tiles' }, TILES.map(([p2, ic, t, d]) => h('a', { class: 'card tile', href: '#/' + p2 }, h('span', {}, icon(ic)), h('div', {}, h('strong', {}, t), h('p', { class: 'small muted' }, d)))))];
}

const LINKS = [['', 'Havolasiz'], ['#/videos', 'Video darslar'], ['#/topics/part1', 'Part 1'], ['#/topics/part2', 'Part 2'], ['#/topics/part3', 'Part 3'], ['#/topics/mock', 'To‘liq imtihon'], ['#/talk', 'AI bilan suhbat'], ['#/structures', 'Structures va Chunks'], ['#/grammar', 'Grammar'], ['#/shadowing', 'Shadowing'], ['#/vocab', 'Vocabulary']];
const thread = list => list.length ? h('div', { class: 'stack mid' }, list.slice(0, 12).reverse().map(m => h('div', { class: 'msg small' + (m.from_mentor ? '' : ' me-m') }, h('strong', {}, m.author + ': '), m.text))) : muted('Hali xabar yo‘q.');
const change = (c, one, two) => !c ? '–' : c.count < 2 || c.first === c.last ? one(c.last) : two(c.first, c.last);

export function account() {
  const old = h('input', { type: 'password', required: true, autocomplete: 'current-password' }), next = h('input', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' });
  const pass = h('input', { type: 'password', required: true, autocomplete: 'current-password' }), kill = h('button', { class: 'btn ink' }, 'Hisobni o‘chirish');
  return [head('Hisobim', state.user.email), state.user.age ? h('p', {}, 'Yosh guruhi: ', h('strong', {}, AGES.find(a => a[0] === state.user.age)[1])) : askAge(() => dispatchEvent(new Event('hashchange'))), h('div', { class: 'cols' }, h('form', { class: 'card stack', onsubmit: async e => {
    e.preventDefault();
    try { await api('/auth/password', { old: old.value, new: next.value }); old.value = next.value = ''; toast('Parol almashtirildi.'); } catch (x) { toast(x.message); }
  } }, h('h2', {}, 'Parolni almashtirish'), field('Hozirgi parol', old), field('Yangi parol (kamida 8 belgi)', next), h('div', {}, h('button', { class: 'btn go' }, 'Saqlash'))),
  state.user.role !== 'admin' && h('form', { class: 'card stack', onsubmit: async e => {
    e.preventDefault();
    if (!kill.dataset.sure) { kill.dataset.sure = 1; kill.textContent = 'Ha, butunlay o‘chirilsin'; return; }
    try { await api('/auth/delete', { password: pass.value }); state.user = null; location.hash = '#/home'; dispatchEvent(new Event('hashchange')); toast('Hisob va ma’lumotlaring o‘chirildi.'); } catch (x) { toast(x.message); }
  } }, h('h2', {}, 'Hisobni o‘chirish'), muted('Natijalar, xabarlar, ovoz yozuvlari va sen ochgan sinflar ham o‘chadi. Qaytarib bo‘lmaydi.'), field('Parolni yozib tasdiqla', pass), h('div', {}, kill))), h('p', {}, h('a', { href: '#/parents' }, 'Ota-onalar uchun: qaysi ma’lumotlar saqlanadi'))];
}

export async function growth() {
  if (state.user.role !== 'student') return mentorPanel();
  const [p, rec, msgs, tasks] = await Promise.all([api('/progress'), api('/recordings'), api('/messages'), api('/tasks')]);
  const player = h('audio', { hidden: true }), young = state.user.age === 'teen';
  const voice = (which, dark) => { const r = rec[which]; return h('section', { class: 'card stack voice' + (dark ? ' dark' : '') }, h('h3', {}, r ? (dark && r.day === 1 ? 'Oxirgi javob' : `${r.day}-kun`) : dark ? 'Keyingi javob' : '1-kun'), r ? wave(r.peaks.map(x => Math.max(12, x * 100)), dark) : muted(dark ? 'Ikkinchi mavzudan keyin yangi ovozing shu yerda chiqadi.' : 'Birinchi mavzuga javob bersang, ovozing shu yerda saqlanadi.'), h('div', {}, r ? btn('Eshitish', () => { player.src = `/api/recordings/${which}/audio`; player.play().catch(() => toast('Yozuvni ijro etib bo‘lmadi.')); }, dark ? 'go' : '') : link('Javob berish', '#/topics', dark ? 'go' : ''))); };
  const badges = p.game.badges, have = badges.filter(b => b.have).length;
  const total = p.learn_seconds + p.practice_seconds, learn = total ? Math.round(p.learn_seconds / total * 100) : 0;
  const box = h('div', { class: 'stack' }), note = msgs.find(m => m.from_mentor);
  const draw = list => { const t = h('textarea', { maxlength: 1000, 'aria-label': 'Mentorga savol' }); box.replaceChildren(thread(list), t, h('div', {}, btn('Yuborish', async () => { if (!t.value.trim()) return toast('Avval savolingni yoz.'); try { draw(await api('/messages', { text: t.value })); toast('Mentoringga yuborildi.'); } catch (e) { toast(e.message); } }, 'ink'))); };
  const open = tasks.filter(t => !t.done).concat(tasks.filter(t => t.done).slice(0, 3));
  const wipe = btn('Yozuvlarimni o‘chirish', async () => { if (wipe.textContent !== 'Rostdan o‘chirilsinmi?') return void (wipe.textContent = 'Rostdan o‘chirilsinmi?'); try { await api('/recordings/delete', {}); toast('Yozuvlar o‘chirildi.'); dispatchEvent(new Event('hashchange')); } catch (e) { toast(e.message); } }, 'white');
  return [head('O‘sishim va mentor', young ? 'Har mashqdan keyin natijang shu yerda o‘zgaradi.' : 'Raqamni emas, avval o‘z ovozingdagi farqni eshit.'), player, h('div', { class: 'split' },
    h('div', { class: 'stack' }, !young && h('div', { class: 'two' }, voice('first'), voice('latest', true)),
      card(h('h2', {}, 'Natijalar'), h('ul', { class: 'list' }, pair('Taxminiy ball', change(p.band, a => a, (a, b) => `${a} dan ${b} ga`)), pair('Uzun pauzalar', change(p.pauses, a => `${a} ta`, (a, b) => `${a} tadan ${b} taga`)), pair('O‘ziga ishonch', change(p.confidence, a => `${a} / 5`, (a, b) => `${a} dan ${b} ga`)), pair('O‘rganish va mashq', total ? `${learn}% va ${100 - learn}%` : '–'), pair('Gapirgan vaqting', `${Math.round(p.speaking_seconds / 60)} daqiqa`)),
        !state.user.ai && h('p', { class: 'small muted' }, 'Ball AI ulangandan keyin chiqadi.')),
      card(h('div', { class: 'row between' }, h('h2', {}, 'Nishonlar'), h('strong', {}, `${have} / ${badges.length}`)), h('div', { class: 'badges' }, badges.map(b => h('div', { class: 'badge' + (b.have ? ' on' : '') }, h('span', { class: 'star' }, icon('star')), h('div', { class: 'grow' }, h('strong', {}, b.title), h('p', { class: 'small muted' }, b.how), b.have ? h('p', { class: 'small', style: 'font-weight:600' }, 'Olindi') : [h('p', { class: 'small muted' }, `${b.now} / ${b.goal}`), bar(b.now / b.goal * 100)]))))),
      shareCard(p, young ? {} : rec),
      h('div', { class: 'row small muted' }, h('span', { class: 'grow' }, young ? '18 yoshgacha bo‘lganlarning ovozi serverda saqlanmaydi.' : 'Faqat birinchi va oxirgi javobing saqlanadi. Ularni sen va mentoring eshita olasiz.'), rec.first && wipe)),
    h('div', { class: 'stack' }, card(h('h2', {}, note ? `Mentorim: ${note.author}` : 'Mentorim'), h('p', {}, note ? `“${note.text}”` : 'Mentoring hali yozmagan.'), box, h('div', {}, btn('Savol yozish', e => { e.target.remove(); draw(msgs); box.querySelector('textarea').focus(); }, 'ink'))),
      card(h('h2', {}, 'Bu haftaki vazifalar'), h('ul', { class: 'list' }, p.week.map(w => pair(`${w.goal} ta ${WEEK[w.kind]}`, w.done >= w.goal ? 'Bajarildi' : `${w.done} / ${w.goal}`)))),
      open.length ? card(h('h2', {}, 'Mentor topshiriqlari'), h('ul', { class: 'list' }, open.map(t => h('li', { class: 'stack mid' }, h('div', {}, h('strong', {}, t.title), t.due && h('p', { class: 'small muted' }, 'Muddat: ' + t.due)), h('div', { class: 'row' }, t.link && link('Ochish', t.link), t.done ? h('strong', { class: 'small' }, 'Bajarildi') : btn('Bajardim', async e => { try { await api(`/tasks/${t.id}/done`, {}); e.target.replaceWith(h('strong', { class: 'small' }, 'Bajarildi')); } catch (x) { toast(x.message); } })))))) : ''))];
}

async function mentorPanel() {
  const [students, reports] = await Promise.all([api('/mentor/students'), api('/mentor/reports')]);
  if (!students.length) return [head('O‘quvchilarim'), card(muted('Hali o‘quvchi ro‘yxatdan o‘tmagan.'))];
  const player = h('audio', { controls: true, hidden: true }), detail = h('div', { class: 'stack' });
  const show = async s => {
    try {
      const msgs = await api('/mentor/messages/' + s.id), text = h('textarea', { maxlength: 1000, 'aria-label': 'Xabar' }), title = h('input', { required: true, maxlength: 200 }), where = select(LINKS), due = h('input', { type: 'date' }), log = h('div', {}, thread(msgs));
      const pw = h('div', { class: 'stack mid' }), reset = btn('Vaqtinchalik parol berish', async () => {
        if (!reset.dataset.sure) { reset.dataset.sure = 1; reset.textContent = 'Eski parol bekor bo‘ladi. Davom etilsinmi?'; return; }
        try { const r = await api(`/mentor/students/${s.id}/password`, {}); pw.replaceChildren(h('p', {}, 'Yangi parol: ', h('strong', {}, r.password)), muted('Uni o‘quvchiga shaxsan ayt. Bu sahifadan chiqsang, qayta ko‘rinmaydi.')); } catch (e) { toast(e.message); }
      });
      pw.append(reset);
      detail.replaceChildren(card(h('div', { class: 'stack tight' }, h('h2', {}, s.name), h('p', { class: 'small muted' }, s.email)), s.recording && h('div', { class: 'row' }, [['first', 'Birinchi javobi'], ['latest', 'Oxirgi javobi']].map(([w, l]) => btn(l, () => { player.hidden = false; player.src = `/api/mentor/recordings/${s.id}/${w}`; player.play().catch(() => toast('Bu yozuv hali yo‘q.')); }))), player, log, text,  h('div', {}, btn('Xabar yuborish', async () => { if (!text.value.trim()) return toast('Avval xabar yoz.'); try { log.replaceChildren(thread(await api('/mentor/messages/' + s.id, { text: text.value }))); text.value = ''; } catch (e) { toast(e.message); } }, 'go'))),
        card(h('h2', {}, 'Parolini unutdimi?'), pw),
        card(h('h2', {}, 'Topshiriq berish'), h('form', { class: 'stack mid', onsubmit: async e => { e.preventDefault(); try { await api('/mentor/tasks', { user_id: s.id, title: title.value, link: where.value, due: due.value }); toast('Topshiriq yuborildi.'); title.value = ''; } catch (x) { toast(x.message); } } }, field('Topshiriq', title), field('Bo‘lim', where), field('Muddat', due), h('button', { class: 'btn ink' }, 'Topshirish'))));
    } catch (e) { toast(e.message); }
  };
  await show(students[0]);
  return [head('O‘quvchilarim', 'Ovozini eshit, xabar yoz, topshiriq ber.'), h('div', { class: 'split', style: 'grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))' },
    h('div', { class: 'stack' }, card(h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['O‘quvchi', '', 'Kun', 'Daqiqa', 'So‘z', 'Video', 'Topshiriq'].map(t => h('th', {}, t))), students.map(s => h('tr', {}, h('td', {}, btn(s.name, () => show(s))), h('td', {}, s.question ? h('strong', {}, 'Savol bor') : ''), [s.streak, s.minutes, s.words, s.videos, `${s.tasks_done}/${s.tasks}`].map(t => h('td', {}, t))))))),
      card(h('h2', {}, 'Sheriklar ustidan shikoyatlar'), reports.length ? h('ul', { class: 'list' }, reports.map(r => h('li', {}, h('strong', {}, `${r.reporter} → ${r.reported} (${r.reported_email})`), muted(r.reason || 'Sabab yozilmagan')))) : muted('Shikoyat yo‘q.'))), detail)];
}
