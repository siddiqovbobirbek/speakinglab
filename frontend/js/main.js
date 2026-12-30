import { h, btn, link, icon, api, state, leave, toast, field, store, track, TRACKS, curTrack } from './core.js';
import { hush } from './speech.js';
import * as home from './views/home.js';
import * as topics from './views/topics.js';
import * as general from './views/general.js';
import { videos } from './views/videos.js';
import * as drills from './views/drills.js';
import { vocab } from './views/vocab.js';
import { talk, partner } from './views/partner.js';
import { mind } from './views/mind.js';
import { admin } from './views/admin.js';
import { classes, join } from './views/classes.js';
import { daily, trial, guest } from './views/daily.js';
import { play, twister, duel, role } from './views/play.js';
import { plan } from './views/plan.js';
import { kids, parents, ageFields } from './views/kids.js';

export const NAV = [
  [null, [['home', 'Bosh sahifa', 'home'], ['daily', 'Kunlik savol', 'star'], ['kids', 'Bolalar', 'smile']]],
  ['20% o‘rganish', [['videos', 'Video darslar', 'video']]],
  ['80% mashq', [['topics', 'Mavzular', 'grid'], ['talk', 'AI bilan suhbat', 'chat'], ['play', 'Rol va tez aytish', 'bolt'], ['structures', 'Structures va Chunks', 'copy'], ['grammar', 'Grammar', 'lines'], ['shadowing', 'Shadowing', 'wave'], ['vocab', 'Vocabulary', 'book']]],
  ['Holat va natija', [['plan', 'Imtihon rejasi', 'flag'], ['classes', 'Sinf va liga', 'users'], ['mind', 'Ishonch', 'heart'], ['growth', 'O‘sishim va mentor', 'chart']]],
];
// A child's account has its own short menu, and every other address opens the games.
const KID_NAV = [[null, [['kids', 'O‘yinlar', 'smile'], ['classes', 'Sinf va liga', 'users'], ['account', 'Hisobim', 'user']]]], KID_VIEWS = new Set(['kids', 'classes', 'join', 'account', 'parents']);
const ADMIN = ['Sayt', [['admin', 'Boshqaruv', 'shield']]];
const VIEWS = { play, twister, duel, role, plan, admin, kids, parents, classes, join, daily, try: daily, home: home.home, growth: home.growth, account: home.account, videos, topics: topics.topics, start: topics.start, prepare: topics.prepare, general: general.general, public: general.publicTask,
  talk, partner, structures: drills.structures, grammar: drills.grammar, shadowing: drills.shadowing, vocab, mind };
const SECTION = { start: 'topics', prepare: 'topics', general: 'topics', public: 'topics', partner: 'talk', try: 'daily', join: 'classes', twister: 'play', duel: 'play', role: 'play' };
// Addresses from the first version of the site, still used by tasks mentors have already assigned.
const OLD = { 'exam/part1': 'topics/part1', 'exam/part2': 'topics/part2', 'exam/simulation': 'topics/mock', 'exam/multilevel': 'topics', progress: 'growth', support: 'growth' };

// What a visitor reads under the sign-up form.
const ABOUT = [['Kunlik savol', 'Har kuni bitta qiziq savol. Bir daqiqa gapirasan, tezliging va pauzalaringni ko‘rasan.'], ['Imtihonga tayyorgarlik', 'IELTS va Multilevel mavzulari, so‘zlar, namuna javoblar va sanagacha kunlik reja.'], ['Rol va tez aytish', 'Detektiv yoki bloger bo‘lib gapir, do‘stingni tez aytish bellashuviga chaqir.'],
  ['Bolalar uchun', '12 yosh va undan kichiklarga alohida o‘yinlar. Bolaning ovozi qurilmadan chiqmaydi.'], ['Ustozlar uchun', 'Sinf och, havolani yubor va kim muntazam mashq qilayotganini ko‘r.'], ['Bepul', 'Sinab ko‘rish uchun hisob ham shart emas. Kerakli narsa: mikrofon va Chrome yoki Edge.']];
// The browser offers installation once; the menu keeps the offer.
let installer = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e; });
addEventListener('appinstalled', () => { installer = null; });
const app = document.getElementById('app');
let turn = 0, streak = null, game = null;

