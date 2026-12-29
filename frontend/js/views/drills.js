// Top Structures, Grammar in Speech and Shadowing Lab.
import { h, api, btn, link, card, muted, head, pills, stepper, content, track, state, onLeave, isDue, dueText, toast, icon, bar, sleep, uz, curTrack } from '../core.js';
import { listen, mic, again, speak, matches, similarity, Recorder, hush, paceText } from '../speech.js';

const plain = s => s.replace(/[*|]/g, '').replace(/‿/g, ' ').replace(/\s+/g, ' ').trim();
// *stressed*, ‿ link, | pause
const visual = s => h('p', { class: 'say', 'aria-label': plain(s) }, s.split(/(\*[^*]+\*|‿|\|)/).filter(Boolean).map(p => p === '‿' ? h('span', { class: 'lk' }, '‿') : p === '|' ? h('span', { class: 'ps' }, '|') : p[0] === '*' ? h('b', {}, p.slice(1, -1)) : p));
const legend = () => h('p', { class: 'small muted' }, h('b', {}, 'Qalin'), ': urg‘u · ‿: bog‘lab aytish · |: qisqa pauza');

// ---------- structures ----------
const DECKS = [['ielts', 'IELTS'], ['general', 'General'], ['public', 'Public Speaking'], ['multilevel', 'Multilevel']];
export async function structures([deck]) {
  const [all, saved] = await Promise.all([content('structures'), api('/srs/structure')]), st = Object.fromEntries(saved.map(s => [s.key, s]));
  const due = () => all.filter(x => st[x.id] && isDue(st[x.id])), review = deck === 'due', cur = review ? 'due' : DECKS.some(d => d[0] === deck) ? deck : curTrack(), list = review ? due() : all.filter(x => x.meta[0] === cur);
  const top = [head('Structures va Chunks', 'Tabiiy gapiradiganlar so‘zma-so‘z emas, tayyor bo‘laklar bilan gapiradi.'), pills(DECKS.map(([k, l]) => [k, l, '#/structures/' + k]), cur)];
  if (!list.length) return [...top, card(muted('Bugun takrorlanadigan karta yo‘q. 3, 7 va 14 kundan keyin qaytadi.'))];
  let i = 0;
  const face = h('button', { type: 'button', class: 'card dark flip' }), tools = h('div', { class: 'row' }), speakBox = h('div', {}), info = h('div', { class: 'stack' }), extra = h('div', { class: 'two' });
  const draw = () => {
    const s = list[i], ok = () => st[s.id]?.status === 'active' && !(review && isDue(st[s.id]));
    let back = false;
    const paint = () => {
      face.classList.toggle('done', ok());
      face.replaceChildren(h('span', { class: 'muted' }, `Karta ${i + 1} / ${list.length}${ok() ? ' · O‘zlashtirildi' : ''}`), h('span', { class: 'formula' }, back ? s.meaning[0][0] : s.title), h('span', { class: 'tip' }, back ? s.task[0][0] : 'Ma’nosini ko‘rish uchun bos'));
      const got = list.filter(x => st[x.id]?.status === 'active').length, n = due().length;
      info.replaceChildren(card(h('h2', {}, 'Karta qachon yashil bo‘ladi?'), h('p', {}, `“Bilaman” tugmasi yo‘q. Shu qolip bilan ovozda gap tuzasan, ${state.user.ai ? 'AI tasdiqlasa' : 'qolip eshitilsa'}, karta o‘zlashtirilgan bo‘ladi.`)),
        card(h('h2', {}, 'Holat'), h('div', { class: 'stack mid' }, h('div', { class: 'row between' }, 'O‘zlashtirildi', h('strong', {}, `${got} / ${list.length}`)), bar(got / list.length * 100), h('div', { class: 'row between' }, 'Bugun takrorlash', h('strong', {}, `${n} ta`))), n && !review ? h('div', {}, link('Takrorlash', '#/structures/due')) : '', st[s.id] ? h('p', { class: 'small muted' }, dueText(st[s.id])) : ''));
    };
    face.onclick = () => { back = !back; paint(); };
    const say = () => { const out = h('div', {}), box = h('div', {}); back = true; paint();
      speakBox.replaceChildren(card(h('p', { class: 'q sm' }, s.task[0][0]), box, out));
      again(box, { max: 30, auto: true, silence: 2500, onDone: async r => {
        try {
          const v = await api(`/structures/${s.id}/verify`, { text: r.text });
          if (v.ok) st[s.id] = v.state;
          out.replaceChildren(h('div', { class: 'stack mid' }, h('p', { class: 'note ' + (v.ok ? 'ok' : 'warn') }, v.ok ? `Tasdiqlandi. ${v.feedback}` : `Sen aytding: “${r.text}”. ${v.feedback}`), v.ok ? '' : h('div', {}, btn('Yana aytish', say, 'go'))));
          paint();
        } catch (e) { toast(e.message); }
      } }); };
    paint(); speakBox.replaceChildren();
    tools.replaceChildren(btn('Keyingi karta', () => { i = (i + 1) % list.length; hush(); draw(); }, 'white'), btn('Ovozda gap tuzish', say, 'go'));
    extra.replaceChildren(card(h('h2', {}, 'Qayerda ishlaydi'), h('ul', { class: 'list' }, s.ex.map(([w, e]) => h('li', { class: 'row' }, h('div', { class: 'grow' }, h('span', { class: 'small muted' }, w), h('p', {}, e)), listen(e))))), card(h('h2', {}, 'Shunday ayt'), visual(s.say[0][0]), h('div', {}, listen(plain(s.say[0][0]), 'British', 'Eshitish')), legend()));
  };
  draw();
  return [...top, h('div', { class: 'split' }, h('div', { class: 'stack' }, face, tools, speakBox, extra), info)];
}

