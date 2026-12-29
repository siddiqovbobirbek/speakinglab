// The children's section: worlds of eight words and a short story, three games each. A child's voice is played back on the device and goes nowhere else:
// no speech recognition, no upload. Nothing here ever says "wrong".
import { h, btn, pic, icon, link, head, content, api, track, toast, state, onLeave, shuffle, field } from '../core.js';
import { Recorder, speak, hush } from '../speech.js';

const GAMES = [['find', '👂', 'Eshit va top'], ['say', '🎤', 'Eshit va ayt'], ['story', '📖', 'Ertak']];
const CHEERS = ['Zo‘r!', 'Barakalla!', 'Ajoyib!', 'Qoyil!', 'Ofarin!'];
// What a word or a story line shows is a photograph (img/p, sources listed there); feelings, gestures, buttons and prizes stay drawn,
// and so do the people: a stranger's face should not be called somebody's mother.
const DRAWN = '😿 👋 🏃 💛 🙏 😋 👀 💜 🎵 ❤️ 😮 😂 😴 👏 🕺 🎶 🙈 😊 🦷 👩‍🏫 👩 👨 👧 👦 👵 👴 👶 🧔'.split(' ');
const photo = (e, cls) => DRAWN.includes(e) ? pic(e, cls) : pic(e, cls + ' photo', 'p');
const cheer = () => CHEERS[Math.floor(Math.random() * CHEERS.length)];
const tag = (e, label) => [pic(e, 'in'), label];
const HEAR = '🔊', SPEAK = '🎤';
const fox = (...text) => h('div', { class: 'fox' }, photo('🦊', ''), h('p', { role: 'status' }, text));
const dots = (n, at) => h('div', { class: 'kdots', role: 'img', 'aria-label': `${at} / ${n}` }, Array.from({ length: n }, (_, i) => h('i', { class: i < at ? 'on' : '' })));
const wait = ms => new Promise(r => { const t = setTimeout(r, ms); onLeave(() => clearTimeout(t)); });

export async function kids([id, game]) {
  const [worlds, p] = await Promise.all([content('kids'), api('/progress')]), w = worlds.find(x => x.id === id), done = p.latest.kids || {};
  const stars = x => GAMES.filter(([g]) => done[`${x.id}:${g}`]).length;
  if (w && GAMES.some(([g]) => g === game)) return play(w, game);
  if (w) return [top(w, '#/kids'), fox(stars(w) === 3 ? 'Bu dunyoni to‘liq ochding! Yana o‘ynaymizmi?' : 'Qaysi o‘yindan boshlaymiz?'),
    h('div', { class: 'cols steps games' }, GAMES.map(([g, e, t]) => h('a', { class: 'card kid', href: `#/kids/${w.id}/${g}` }, pic(e), h('strong', {}, t), h('span', { role: 'img', 'aria-label': done[`${w.id}:${g}`] ? 'O‘ynalgan' : 'Hali o‘ynalmagan' }, pic('⭐', 'kstar' + (done[`${w.id}:${g}`] ? ' on' : ''))))))];
  const full = worlds.filter(x => stars(x) === 3).length;
  return [head(`Salom, ${state.user.name.split(' ')[0]}!`), fox(full ? `Sen ${full} ta dunyoni to‘liq ochding! Bugun qayerga boramiz?` : 'Men Tilla tulkiman. Dunyoni tanla, birga o‘ynaymiz!'),
    h('div', { class: 'cols steps worlds' }, worlds.map(x => h('a', { class: 'card kid' + (stars(x) === 3 ? ' full' : ''), href: '#/kids/' + x.id }, photo(x.meta[0], ''), h('strong', {}, x.uz[0][0]), h('span', { class: 'small muted' }, x.title),
      h('span', { class: 'row', role: 'img', 'aria-label': `${stars(x)} / 3 yulduz` }, GAMES.map((_, i) => pic('⭐', 'kstar' + (i < stars(x) ? ' on' : ''))))))),
    h('p', { class: 'small muted' }, 'Ota-onalarga: bu bo‘limda bolaning ovozi yozib saqlanmaydi va hech qayerga yuborilmaydi. ', h('a', { href: '#/parents' }, 'Batafsil'))];
}
const top = (w, back) => h('header', { class: 'row between' }, h('div', { class: 'row' }, photo(w.meta[0], 'mid'), h('h1', {}, w.uz[0][0])), link('Ortga', back, 'white'));