function auth(mode = 'login') {
  const name = h('input', { autocomplete: 'name', maxlength: 60 }), email = h('input', { type: 'email', required: true, autocomplete: 'email' }), pw = h('input', { type: 'password', required: true, minlength: 8 });
  const nameF = field('Isming', name), who = ageFields(), ageF = h('div', { class: 'stack' }, who.nodes), err = h('p', { class: 'note bad', hidden: true, role: 'alert' }), title = h('h3', {}), invited = h('p', { class: 'note', hidden: true }), send = h('button', { class: 'btn go' }), swap = btn('', () => { mode = mode === 'login' ? 'register' : 'login'; paint(); }, 'white');
  const paint = () => {
    const reg = mode === 'register';
    nameF.hidden = ageF.hidden = !reg; name.required = who.age.required = reg; err.hidden = true;
    pw.autocomplete = reg ? 'new-password' : 'current-password';
    title.textContent = reg ? 'Ro‘yxatdan o‘tish' : 'Kirish';
    send.textContent = reg ? 'Hisob ochish' : 'Kirish';
    swap.textContent = reg ? 'Hisobim bor' : 'Yangi hisob ochish';
  };
  const forgot = h('p', { class: 'small muted' }, 'Parolingni unutdingmi? Mentoringdan vaqtinchalik parol so‘ra.');
  paint();
  const code = location.hash.match(/^#\/join\/([\w-]{4,20})$/)?.[1];
  if (code) api('/classes/code/' + code).then(c => { invited.textContent = `${c.teacher} seni “${c.name}” sinfiga taklif qildi. Avval hisob och yoki kir.`; invited.hidden = false; }).catch(() => {});
  const fight = location.hash.match(/^#\/duel\/([\w-]{6,20})$/)?.[1];
  if (fight) api(`/duels/${fight}/preview`).then(d => { invited.textContent = `${d.by} seni tez aytish bellashuviga chaqirdi. Natijasi: ${d.score}%. Avval hisob och yoki kir.`; invited.hidden = false; }).catch(() => {});
  app.replaceChildren(h('main', {}, h('div', { class: 'auth' },
    h('section', { class: 'pitch' }, h('div', { class: 'logo' }, 'Speaking Lab'), h('div', {}, h('h1', {}, 'Ozroq o‘rgan, ko‘proq gapir'), h('p', {}, 'IELTS, Multilevel, kundalik suhbat va sahna nutqi uchun ovozli mashq.'), h('div', { class: 'row', style: 'margin-top:24px' }, link('Ro‘yxatdan o‘tmasdan sinab ko‘r', '#/try', 'go'))),
      h('div', { class: 'ratio' }, h('div', {}, h('i', {}), h('strong', {}, '20% o‘rganish')), h('div', {}, h('i', {}), h('strong', {}, '80% mashq')))),
    h('form', { class: 'stack', onsubmit: async e => {
      e.preventDefault(); send.disabled = true;
      try {
        await api('/auth/' + mode, { email: email.value, password: pw.value, ...(mode === 'register' ? { name: name.value, ...who.value, source: guest.result ? 'trial' : { join: 'class', duel: 'duel', start: 'topic', twister: 'topic', role: 'topic' }[location.hash.split('/')[1]] || '' } : {}) });
        state.user = await api('/me');
        const g = guest.result;
        guest.result = null;
        history.replaceState(null, '', location.hash === '#/try' ? '#/home' : location.href);
        if (g) await track('daily', g.ref, g.metrics);
        route();
      } catch (x) { err.textContent = x.message; err.hidden = false; }
      send.disabled = false;
    } }, invited, title, nameF, ageF, field('Email', email), field('Parol (kamida 8 belgi)', pw), err, send, swap, forgot, h('p', { class: 'small' }, h('a', { href: '#/parents' }, 'Ota-onalar uchun: bolalar xavfsizligi')))),
    h('section', { class: 'about stack' }, h('h2', { class: 'display' }, 'Bu yerda nima bor'), h('div', { class: 'cols tiles' }, ABOUT.map(([t, d]) => h('div', { class: 'card stack mid' }, h('h3', {}, t), h('p', {}, d)))), h('p', {}, 'Avval o‘qib ko‘rmoqchimisan? ', h('a', { href: '/savollar' }, 'IELTS Speaking savollari'), ' · ', h('a', { href: '/tez-aytish' }, 'Inglizcha tez aytishlar')))));
}

// Time on learning pages and practice pages feeds the 20/80 split on "O‘sishim". Hidden tabs do not count.
let clock = null;
// Choosing a track opens the section's own list again, so an open lesson or a picked tab cannot hide the change.
const FILTERED = new Set(['topics', 'videos', 'structures', 'grammar', 'shadowing']);
const LEARN = new Set(['videos', 'prepare']), PRACTICE = new Set(['start', 'general', 'public', 'talk', 'partner', 'structures', 'grammar', 'shadowing', 'vocab', 'daily', 'try', 'kids', 'twister', 'duel', 'role']);
function closeClock() {
  if (!clock) return;
  const seconds = Math.round((clock.sum + (document.hidden ? 0 : Date.now() - clock.from)) / 1000), kind = clock.kind;
  clock = null;
  if (seconds >= 5 && state.user) fetch('/api/events', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, data: { seconds } }) }).catch(() => {});
}
document.addEventListener('visibilitychange', () => { if (!clock) return; if (document.hidden) clock.sum += Date.now() - clock.from; else clock.from = Date.now(); });
addEventListener('pagehide', closeClock);

