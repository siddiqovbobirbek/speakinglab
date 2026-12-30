// The question of the day: a page for learners, and the same question for visitors before they sign up.
import { h, api, btn, link, card, muted, head, pair, track, toast, uz } from '../core.js';
import { mic, listen, paceText } from '../speech.js';
import { saveVoice } from './topics.js';

export const guest = { result: null }; // a visitor's answer; it joins the account if they open one
const share = async q => {
  const data = { text: `Bugungi savol: ${q} Sen nima deb javob berarding?`, url: location.origin + '/#/try' };
  try { if (navigator.share) return await navigator.share(data); await navigator.clipboard.writeText(`${data.text} ${data.url}`); toast('Havola nusxalandi. Do‘stingga yubor.'); } catch (e) { if (e.name !== 'AbortError') toast('Havola: ' + data.url); }
};

function ask(d, done) {
  const box = h('div', {}), out = h('div', { class: 'stack' });
  const go = () => { box.replaceChildren(mic({ target: 60, max: 90, label: 'Javob berish', onDone: r => {
    if (r.metrics.words < 5) { toast('Juda qisqa. Kamida bitta to‘liq gap ayt.'); return go(); }
    const m = r.metrics;
    out.replaceChildren(card(h('h2', {}, 'Natijang'), h('p', {}, r.text), r.url ? h('audio', { controls: true, src: r.url }) : '',
      h('ul', { class: 'list' }, pair('So‘zlar', `${m.words} ta`), pair('Nutq tezligi', m.wpm ? `${m.wpm} so‘z/daqiqa · ${paceText(m.wpm)}` : 'O‘lchanmadi'), pair('Uzun pauzalar', `${m.pauses} ta`))), done(r));
    box.replaceChildren(btn('Yana bir bor', () => { out.replaceChildren(); go(); }));
  } })); };
  go();
  return [h('section', { class: 'card big stack' }, h('div', { class: 'row' }, h('p', { class: 'q grow' }, d.title), listen(d.title)), muted(uz(d)),
    h('div', { class: 'words' }, d.w.map(([a, b]) => h('div', { class: 'word' }, h('strong', {}, a), h('span', { class: 'small muted' }, b)))), h('p', { class: 'note' }, 'Shunday boshla: ', h('strong', {}, d.s[0][0])), box), out];
}

function telegramCard(linked) {
  const box = card(h('h2', {}, 'Telegram eslatmasi'));
  const draw = on => box.replaceChildren(h('h2', {}, 'Telegram eslatmasi'), muted(on ? 'Ulangan. Bugungi savolga javob bermagan kuning kechqurun eslataman.' : 'Kechqurun bugungi savolni Telegram’da yuboramiz.'), h('div', {}, on
    ? btn('O‘chirish', async () => { try { await api('/telegram/unlink', {}); draw(false); } catch (e) { toast(e.message); } })
    : btn('Telegram’ga ulash', async () => { const w = open('', '_blank'); try { const { url } = await api('/telegram/link', {}); w ? w.location = url : location.href = url; } catch (e) { w?.close(); toast(e.message); } }, 'ink')));
  draw(linked);
  return box;
}

export async function daily() {
  const [d, tg] = await Promise.all([api('/daily'), api('/telegram')]);
  return [head('Kunlik savol', d.answered > 2 ? `Bugun ${d.answered} kishi javob berdi. Navbat senga.` : 'Har kuni bitta savol, bir daqiqa gapirish.', btn('Do‘stga yuborish', () => share(d.title), 'white')),
    ...ask(d, r => { track('daily', d.id, r.metrics); saveVoice([r]); return h('div', { class: 'row' }, link('Bosh sahifa', '#/home', 'go'), link('Yana mashq qilish', '#/topics', 'white')); }), tg.on && telegramCard(tg.linked)];
}

export async function trial(host, join) {
  const logo = h('a', { class: 'logo', href: '#/' }, 'Speaking Lab'), main = h('main', { class: 'trial stack' }, muted('Yuklanmoqda…'));
  host.replaceChildren(h('div', {}, h('header', { class: 'top' }, logo, btn('Kirish', () => join('login'))), main));
  try {
    const d = await api('/daily');
    main.replaceChildren(head('Bugungi savolga javob ber', 'Ro‘yxatdan o‘tish shart emas. Bir daqiqa gapir va natijangni ko‘r. Yozuving bizda saqlanmaydi.'), ...ask(d, r => {
      guest.result = { ref: d.id, metrics: r.metrics };
      return h('section', { class: 'card dark big stack' }, h('h3', {}, 'Zo‘r boshlanish!'), muted('Bepul hisob och: shu natijang saqlanadi, 30 XP va birinchi nishoningni olasan.'), h('div', {}, btn('Hisob ochish', () => join('register'), 'go')));
    }));
  } catch (e) { main.replaceChildren(h('p', { class: 'note bad' }, e.message), h('div', {}, btn('Qayta yuklash', () => trial(host, join), 'go'))); }
}
