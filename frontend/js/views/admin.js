// "Boshqaruv": accounts and lesson videos. The server checks the role again on every request.
import { h, api, btn, card, muted, head, field, select, content, forget, toast, state } from '../core.js';
import { AGES } from './kids.js';

const ROLES = { student: 'O‘quvchi', mentor: 'Mentor', admin: 'Admin' };
const day = ts => ts ? new Date(ts * 1000).toLocaleDateString('ru-RU') : '–';
// A button that asks once more before doing something that cannot be undone.
const sure = (label, question, fn) => { const b = btn(label, () => { if (b.textContent !== question) { b.textContent = question; setTimeout(() => { b.textContent = label; }, 5000); return; } fn(); }, 'white'); return b; };

export async function admin() {
  if (state.user.role !== 'admin') return [head('Boshqaruv'), card(muted('Bu bo‘lim faqat administrator uchun.'))];
  const videos = await content('videos'), list = h('div', { class: 'stack mid' }), count = h('p', { class: 'small muted', role: 'status' });
  const search = h('input', { type: 'search', placeholder: 'Ism yoki email', 'aria-label': 'Foydalanuvchini qidirish' });
  let turn = 0, timer;
  const load = async () => {
    const mine = ++turn;
    try {
      const r = await api('/admin/users?' + new URLSearchParams({ q: search.value }));
      if (mine !== turn) return;
      count.textContent = `Jami ${r.total} ta hisob` + (search.value.trim() ? `, topildi: ${r.found}` : '') + (r.found > r.users.length ? `. Birinchi ${r.users.length} tasi ko‘rsatildi, qolganini qidir.` : '');
      list.replaceChildren(r.users.length ? h('ul', { class: 'list' }, r.users.map(row)) : muted('Hech kim topilmadi.'));
    } catch (e) { toast(e.message); }
  };
  const change = (u, body, msg) => async () => { try { await api('/admin/users/' + u.id, body); toast(msg); load(); } catch (e) { toast(e.message); } };
  const row = u => {
    const pw = h('div', {}), age = select([...(u.age ? [] : [['', 'Belgilanmagan']]), ...AGES.slice(1)], u.age);
    age.addEventListener('change', async () => { await change(u, { age: age.value }, 'Yosh guruhi o‘zgardi.')(); });
    return h('li', { class: 'stack mid user' }, h('div', {}, h('div', { class: 'row' }, h('strong', {}, u.name), h('span', { class: 'small muted' }, ROLES[u.role]), u.blocked ? h('strong', { class: 'small' }, '· Bloklangan') : ''),
      h('p', { class: 'small muted', style: 'overflow-wrap:anywhere' }, u.email), h('p', { class: 'small muted' }, `Ochilgan: ${day(u.created)} · Oxirgi kirish: ${day(u.last_seen)}`)),
      u.role === 'admin' ? '' : h('div', { class: 'row' },
        u.role === 'mentor' ? btn('Mentorlikdan olish', change(u, { role: 'student' }, 'Endi u o‘quvchi.')) : btn('Mentor qilish', change(u, { role: 'mentor' }, 'Mentor qilindi.')),
        u.blocked ? btn('Blokdan chiqarish', change(u, { blocked: false }, 'Blokdan chiqarildi.')) : btn('Bloklash', change(u, { blocked: true }, 'Bloklandi.')),
        sure('Yangi parol', 'Eski parol bekor bo‘lsinmi?', async () => { try { const r = await api(`/mentor/students/${u.id}/password`, {}); pw.replaceChildren(h('p', { class: 'note' }, 'Vaqtinchalik parol: ', h('strong', {}, r.password), '. Shaxsan ayt, qayta ko‘rinmaydi.')); } catch (e) { toast(e.message); } }),
        sure('O‘chirish', 'Butunlay o‘chirilsinmi?', async () => { try { await api(`/admin/users/${u.id}/delete`, {}); toast('Hisob o‘chirildi.'); load(); } catch (e) { toast(e.message); } })), h('label', { class: 'row small' }, 'Yosh guruhi', h('span', {}, age)), pw);
  };
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 250); });
  const video = v => {
    const url = h('input', { value: v.url?.[0][0] || '', maxlength: 300, placeholder: 'https://youtu.be/…' }), professor = h('input', { value: v.meta[0] || '', maxlength: 80 }), length = h('input', { value: v.meta[1] || '', maxlength: 30, placeholder: '8 daqiqa' });
    return h('form', { class: 'stack mid', onsubmit: async e => {
      e.preventDefault();
      try { const r = await api('/admin/videos/' + v.id, { url: url.value, professor: professor.value, length: length.value }); url.value = r.url; forget('videos'); toast(r.url ? 'Dars saqlandi.' : 'Saqlandi. Bu darsda video yo‘q.'); } catch (x) { toast(x.message); }
    } }, h('h3', {}, v.title), field('Video havolasi', url), field('Professor', professor), field('Davomiyligi', length), h('div', {}, h('button', { class: 'btn ink' }, 'Saqlash')));
  };
  await load();
  return [head('Boshqaruv', 'Hisoblar va video darslar.'), h('div', { class: 'split', style: 'grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))' },
    card(h('h2', {}, 'Foydalanuvchilar'), search, count, list), card(h('h2', {}, 'Video darslar'), muted('YouTube havolasi yoki .mp4 manzili. Bo‘sh qoldirsang, o‘quvchi konspektni ko‘radi.'), videos.map(video)))];
}