let refresh = () => {};
export async function route() {
  const mine = ++turn;
  leave(); hush(); closeClock();
  if (!state.user && location.hash === '#/parents') return void app.replaceChildren(h('div', {}, h('header', { class: 'top' }, h('a', { class: 'logo', href: '#/' }, 'Speaking Lab')), h('main', { class: 'page stack' }, parents())));
  if (!state.user) return location.hash === '#/try' ? trial(app, mode => { leave(); auth(mode); }) : auth(/^#\/(join|duel|start|twister|role)\//.test(location.hash) ? 'register' : 'login');
  let path = 'home';
  try { path = decodeURIComponent(location.hash.slice(2)) || path; } catch { /* a broken link opens the home page */ }
  const old = Object.keys(OLD).find(k => path === k || path.startsWith(k + '/'));
  if (old) path = OLD[old];
  const kid = state.user.age === 'kid';
  if (kid && !KID_VIEWS.has(path.split('/')[0])) path = 'kids';
  const [view, ...args] = path.split('/'), section = SECTION[view] || view, cur = curTrack();
  if (LEARN.has(view) || PRACTICE.has(view)) clock = { kind: LEARN.has(view) ? 'learn' : 'practice', sum: 0, from: Date.now() };
  const page = h('main', { class: 'page stack' }, h('p', { class: 'muted' }, 'Yuklanmoqda…')), days = h('span', { class: 'streak' });
  const showStreak = () => { days.textContent = [streak && `${streak} kun ketma-ket`, game && `${game.level}-daraja · ${game.xp} XP`].filter(Boolean).join(' · '); };
  showStreak();
  const pick = id => { store.set('track', id); FILTERED.has(section) && location.hash !== '#/' + section ? location.hash = '#/' + section : route(); };
  document.body.classList.remove('nav-open');
  app.replaceChildren(h('div', { class: 'shell' },
    h('aside', { class: 'side' }, h('a', { class: 'logo', href: '#/home' }, 'Speaking Lab'), [...(kid ? KID_NAV : NAV), ...(state.user.role === 'admin' ? [ADMIN] : [])].map(([group, items]) => [group && h('div', { class: 'group' }, group), items.map(([p, label, ic]) => h('a', { class: 'nav', href: '#/' + p, 'aria-current': section === p && 'page' }, icon(ic), label))])),
    h('div', { class: 'main' }, h('header', { class: 'top' },
      btn(icon('menu'), e => { e.stopPropagation(); document.body.classList.toggle('nav-open'); }, 'icon-b menu', { 'aria-label': 'Menyu' }),
      kid ? h('span', { class: 'grow' }) : h('div', { class: 'track', role: 'group', 'aria-label': 'Yo‘nalish' }, TRACKS.map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(id === cur), onclick: () => pick(id) }, label))),
      h('div', { class: 'me' }, days, h('details', {}, h('summary', {}, state.user.name.split(' ')[0]), h('div', { class: 'drop' }, link('Hisobim', '#/account'), installer && btn('Telefonga o‘rnatish', () => { installer?.prompt(); installer = null; }), btn('Chiqish', async () => { try { await api('/auth/logout', {}); state.user = null; streak = game = null; route(); } catch (e) { toast(e.message); } }))))), page)));
  scrollTo(0, 0);
  refresh = () => api('/progress').then(p => { streak = p.streak; game = p.game; showStreak(); }).catch(() => {});
  refresh();
  try {
    const nodes = await (Object.hasOwn(VIEWS, view) ? VIEWS[view] : home.home)(args);
    if (mine === turn) page.replaceChildren(...[nodes].flat().filter(Boolean));
  } catch (e) {
    if (mine !== turn || !state.user) return;
    console.error(e);
    page.replaceChildren(h('p', { class: 'note bad' }, e.message), h('div', {}, btn('Qayta yuklash', route, 'go')));
  }
}
addEventListener('hashchange', route);
addEventListener('xp', () => state.user && refresh());
document.addEventListener('click', e => {
  // A link to the page already open restarts it, for example to leave a running session.
  if (e.target.closest('a[href^="#/"]')?.getAttribute('href') === location.hash) route();
  if (!e.target.closest('.side')) document.body.classList.remove('nav-open');
});
api('/me').then(u => { state.user = u; }).catch(() => {}).finally(route);
