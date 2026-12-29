// Classes: a teacher shares a link, learners join, and the week's XP makes a small league.
import { h, state, api, btn, link, card, muted, head, field, toast } from '../core.js';

const again = () => dispatchEvent(new Event('hashchange'));
const act = fn => async e => { const b = e.currentTarget; b.disabled = true; try { await fn(); } catch (x) { toast(x.message); } b.disabled = false; };
const sure = (label, fn) => { const b = btn(label, async e => { if (b.dataset.ask) return act(fn)(e); b.dataset.ask = 1; b.textContent = 'Rostdanmi?'; }, 'white'); return b; };
const seen = ts => { const d = Math.floor((Date.now() / 1000 - ts) / 86400); return !ts ? 'hali kirmagan' : d < 1 ? 'bugun kirgan' : `${d} kun oldin kirgan`; };
const NOTE = 'Sinfdoshlaring ismingni va haftalik XP’ingni ko‘radi. Sinf egasi bunga qo‘shimcha ravishda ketma-ket kunlaring, gapirgan vaqting va oxirgi kirgan kuningni ko‘radi. Ovoz yozuvlaring va emailing ularga ko‘rinmaydi.';
const place = (n, name, sub, xp, me, ...more) => h('li', { class: 'rank' + (me ? ' me-r' : '') }, h('span', { class: 'n' + (n < 4 && xp ? ' top3' : '') }, n), h('div', { class: 'grow' }, h('strong', {}, name), sub && h('p', { class: 'small muted' }, sub)), h('strong', {}, `${xp} XP`), more);

export async function classes([id]) {
  if (/^\d+$/.test(id || '')) return room(+id);
  const [mine, top] = await Promise.all([api('/classes'), api('/league')]);
  const name = h('input', { maxlength: 40, minlength: 2, required: true, placeholder: 'Masalan: 9-A sinf' }), code = h('input', { maxlength: 20, required: true, placeholder: 'Masalan: K7MPX2QA', autocapitalize: 'characters' });
  return [head('Sinf va liga', 'Birga mashq qilsang, davom ettirish osonroq. Hisob har dushanba yangilanadi.'), h('div', { class: 'split' },
    h('div', { class: 'stack' },
      card(h('h2', {}, 'Sinflarim'), mine.length ? h('ul', { class: 'list' }, mine.map(c => h('li', { class: 'row between' }, h('div', {}, h('strong', {}, c.name), h('p', { class: 'small muted' }, `${c.size} o‘quvchi${c.mine ? ' · sening sinfing' : ''}`)), link('Ochish', '#/classes/' + c.id)))) : muted(`Hali sinfing yo‘q. Ustozing bergan kod bilan qo‘shil${state.user.age === 'kid' ? '' : ' yoki o‘zing sinf och'}.`)),
      card(h('h2', {}, 'Sinflar ligasi'), top.length ? h('ol', { class: 'ranks' }, top.map(c => place(c.place, c.name, `${c.size} o‘quvchi`, c.xp, c.me))) : muted('Bu hafta ligada hali sinf yo‘q.'), h('p', { class: 'small muted' }, 'Kamida 3 o‘quvchisi bor va egasi ligaga qo‘shgan sinflar. O‘rin bitta o‘quvchiga to‘g‘ri keladigan o‘rtacha XP bo‘yicha.'))),
    h('div', { class: 'stack' },
      h('form', { class: 'card stack', onsubmit: e => { e.preventDefault(); location.hash = '#/join/' + encodeURIComponent(code.value.trim().toUpperCase()); } }, h('h2', {}, 'Sinfga qo‘shilish'), field('Sinf kodi', code), h('button', { class: 'btn go' }, 'Davom etish')),
      state.user.age !== 'kid' && h('form', { class: 'card stack', onsubmit: async e => { e.preventDefault(); try { location.hash = '#/classes/' + (await api('/classes', { name: name.value })).id; } catch (x) { toast(x.message); } } }, h('h2', {}, 'Sinf ochish'), muted('Ustozlar va do‘stlar guruhi uchun. Bepul.'), field('Sinf nomi', name), h('button', { class: 'btn ink' }, 'Sinf ochish'))))];
}