function play(w, game) {
  const stage = h('section', { class: 'card big kstage' }), items = game === 'story' ? w.line : shuffle(w.w);
  let gone = false;
  onLeave(() => { gone = true; });
  const finish = () => {
    track('kids', `${w.id}:${game}`);
    const i = GAMES.findIndex(([g]) => g === game), next = GAMES[(i + 1) % GAMES.length];
    stage.replaceChildren(pic('🏆', 'huge pop'), h('h2', { class: 'kword', tabindex: '-1' }, cheer()), h('p', {}, 'Dunyolar xaritasida yangi yulduzing yondi!'),
      h('div', { class: 'row' }, link(tag(next[1], next[2]), `#/kids/${w.id}/${next[0]}`, 'go'), link('Boshqa dunyo', '#/kids')));
    stage.querySelector('h2').focus({ preventScroll: true });
    speak('Great job!');
  };
  const run = i => i >= items.length ? finish() : (game === 'find' ? find : say)(items[i], i);
  const show = (i, ...nodes) => stage.replaceChildren(dots(items.length, i), ...nodes);

  function find(item, i) {
    const four = shuffle([item, ...shuffle(items.filter(x => x !== item)).slice(0, 3)]), msg = h('p', { role: 'status' }, 'Eshit va rasmini top');
    let over = false;
    const pick = x => async e => {
      if (over) return;
      const b = e.currentTarget;
      if (x !== item) { b.classList.add('off'); b.disabled = true; msg.textContent = `Bu – ${x[0]}. Yana qidir!`; await speak(x[0]); if (!gone && !over) speak(item[0]); return; }
      over = true; b.classList.add('yes');
      msg.textContent = `${cheer()} ${item[0]} – ${item[2]}`;
      await Promise.all([speak(item[0]), wait(1200)]);
      if (!gone) run(i + 1);
    };
    show(i, btn(tag(HEAR, 'Eshitish'), () => speak(item[0]), 'go'), msg, h('div', { class: 'four' + (w.id === 'colours' ? ' plain' : '') }, four.map(x => h('button', { type: 'button', class: 'choice', 'aria-label': x[2], onclick: pick(x) }, photo(x[1], '')))));
    speak(item[0]);
  }

  function say(item, i) {
    const [en, emoji, uz] = item, msg = h('p', { role: 'status' }, 'Avval eshit, keyin o‘zing ayt'), acts = h('div', { class: 'row' }), next = () => run(i + 1);
    let rec, limit, busy = false;
    const again = label => acts.replaceChildren(btn(tag(HEAR, 'Eshitish'), () => speak(en, 'British', 0.8)), btn(label, record, 'go'));
    const passed = () => acts.replaceChildren(btn(tag(SPEAK, 'Yana aytaman'), record), btn('Keyingisi →', next, 'go'));
    async function record() {
      if (busy) return;
      busy = true; hush();
      let heard = false;
      rec = new Recorder({ transcribe: false, silence: 1000, onFirstVoice: () => { heard = true; }, onAutoStop: () => stop() });
      let stop;
      const ended = new Promise(r => { stop = r; });
      try { await rec.start(); } catch {
        rec = null; busy = false;
        msg.textContent = 'Mikrofon yopiq. Ovoz chiqarib ayt va tugmani bos!';
        return acts.replaceChildren(btn(tag(HEAR, 'Eshitish'), () => speak(en, 'British', 0.8)), btn('Aytdim! →', next, 'go'));
      }
      if (gone) return rec.cancel();
      stage.classList.add('live');
      msg.textContent = 'Men eshityapman… Ayt!';
      acts.replaceChildren(btn(tag('✋', 'Aytdim'), () => stop(), 'go'));
      limit = setTimeout(() => stop(), game === 'story' ? 9000 : 5000);
      await ended;
      clearTimeout(limit);
      if (gone) return;
      const r = await rec.stop();
      rec = null;
      stage.classList.remove('live');
      if (gone) return URL.revokeObjectURL(r.url);
      if (!heard) { URL.revokeObjectURL(r.url); busy = false; msg.textContent = 'Ovozing juda sekin chiqdi. Balandroq ayt!'; again(tag(SPEAK, 'Yana aytaman')); return acts.append(btn('Keyingisi →', next)); }
      msg.textContent = 'Mana sening ovozing!';
      acts.replaceChildren();
      const a = new Audio(r.url), stopPlay = () => { a.pause(); URL.revokeObjectURL(r.url); };
      onLeave(stopPlay);
      await Promise.race([new Promise(res => { a.onended = a.onerror = res; a.play().catch(res); }), wait(10000)]);
      stopPlay();
      if (gone) return;
      busy = false;
      msg.textContent = cheer();
      passed();
    }
    onLeave(() => { clearTimeout(limit); rec?.cancel(); });
    show(i, photo(emoji, 'huge'), h('p', { class: 'kword' }, en), h('p', { class: 'muted' }, uz), msg, acts);
    again(tag(SPEAK, 'Aytaman'));
    speak(en, 'British', 0.8);
  }
  stage.append(btn([icon('play'), 'Boshlash'], () => run(0), 'go'));
  stage.prepend(pic(GAMES.find(([g]) => g === game)[1], 'huge'), h('h2', { class: 'kword' }, GAMES.find(([g]) => g === game)[2]));
  return [top(w, '#/kids/' + w.id), stage];
}

