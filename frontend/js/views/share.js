// A picture of the learner's progress to post or send. Drawn in the browser; only a first name and numbers go on it.
import { h, btn, card, muted, toast, state } from '../core.js';

export async function draw(p, rec = {}) {
  const c = h('canvas', { role: 'img', 'aria-label': 'Natija kartasi' }), g = c.getContext('2d'), W = c.width = 1080, H = c.height = 1350;
  const HEAD = '"Bricolage Grotesque",Figtree,sans-serif', BODY = 'Figtree,sans-serif';
  await Promise.all([document.fonts.load(`800 90px ${HEAD}`), document.fonts.load(`600 40px ${BODY}`)]).catch(() => {});
  const text = (s, x, y, font, color, max = W - x - 80) => { g.font = font; g.fillStyle = color; g.fillText(s, x, y, max); };
  g.fillStyle = '#0e2930'; g.fillRect(0, 0, W, H);
  text('Speaking Lab', 80, 130, `800 46px ${HEAD}`, '#fff');
  text(state.user.name.split(' ')[0], 80, 290, `800 96px ${HEAD}`, '#fff');
  text(`${p.game.level}-daraja: ${p.game.title}`, 80, 360, `600 42px ${BODY}`, '#ffd9c4');
  const both = rec.first && rec.latest;
  const waves = both ? [[`${rec.first.day}-kun`, rec.first.peaks, '#a9c1c5'], [`${rec.latest.day}-kun`, rec.latest.peaks, '#fe7d3b']] : [['Ingliz tilida ovoz chiqarib gapiraman', [.2, .4, .75, .35, .15, .5, .9, .6, .25, .15, .8, 1, .5, .25, .15, .6, .9, .4, .2, .35, .2], '#fe7d3b']];
  waves.forEach(([label, peaks, color], i) => {
    const y = both ? 500 + i * 200 : 590, step = 900 / peaks.length;
    text(label, 80, y - 75, `600 34px ${BODY}`, '#c6d8da');
    g.fillStyle = color;
    peaks.forEach((v, j) => { const t = Math.max(14, v * 110); g.beginPath(); g.roundRect(80 + j * step, y + 10 - t / 2, step * .55, t, 12); g.fill(); });
  });
  [[p.streak, 'kun ketma-ket'], [Math.round(p.speaking_seconds / 60), 'daqiqa gapirdim'], [p.game.xp, 'XP yig‘dim'], [p.game.badges.filter(b => b.have).length, 'ta nishon']].forEach(([n, l], i) => {
    const x = 80 + i % 2 * 470, y = 820 + Math.floor(i / 2) * 200;
    g.fillStyle = '#17383f'; g.beginPath(); g.roundRect(x, y, 450, 180, 32); g.fill();
    text(String(n), x + 36, y + 92, `800 76px ${HEAD}`, '#fff', 380); text(l, x + 36, y + 145, `600 34px ${BODY}`, '#c6d8da', 380);
  });
  text(location.host, 80, 1285, `700 40px ${BODY}`, '#fe7d3b');
  return c;
}

export function shareCard(p, rec) {
  const box = h('div', { class: 'share' });
  const send = c => c.toBlob(async blob => {
    if (!blob) return toast('Rasmni yaratib bo‘lmadi.');
    const file = new File([blob], 'speaking-lab.png', { type: 'image/png' });
    try { if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; }
    const url = URL.createObjectURL(blob); h('a', { href: url, download: file.name }).click(); setTimeout(() => URL.revokeObjectURL(url), 10000); toast('Rasm yuklab olindi.');
  }, 'image/png');
  return card(h('h2', {}, 'Natijangni ulash'), muted('Do‘stlaringga jo‘natish yoki storiga qo‘yish uchun rasm. Unda faqat isming va raqamlar bo‘ladi.'), box, h('div', {}, btn('Kartani yasash', async e => { const b = e.currentTarget, c = await draw(p, rec); box.replaceChildren(c); b.replaceWith(btn('Ulashish yoki yuklab olish', () => send(c), 'go')); }, 'ink')));
}
