import { h, api, btn, card, muted, head, content, state, isDue, dueText, toast, pair, uz } from '../core.js';
import { listen, again, saidWord } from '../speech.js';

export async function vocab() {
  const [topics, saved] = await Promise.all([content('vocab'), api('/srs/vocab')]), st = Object.fromEntries(saved.map(s => [s.key, s]));
  const due = saved.filter(s => s.status === 'queued' || isDue(s)), active = saved.filter(s => s.status === 'active'), host = h('div', { class: 'stack' });
  const reload = () => dispatchEvent(new Event('hashchange'));
  const fromTopic = t => { const ws = t.w.map(([word, meaning, example]) => ({ word, meaning, example })), fresh = ws.filter(w => st[w.word.toLowerCase()]?.status !== 'active'); return (fresh.length ? fresh : ws).slice(0, 6); };
  const tile = w => h('div', { class: 'word' }, h('strong', {}, w.word), h('span', { class: 'small muted' }, w.meaning));
  const session = (title, words, questions) => {
    const tiles = words.map(tile), hit = new Set(), box = h('div', {}), out = h('div', {}), ask = h('div', { class: 'row' });
    let qi = 0;
    const light = text => words.forEach((w, i) => { if (!hit.has(i) && saidWord(w.word, text)) { hit.add(i); tiles[i].classList.add('on'); } });
    const turn = () => {
      const q = questions[qi % questions.length];
      ask.replaceChildren(h('p', { class: 'q sm grow' }, q), listen(q));
      again(box, { max: 120, onText: light, onDone: async r => {
        light(r.text);
        try {
          const a = (await api('/vocab/activate', { text: r.text, words })).activated, left = words.length - hit.size;
          out.replaceChildren(h('div', { class: 'stack mid' }, h('p', { class: 'note ' + (a.length ? 'ok' : 'warn') }, a.length ? `Gapda ishlatding: ${a.map(x => x.key).join(', ')}.` : 'Bu so‘zlar eshitilmadi. Ularni gap ichida ayt.', left ? ` Yana ${left} ta qoldi.` : ' Hammasi tayyor!'), h('div', { class: 'row' }, left ? btn('Keyingi savol', () => { qi++; out.replaceChildren(); turn(); }, 'go') : '', btn('Tugatish', reload))));
        } catch (e) { toast(e.message); turn(); }
      } });
    };
    turn();
    host.replaceChildren(h('section', { class: 'card big stack' }, h('h2', {}, title), h('div', { class: 'words' }, tiles), ask, box, out));
    scrollTo(0, 0);
  };
  const plainQ = words => words.map(w => `Tell a short true story or give an opinion using "${w.word}".`);
  const makeQ = async words => { if (!state.user.ai) return plainQ(words); try { const r = await api('/ai/questions', { words: words.map(w => w.word) }); return r.items.length ? r.items.map(x => x.question) : plainQ(words); } catch (e) { toast(e.message); return plainQ(words); } };
  const own = h('textarea', { placeholder: 'deadline, look forward to', 'aria-label': 'O‘z so‘zlarim' });
  const gen = btn('Savol tuzish', async () => {
    const words = [...new Set(own.value.split(/[,\n;]/).map(x => x.trim()).filter(Boolean))].map(word => ({ word, meaning: '', example: '' }));
    if (!words.length || words.length > 15) return toast('1 tadan 15 tagacha so‘z yoz, vergul bilan ajrat.');
    if (words.some(w => !/[a-z]/i.test(w.word) || w.word.length > 80)) return toast('So‘zlarni inglizcha yoz.');
    gen.disabled = true;
    try { await api('/vocab/queue', { source: 'O‘z so‘zlarim', words }); session('O‘z so‘zlarim', words, await makeQ(words)); } catch (e) { toast(e.message); }
    gen.disabled = false;
  }, 'ink');
  // Today's set: words waiting in the queue first, otherwise the first topic with fresh words.
  const fresh = topics.find(t => t.w.some(w => st[w[0].toLowerCase()]?.status !== 'active')) || topics[0];
  const today = due.length ? due.slice(-6).map(s => ({ word: s.data.word || s.key, meaning: s.data.meaning || '', example: s.data.example || '' })) : fromTopic(fresh);
  const go = btn('Shu so‘zlar bilan gapirish', async () => { go.disabled = true; session('Bugungi so‘zlar', today, due.length ? await makeQ(today) : fresh.q.map(x => x[0])); }, 'go');
  host.append(h('div', { class: 'split' }, h('div', { class: 'stack' }, card(h('h2', {}, `Bugun faollashtiramiz: ${today.length} ta so‘z`), h('div', { class: 'words' }, today.map(tile)), h('div', {}, go)),
    card(h('h2', {}, 'Mavzu bo‘yicha so‘zlar'), h('ul', { class: 'list' }, topics.map(t => h('li', { class: 'row' }, h('div', { class: 'grow' }, h('strong', {}, uz(t)), h('p', { class: 'small muted' }, `${t.w.filter(w => st[w[0].toLowerCase()]?.status === 'active').length} / ${t.w.length} gapda ishlatildi`)), btn('Gapirish', () => session(uz(t), fromTopic(t), t.q.map(x => x[0])))))))),
  h('div', { class: 'stack' }, card(h('h2', {}, 'Holat'), h('ul', { class: 'list' }, pair('Gapda ishlatildi', `${active.length} ta`), pair('Takrorlash kerak', `${due.length} ta`)), saved.length ? h('details', {}, h('summary', {}, 'Barcha so‘zlarim'), h('ul', { class: 'list', style: 'margin-top:12px' }, saved.map(s => h('li', {}, h('strong', {}, s.data.word || s.key), h('span', { class: 'muted' }, s.data.meaning ? ' · ' + s.data.meaning : ''), h('p', { class: 'small muted' }, s.status === 'active' ? dueText(s) || 'Gapda ishlatildi' : 'Navbatda'))))) : ''),
    card(h('h2', {}, 'O‘z so‘zlarim'), h('p', {}, state.user.ai ? 'So‘zlarni yoz, AI savol tuzadi' : 'So‘zlarni yoz, ular bilan gapirasan'), own, gen))));
  return [head('Vocabulary', 'So‘zni bilish yetmaydi. Gapda ishlatsang, seniki bo‘ladi.'), host];
}