async function room(id) {
  const c = await api('/classes/' + id), post = (path, body = {}) => api(`/classes/${id}${path}`, body);
  const board = card(h('h2', {}, 'Bu hafta'), c.board.length ? h('ol', { class: 'ranks' }, c.board.map((p, i) => place(i + 1, p.name + (p.me ? ' (sen)' : ''), c.mine && `${p.daily ? 'Bugungi savolga javob berdi' : 'Bugun hali javob bermagan'} · ${p.streak} kun ketma-ket · ${p.minutes} daqiqa gapirgan · ${seen(p.seen)}`, p.xp, p.me, c.mine && !p.me && sure('Chiqarish', async () => { await post('/remove', { user: p.id }); again(); })))) : muted('Hali hech kim qo‘shilmagan. Havolani o‘quvchilaringga yubor.'), h('p', { class: 'small muted' }, 'Har mashq XP beradi, ligada bir kunda ko‘pi bilan 200 XP hisoblanadi.'));
  if (!c.mine) return [head(c.name, `${c.board.length} o‘quvchi`, link('Sinflar', '#/classes', 'white')), h('div', { class: 'split' }, board, card(h('h2', {}, 'XP yig‘ish'), state.user.age === 'kid' ? link('O‘yin: 10 XP', '#/kids', 'go') : [link('Kunlik savol: 30 XP', '#/daily', 'go'), link('Mavzular: 20 XP', '#/topics')], sure('Sinfdan chiqish', async () => { await post('/remove', { user: c.board.find(p => p.me).id }); location.hash = '#/classes'; })))];
  const url = `${location.origin}/#/join/${c.code}`, open = h('input', { type: 'checkbox', checked: c.public, onchange: async () => { try { await post('', { public: open.checked }); toast(open.checked ? 'Sinf ligaga qo‘shildi.' : 'Sinf ligadan olindi.'); } catch (x) { open.checked = !open.checked; toast(x.message); } } });
  const invite = async () => { const text = `“${c.name}” sinfiga qo‘shil:`; try { if (navigator.share) return await navigator.share({ text, url }); await navigator.clipboard.writeText(url); toast('Havola nusxalandi.'); } catch (e) { if (e.name !== 'AbortError') toast('Havola: ' + url); } };
  return [head(c.name, `${c.board.length} o‘quvchi`, link('Sinflar', '#/classes', 'white')), h('div', { class: 'split' }, board, h('div', { class: 'stack' },
    card(h('h2', {}, 'Taklif qilish'), h('p', { class: 'code' }, c.code), h('p', { class: 'small muted', style: 'overflow-wrap:anywhere' }, url), btn('Havolani yuborish', invite, 'go')),
    card(h('h2', {}, 'Sozlamalar'), h('label', { class: 'row' }, open, h('span', { class: 'grow' }, 'Sinflar ligasida ko‘rsatish')), h('p', { class: 'small muted' }, 'Ligada faqat sinf nomi, o‘quvchilar soni va o‘rtacha XP ko‘rinadi. Sinf nomiga ism-familiya yozma.'),
      !c.joined && btn('Men ham qatnashaman', act(async () => { await api('/classes/join', { code: c.code }); again(); })), sure('Sinfni o‘chirish', async () => { await post('/delete'); location.hash = '#/classes'; }))))];
}

export async function join([code]) {
  const c = await api('/classes/code/' + encodeURIComponent(code || '-'));
  return [head(`“${c.name}” sinfi`, `Ustoz: ${c.teacher}`), h('section', { class: 'card stack', style: 'max-width:620px' }, h('p', {}, NOTE), h('div', { class: 'row' }, btn('Sinfga qo‘shilish', act(async () => { const r = await api('/classes/join', { code }); toast('Sinfga qo‘shilding!'); location.hash = '#/classes/' + r.id; }), 'go'), link('Hozir emas', '#/home')))];
}