// ---------- grammar ----------
const GROUPS = [['ielts', 'IELTS'], ['general', 'General'], ['public', 'Public Speaking']];
export async function grammar([id]) {
  const [all, saved, p] = await Promise.all([content('grammar'), api('/srs/grammar'), api('/progress')]), st = Object.fromEntries(saved.map(s => [s.key, s])), t = all.find(x => x.id === id);
  if (!t) {
    const want = GROUPS.some(g => g[0] === id) ? id : curTrack() === 'multilevel' ? 'ielts' : curTrack();
    return [head('Grammar', 'Qoidani yodlash uchun emas, gapda o‘z-o‘zidan chiqishi uchun.'), pills(GROUPS.map(([k, l]) => [k, l, '#/grammar/' + k]), want), h('div', { class: 'two' }, all.filter(x => x.meta[0].includes(want)).map(x => {
      const last = p.latest.grammar?.[x.id], pct = last ? Math.round(last.correct / last.total * 100) : 0, errs = st[x.id]?.data.errors?.length || 0, auto = st[x.id]?.status === 'automatic';
      return h('section', { class: 'card stack mid' }, h('div', { class: 'stack tight' }, h('h3', {}, x.title), muted(`Qachon: ${x.when[0][0]}`)), h('p', { style: 'font-weight:500' }, x.hear[0][0]), bar(pct), h('div', { class: 'row between' }, h('span', { class: 'small', style: 'font-weight:600' }, errs ? `Nutqingdan ${errs} ta xato keldi` : last ? `Ovozda ${pct}% to‘g‘ri` : 'Boshlanmagan'), link(auto ? 'Takrorlash' : 'Ovozda mashq', '#/grammar/' + x.id, auto ? '' : 'go')));
    }))];
  }
  const names = ['Eshit', 'Ovozda mashq', 'Javobda ishlat'], steps = h('div', {}), at = i => steps.replaceChildren(stepper(names, i));
  const host = h('div', { class: 'stack' }), errors = st[t.id]?.data.errors || [];
  let correct = 0;
  const hear = () => { at(0); host.replaceChildren(card( h('p', { class: 'note' }, t.rule[0][0]), h('ul', { class: 'list' }, t.hear.map(([x]) => h('li', { class: 'row' }, h('p', { class: 'q sm grow' }, x), listen(x)))),
    errors.length ? h('div', { class: 'note warn' }, h('strong', {}, 'O‘z nutqingdagi xatolar'), errors.map(e => h('p', {}, h('s', {}, e.quote), ' → ', h('strong', {}, e.fix)))) : '', h('div', {}, btn('Ovozda mashqni boshlash', () => { correct = 0; drill(0); }, 'go')))); };
  function drill(i) {
    if (i >= t.d.length) return use();
    at(1);
    const [ctx, cue, answers] = t.d[i], hint = h('p', { class: 'small muted' }, 'Tugmani bos va 3 soniya ichida gapira boshla.'), out = h('div', { class: 'stack tight' });
    let tries = 0, late = false;
    const box = h('div', {}), ask = () => { late = false; again(box, { silence: 1500, max: 20, label: 'Aytish', onFirstVoice: ms => { late = ms > 3000; hint.textContent = late ? 'Biroz kech boshlading.' : 'Yaxshi, tez boshlading.'; }, onDone: r => {
      const right = matches(r.text, answers), fast = !late;
      if (right && fast) correct++;
      out.replaceChildren(h('p', { class: 'note ' + (right ? 'ok' : 'warn') }, right ? (fast ? 'To‘g‘ri va tez.' : 'To‘g‘ri, lekin 3 soniyadan kech. Bu safar hisobga o‘tmadi.') : `Sen aytding: “${r.text}”. Namuna: ${answers.split(' / ')[0]}`),
        h('div', { class: 'row' }, listen(answers.split(' / ')[0], 'British', 'Namuna'), !(right && fast) && tries < 1 && btn('Yana bir marta', () => { tries++; out.replaceChildren(); ask(); }), btn(i + 1 < t.d.length ? 'Keyingi' : 'Jonli javobga o‘tish', () => drill(i + 1), 'go')));
    } }); };
    ask();
    host.replaceChildren(card(muted(`Mashq ${i + 1} / ${t.d.length}`), bar((i + 1) / t.d.length * 100), h('p', { class: 'q' }, ctx), muted(cue), hint, box, out));
  }
  function use() {
    at(2);
    const box = h('div', {}), out = h('div', {});
    again(box, { max: 60, onDone: async r => {
      try {
        const v = await api(`/grammar/${t.id}/result`, { correct, total: t.d.length, answer: r.text }), auto = v.status === 'automatic';
        out.replaceChildren(h('div', { class: 'stack' }, h('p', { class: 'note ' + (auto ? 'ok' : 'warn') }, auto ? `Endi o‘z-o‘zidan chiqyapti: mashq ${correct}/${t.d.length} va jonli javobda ham ishlatding.` : `Yana mashq kerak. Mashq: ${correct}/${t.d.length} (80% kerak). Jonli javobda struktura ${v.used ? 'ishlatildi' : 'eshitilmadi'}.`), h('div', { class: 'row' }, btn('Qaytadan', hear), link('Barcha mavzular', '#/grammar'))));
      } catch (e) { toast(e.message); use(); }
    } });
    host.replaceChildren(card(h('div', { class: 'row' }, h('p', { class: 'q grow' }, t.real[0][0]), listen(t.real[0][0])), muted(`Javobingda ${t.title} ishlat.`), box, out));
  }
  hear();
  return [head(t.title, `Qachon: ${t.when[0][0]}`, link('Barcha mavzular', '#/grammar', 'white')), steps, host];
}