// ---- age ----
export const AGES = [['', 'Tanlang'], ['kid', '12 yosh va undan kichik'], ['teen', '13–17 yosh'], ['adult', '18 yosh va undan katta']];
/* Age select with the parent's consent, shared by sign-up and by accounts opened before ages were asked. */
export function ageFields() {
  const age = h('select', { required: true }, AGES.map(([v, t]) => h('option', { value: v }, t))), ok = h('input', { type: 'checkbox' }), note = h('p', { class: 'small muted' });
  const more = () => h('a', { href: '#/parents', target: '_blank' }, 'Ota-onalar uchun');
  const consent = h('label', { class: 'row', style: 'flex-wrap:nowrap;align-items:flex-start' }, ok, h('span', { class: 'grow small' }, 'Men bolaning ota-onasi yoki vasiysiman. Hisobni o‘zim ochyapman va undan foydalanishiga roziman.'));
  const paint = () => {
    const kid = age.value === 'kid';
    consent.hidden = !kid; ok.required = kid;
    note.replaceChildren(...(kid ? ['Bu qismni ota-ona to‘ldiradi. Ismga bolaning faqat ismini yoki laqabini, emailga o‘zingiznikini yozing. ', more()] : age.value === 'teen' ? ['Hisob ochishdan oldin ota-onang bilan maslahatlash. ', more()] : []));
    note.hidden = !note.childNodes.length;
  };
  age.addEventListener('change', paint);
  paint();
  return { nodes: [field('Yoshing', age), note, consent], age, get value() { return { age: age.value, guardian: ok.checked }; } };
}
export function askAge(done) {
  const f = ageFields();
  return h('form', { class: 'card stack', style: 'max-width:520px', onsubmit: async e => {
    e.preventDefault();
    try { await api('/age', f.value); state.user = await api('/me'); toast('Saqlandi.'); done(); } catch (x) { toast(x.message); }
  } }, h('h2', {}, 'Yoshingni belgila'), h('p', { class: 'muted' }, 'Bir marta so‘raymiz. Keyin faqat administrator o‘zgartira oladi.'), f.nodes, h('div', {}, h('button', { class: 'btn go' }, 'Saqlash')));
}

// ---- for parents: open to everybody, also before signing up ----
const FACTS = [
  ['Bolalar hisobi (12 yosh va undan kichik)', ['Hisobni ota-ona yoki vasiy ochadi.', 'Faqat bolalar o‘yinlari va sinf bo‘limi ochiq.', 'Ovoz faqat qurilmaning o‘zida eshittiriladi. U serverga ham, boshqa xizmatga ham yuborilmaydi.', 'AI, begona odam bilan suhbat, mentor bilan yozishma va Telegram o‘chirilgan.']],
  ['O‘smirlar hisobi (13–17 yosh)', ['“Tirik sherik” (boshqa odam bilan ovozli suhbat) yopiq.', 'Javoblarning ovozi serverda saqlanmaydi, shuning uchun mentor uni eshita olmaydi.', 'Mentor ism, email va natijalarni ko‘radi, bola bilan yozisha oladi.', 'Tez aytish bellashuvida havolani ochganlar bolaning ismini (familiyasiz) va natijasini ko‘radi, ovozini emas.', 'Nutqni matnga o‘girishda brauzer ovozni o‘z xizmatiga (masalan, Chrome’da Google’ga) yuborishi mumkin. AI yoqilganda ovoz va matn OpenAI xizmatiga ham boradi.']],
  ['Nimani saqlaymiz', ['Ism, email, yosh guruhi va parolning qaytarib bo‘lmaydigan izi (o‘zi emas).', 'Qaysi mashq qachon bajarilgani, ball va so‘zlar ro‘yxati.', 'Saytga qanday havola orqali kelgani: sinf, bellashuv yoki savol sahifasi.', 'Kattalarda birinchi va oxirgi javobning ovozi. Uni istalgan payt o‘chirish mumkin.']],
  ['Sinfga qo‘shilsa', ['Sinfdoshlar ismni va haftalik XP’ni ko‘radi. Bolalar hisobida faqat ism ko‘rinadi, familiya emas.', 'Sinf egasi hisobdagi to‘liq ismni, mashq kunlarini va oxirgi kirgan vaqtni ham ko‘radi. Email va ovoz ko‘rinmaydi.', 'Sinfni har kim ocha oladi. Bola faqat siz bilgan ustozning kodi bilan qo‘shilsin.']],
  ['Ota-onaga maslahat', ['Birinchi marta birga o‘ynang. Kuniga 10 daqiqa yetadi.', 'Xatosini to‘g‘rilashga shoshilmang: ovoz chiqarib aytgani uchun maqtang.', 'Parolni o‘zingizda saqlang.']],
  ['Hisobni boshqarish', ['“Hisobim” sahifasida parol bilan hisobni butunlay o‘chirish mumkin. Undagi ma’lumotlar ham o‘chadi.', 'Yosh guruhi noto‘g‘ri tanlangan bo‘lsa, uni faqat sayt administratori o‘zgartiradi.']],
];
export const parents = () => [head('Ota-onalar uchun', 'Bolangiz saytda nima ko‘radi va qaysi ma’lumotlar saqlanadi.', link('Ortga', '#/home', 'white')), h('div', { class: 'cols tiles' }, FACTS.map(([t, l]) => h('section', { class: 'card stack mid' }, h('h2', {}, t), h('ul', { class: 'stack mid' }, l.map(x => h('li', {}, x))))))];
