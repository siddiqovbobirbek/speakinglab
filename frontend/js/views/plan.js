// The exam plan: a date goes in, three short tasks a day come out. Ticks come from the practice history, never from the learner.
import { h, api, btn, link, card, muted, head, field, select, toast } from '../core.js';

const NAMES = { ielts: 'IELTS', multilevel: 'Multilevel' };
const TARGETS = { ielts: ['5.0', '5.5', '6.0', '6.5', '7.0', '7.5', '8.0', '8.5', '9.0'], multilevel: ['B1', 'B2', 'C1'] };
const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const daysLeft = day => Math.round((parse(day) - midnight(new Date())) / 864e5);
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const TASK = { // title, address, event kind, start of its ref
  daily: ['Kunlik savol', '#/daily', 'daily', ''], part1: ['Part 1: bitta mavzu', '#/topics/part1', 'speaking', 'part1:'], part2: ['Part 2: bitta kartochka', '#/topics/part2', 'speaking', 'part2:'], part3: ['Part 3: bitta mavzu', '#/topics/part3', 'speaking', 'part3:'],
  mock: ['To‘liq imtihon', '#/topics/mock', 'speaking', 'mock'], multi: ['Multilevel: bitta to‘plam', '#/topics', 'speaking', 'multilevel:'], structure: ['Bitta struktura', '#/structures', 'structure', ''], grammar: ['Grammar: bitta mashq', '#/grammar', 'grammar', ''],
  shadowing: ['Shadowing: bitta matn', '#/shadowing', 'shadowing', ''], vocab: ['So‘zlarni gapda ishlatish', '#/vocab', 'vocab', ''], calm: ['Nafas mashqi', '#/mind', 'mindset', ''],
};
export const phase = left => left > 28 ? ['Poydevor', 'So‘z, struktura va oson mavzular'] : left > 7 ? ['Kuchaytirish', 'Uzun javoblar va haftada bir to‘liq imtihon'] : left > 0 ? ['Yakuniy hafta', 'Yangi narsa kam, takror va xotirjamlik ko‘p'] : ['Imtihon kuni', 'Bugun o‘rganma, faqat ovozingni qizdir'];
export function tasksFor(kind, left) { // left also picks the rotation, so each day differs from the day before
  const turn = (...a) => a[left % a.length], ielts = kind === 'ielts';
  if (left <= 0) return ['calm', 'daily'];
  if (left <= 7) return [turn(ielts ? 'part1' : 'daily', ielts ? 'mock' : 'multi'), 'shadowing', 'calm'];
  if (left <= 28) return [ielts ? (left % 7 === 0 ? 'mock' : turn('part2', 'part3')) : 'multi', turn('structure', 'shadowing', 'grammar'), 'vocab'];
  return ['daily', ielts ? turn('part1', 'part2') : 'multi', turn('structure', 'grammar', 'shadowing', 'vocab')];
}
const doneToday = (p, k) => Object.entries(p.latest[TASK[k][2]] || {}).some(([ref, v]) => ref.startsWith(TASK[k][3]) && new Date(v.ts * 1000).toDateString() === new Date().toDateString());
const when = left => left > 0 ? `${left} kun qoldi` : 'Imtihon bugun. Omad!';
const today = (g, p) => h('ul', { class: 'list' }, tasksFor(g.track, daysLeft(g.day)).map(k => h('li', { class: 'row between' }, h('strong', {}, TASK[k][0]), doneToday(p, k) ? h('strong', { class: 'small done' }, 'Bajarildi') : link('Boshlash', TASK[k][1]))));
export const planCard = (g, p) => g && daysLeft(g.day) >= 0 && card(h('div', { class: 'row between' }, h('h2', {}, `${NAMES[g.track]}: ${when(daysLeft(g.day))}`), link('Reja', '#/plan')), today(g, p));

function form(g, done) {
  const now = new Date(), day = h('input', { type: 'date', required: true, min: iso(now), max: iso(new Date(now.getFullYear() + 2, now.getMonth(), now.getDate() - 1)), value: g?.day || '' }), kind = select(Object.entries(NAMES), g?.track), box = h('div', {});
  let target;
  const fill = v => { target = select(TARGETS[kind.value].map(x => [x, x]), v); box.replaceChildren(field('Maqsad', target)); };
  kind.addEventListener('change', () => fill(kind.value === 'ielts' ? '6.5' : 'B2'));
  fill(g?.target || '6.5');
  return h('form', { class: 'card stack', onsubmit: async e => { e.preventDefault(); try { await api('/plan', { track: kind.value, day: day.value, target: target.value }); toast('Reja tayyor.'); done(); } catch (x) { toast(x.message); } } },
    h('h2', {}, g ? 'Rejani o‘zgartirish' : 'Imtihoning qachon?'), field('Imtihon', kind), field('Sana', day), box, h('div', { class: 'row' }, h('button', { class: 'btn go' }, g ? 'Saqlash' : 'Reja tuzish'), g && btn('Rejani o‘chirish', async () => { try { await api('/plan/delete', {}); done(); } catch (x) { toast(x.message); } }, 'white')));
}

export async function plan() {
  const [g, p] = await Promise.all([api('/plan'), api('/progress')]), again = () => dispatchEvent(new Event('hashchange')), left = g ? daysLeft(g.day) : 0;
  if (!g || left < 0) return [head('Imtihon rejasi', g ? 'Imtihon o‘tdi. Yangi sana bo‘lsa, yangi reja tuzamiz.' : 'Sanani ayt, har kunga uchta qisqa vazifa tuzaman.'), h('div', { class: 'cols' }, form(null, again), card(h('h2', {}, 'Reja qanday ishlaydi'), h('ul', { class: 'stack mid' }, [60, 20, 5].map(n => h('li', {}, h('strong', {}, phase(n)[0] + ': '), phase(n)[1] + '.'))), muted('Bajarganing o‘zi belgilanadi. Reja tayyorlanishga yordam beradi, ballni kafolatlamaydi.')))];
  const [name, about] = phase(left), week = Array.from({ length: Math.min(6, left) }, (_, i) => i + 1);
  return [head('Imtihon rejasi', `${NAMES[g.track]} · maqsad ${g.target}`), h('div', { class: 'split' }, h('div', { class: 'stack' }, h('section', { class: 'card dark big stack tight' }, h('div', { class: 'display' }, when(left)), h('p', {}, h('strong', {}, name + ': '), about)), card(h('h2', {}, 'Bugun'), today(g, p)),
    week.length ? card(h('h2', {}, 'Keyingi kunlar'), h('ul', { class: 'list' }, week.map(i => { const d = midnight(new Date()); d.setDate(d.getDate() + i); return h('li', {}, h('strong', {}, `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`), h('p', { class: 'small muted' }, tasksFor(g.track, left - i).map(k => TASK[k][0]).join(' · '))); }))) : ''), form(g, again))];
}