// ---------- shadowing ----------
const STEP3 = ['Oldin', 'Gapma-gap, 4 marta', 'Keyin va solishtirish'];
const KINDS = [['all', 'Hammasi'], ['ielts', 'IELTS'], ['general', 'General'], ['public', 'Public Speaking'], ['British', 'British'], ['American', 'American']];
export async function shadowing([id]) {
  const all = await content('shadowing'), t = all.find(x => x.id === id);
  const want = id || (curTrack() === 'multilevel' ? 'ielts' : curTrack());
  if (!t) return [head('Shadowing', `${all.length} ta matn. Eshitasan, takrorlaysan, farqini o‘zing eshitasan.`), pills(KINDS.map(([k, l]) => [k, l, '#/shadowing/' + k]), want),
    h('div', { class: 'cols' }, all.filter(x => want === 'all' || x.meta.includes(want)).map(x => h('a', { class: 'card stack tight', href: '#/shadowing/' + x.id }, h('h3', {}, uz(x)), h('p', { class: 'small muted' }, `${x.title} · ${x.meta[1]} · ${x.l.length} ta gap`))))];
  const accent = t.meta[1], lines = t.l.map(x => x[0]), full = lines.map(plain).join(' '), host = h('div', { class: 'stack' });
  const audio = t.meta[2] && h('audio', { controls: true, src: t.meta[2] });
  let before, stopLoop = () => {};
  const steps = h('div', {}), at = i => steps.replaceChildren(stepper(STEP3, i));
  const read = (i, title, cb) => { at(i); host.replaceChildren(h('section', { class: 'card big stack' }, h('h2', {}, title), h('p', { class: 'read' }, full), mic({ max: 90, label: 'O‘qib yozish', onDone: cb }))); };
  const first = () => read(0, 'Avval matnni o‘zingcha o‘qi', r => { before = r; loop(); });
  function loop() {
    at(1);
    const rows = lines.map((l, i) => {
      const dots = h('div', { class: 'dots', role: 'img', 'aria-label': '0 / 4' }, [0, 1, 2, 3].map(() => h('i', {}))), status = h('span', { class: 'small muted', role: 'status' });
      const b = btn([icon('play'), '4 marta takrorlash'], async () => {
        stopLoop();
        let on = true, rec;
        stopLoop = () => { on = false; rec?.cancel(); hush(); status.textContent = ''; };
        onLeave(stopLoop);
        [...dots.children].forEach(d => d.classList.remove('on'));
        for (let n = 0; n < 4 && on; n++) {
          status.textContent = 'Eshit';
          await speak(plain(l), accent, 0.9);
          if (!on) return;
          status.textContent = 'Endi sen';
          await new Promise(done => { rec = new Recorder({ silence: 1100, transcribe: false, onAutoStop: done }); rec.start().catch(() => setTimeout(done, 1200 + plain(l).length * 70)); setTimeout(done, 9000); });
          rec.cancel();
          if (!on) return;
          dots.children[n].classList.add('on'); dots.setAttribute('aria-label', `${n + 1} / 4`);
          await sleep(250);
        }
        if (on) { status.textContent = 'Tayyor'; if (rows.every(r => r.querySelectorAll('.dots .on').length === 4)) next.classList.add('go'); }
      });
      return h('li', { class: 'stack tight' }, visual(l), h('div', { class: 'row' }, b, listen(plain(l), accent), dots, status));
    });
    const next = btn('Keyingi yozuvga o‘tish', () => { stopLoop(); if (rows.some(r => r.querySelectorAll('.dots .on').length < 4)) return toast('Avval har bir gapni 4 martadan takrorla.'); last(); });
    host.replaceChildren(card(h('h2', {}, 'Eshit va aynan takrorla: ritm, urg‘u, ohang'), legend(), h('ul', { class: 'list' }, rows), h('div', {}, next)));
  }
  const last = () => read(2, 'Endi xuddi shu matnni qayta o‘qi', compare);
  // 70% words heard as written + 30% closeness to a natural 130–165 wpm reading pace.
  const score = r => { const acc = similarity(r.text, full), w = r.metrics.wpm, pace = !w ? null : Math.max(0, 1 - Math.max(0, 130 - w, w - 165) / 100); return { acc: Math.round(acc * 100), total: Math.round((pace == null ? acc : acc * 0.7 + pace * 0.3) * 100) }; };
  function compare(after) {
    const a = score(before), b = score(after), diff = b.total - a.total, col = (title, r, s, dark) => h('section', { class: 'card stack' + (dark ? ' dark' : '') }, h('div', { class: 'row between' }, h('h3', {}, title), h('h3', {}, `${s.total}%`)), bar(s.total), r.url ? h('audio', { controls: true, src: r.url }) : muted('Ovoz yozilmagan'), h('ul', { class: 'small muted' }, [`Matnga mosligi: ${s.acc}%`, `Tezlik: ${r.metrics.wpm || '–'} so‘z/daq (${paceText(r.metrics.wpm)})`, `Uzun pauza: ${r.metrics.pauses}`].map(x => h('li', {}, x))));
    track('shadowing', t.id, { before: a.total, after: b.total, seconds: Math.round(before.seconds + after.seconds) });
    host.replaceChildren(h('p', { class: 'note ' + (diff > 0 ? 'ok' : '') }, diff > 0 ? `O‘sish: +${diff} foiz punkt.` : diff === 0 ? 'Natija o‘zgarmadi. Ikki yozuvni solishtirib eshit.' : `Bu safar ${-diff} punkt past. Sekinroq o‘qib, qayta urinib ko‘r.`), h('div', { class: 'two' }, col('Oldin', before, a), col('Keyin', after, b, true)),
      h('p', { class: 'small muted' }, 'Foiz: so‘zlarning tanilishi (70%) va o‘qish tezligi (30%). Ohangni quloq bilan solishtir.'), h('div', { class: 'row' }, btn('Qayta boshlash', first), link('Boshqa matn', '#/shadowing')));
  }
  first();
  return [head(`Shadowing: ${uz(t)}`, 'Eshitasan, takrorlaysan, farqini o‘zing eshitasan.', link('Barcha matnlar', '#/shadowing', 'white')), steps, audio && h('div', { class: 'card' }, audio), host];
}
