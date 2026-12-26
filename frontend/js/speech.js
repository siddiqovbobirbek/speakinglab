// Voice engine: examiner voice (browser TTS), recording, live transcript, pause and pace measurement.
import { h, btn, icon, api, state, onLeave, toast } from './core.js';

// ---- text tools ----
export const clean = s => s.toLowerCase().replace(/’/g, "'").replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();
export function saidWord(word, text) { // keep in step with said_word() in backend/main.py
  const w = clean(word), t = clean(text);
  if (!w) return false;
  const cut = w.length > 3 && 'ey'.includes(w.at(-1));
  const ends = cut ? '(e|es|ed|ing|y|ies|ied|ying)' : '(s|es|ed|d|ing)?';
  return new RegExp(`(^| )${cut ? w.slice(0, -1) : w}${ends}( |$)`).test(t);
}
const tokens = s => clean(s).replace(/can't|cannot/g, 'can not').replace(/won't/g, 'will not').replace(/n't\b/g, ' not').replace(/'ll\b/g, ' will').replace(/'ve\b/g, ' have')
  .replace(/'re\b/g, ' are').replace(/'m\b/g, ' am').replace(/'s\b/g, ' is').replace(/'d\b/g, " 'd").split(' ').filter(Boolean);
const same = (a, b) => a === b || (a === "'d" && /^(would|had)$/.test(b)) || (b === "'d" && /^(would|had)$/.test(a));
export function similarity(a, b) { // shared words in order, as a share of the longer sentence
  const x = tokens(a), y = tokens(b);
  let prev = Array(y.length + 1).fill(0);
  for (const w of x) {
    const row = [0];
    y.forEach((v, j) => row.push(same(w, v) ? prev[j] + 1 : Math.max(prev[j + 1], row[j])));
    prev = row;
  }
  return prev[y.length] / Math.max(x.length, y.length, 1);
}
export const matches = (said, answers, min = 0.9) => answers.split(' / ').some(a => similarity(said, a) >= min);

export function measure(text, seconds, pauses = 0) {
  const words = clean(text).split(' ').filter(Boolean);
  const fillers = words.filter(w => /^(um+|uh+|er+|erm|hmm+)$/.test(w)).length + (text.match(/\byou know\b/gi) || []).length;
  let repeats = 0;
  words.forEach((w, i) => { if (i && w === words[i - 1]) repeats++; });
  return { seconds: Math.round(seconds), words: words.length, wpm: seconds >= 3 ? Math.round(words.length / seconds * 60) : 0, pauses, fillers, repeats };
}
export const paceText = wpm => !wpm ? 'O‘lchanmadi' : wpm < 90 ? 'Sekin' : wpm <= 165 ? 'Tabiiy tezlik' : 'Juda tez';

// ---- voice ----
const LANG = { British: 'en-GB', American: 'en-US', Australian: 'en-AU' };
let voices = [];
const loadVoices = () => { voices = speechSynthesis.getVoices(); };
if ('speechSynthesis' in window) { loadVoices(); speechSynthesis.addEventListener('voiceschanged', loadVoices); }
export const hasVoice = accent => voices.some(v => v.lang.replace('_', '-') === LANG[accent]);
export const hush = () => { if ('speechSynthesis' in window) speechSynthesis.cancel(); };
export function speak(text, accent = 'British', rate = 0.95) {
  if (!('speechSynthesis' in window)) return Promise.resolve();
  hush();
  return new Promise(done => {
    const u = new SpeechSynthesisUtterance(text);
    const lang = LANG[accent];
    const fit = voices.filter(v => v.lang.replace('_', '-') === lang);
    u.voice = fit.find(v => /natural|google|online/i.test(v.name)) || fit[0] || voices.find(v => v.lang.startsWith('en')) || null;
    u.lang = u.voice?.lang || lang;
    u.rate = rate;
    const limit = setTimeout(done, 4000 + text.length * 110); // some browsers never fire "end"
    u.onend = u.onerror = () => { clearTimeout(limit); done(); };
    speechSynthesis.speak(u);
  });
}
export const listen = (text, accent, label) => btn(label ? [icon('play'), label] : icon('play'), () => speak(text, accent), label ? '' : 'icon-b', { 'aria-label': label ? null : 'Tinglash' });

// The start of a recording as base64 WAV (16 kHz mono), the format the pronunciation model accepts.
export async function toWav(blob, seconds = 30) {
  const rate = 16000, probe = new OfflineAudioContext(1, 1, rate), audio = await probe.decodeAudioData(await blob.arrayBuffer());
  const ctx = new OfflineAudioContext(1, Math.max(1, Math.floor(Math.min(seconds, audio.duration) * rate)), rate), src = ctx.createBufferSource();
  src.buffer = audio; src.connect(ctx.destination); src.start();
  const pcm = (await ctx.startRendering()).getChannelData(0), out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (at, s) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  str(0, 'RIFF'); out.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, pcm.length * 2, true);
  pcm.forEach((v, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
  const bytes = new Uint8Array(out.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(bin);
}

// ---- recorder ----
export class Recorder {
  constructor({ onText, onLevel, onFirstVoice, onAutoStop, silence = 0, transcribe = true } = {}) {
    Object.assign(this, { onText, onLevel, onFirstVoice, onAutoStop, silence, transcribe, text: '', pauses: 0, levels: [] });
  }
  async start() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Bu brauzerda mikrofon ishlamaydi.');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    if (this.cancelled) { stream.getTracks().forEach(t => t.stop()); return; }
    this.stream = stream;
    this.chunks = [];
    this.media = new MediaRecorder(this.stream);
    this.media.ondataavailable = e => e.data.size && this.chunks.push(e.data);
    this.media.start(1000);
    this.t0 = performance.now();
    this.listenLevels();
    if (this.transcribe) this.recognise();
  }
  listenLevels() {
    this.ctx = new AudioContext();
    const node = this.ctx.createAnalyser(), buf = new Float32Array(node.fftSize = 1024);
    this.ctx.createMediaStreamSource(this.stream).connect(node);
    let floor = 0.01, last = 0;
    this.timer = setInterval(() => {
      node.getFloatTimeDomainData(buf);
      const rms = Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / buf.length), now = performance.now();
      floor = rms < floor ? rms * 0.3 + floor * 0.7 : floor * 1.002; // follow the room's background noise
      this.levels.push(rms);
      this.onLevel?.(rms);
      if (rms > Math.max(0.012, Math.min(floor * 2.5, 0.05))) {
        if (!last) { this.firstVoice = now - this.t0; this.onFirstVoice?.(this.firstVoice); }
        else if (now - last > 800) this.pauses++;
        last = now;
      } else if (this.silence && last && now - last > this.silence) { clearInterval(this.timer); this.onAutoStop?.(); }
    }, 50);
  }
  recognise() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    const r = this.sr = new SR();
    let done = '';
    r.lang = 'en-US'; r.continuous = true; r.interimResults = true;
    r.onresult = e => {
      let live = '';
      for (let i = e.resultIndex; i < e.results.length; i++) e.results[i].isFinal ? done += e.results[i][0].transcript + ' ' : live += e.results[i][0].transcript;
      this.text = (done + live).trim();
      this.onText?.(this.text);
    };
    r.onerror = e => { if (['not-allowed', 'service-not-allowed', 'network'].includes(e.error)) this.sr = null; };
    r.onend = () => { if (this.sr && !this.stopping) { try { r.start(); } catch { this.sr = null; } } else this.srDone?.(); };
    try { r.start(); } catch { this.sr = null; }
  }
  release() {
    clearInterval(this.timer);
    this.stream?.getTracks().forEach(t => t.stop());
    if (this.ctx?.state !== 'closed') this.ctx?.close();
  }
  cancel() {
    this.cancelled = this.stopping = true;
    this.sr?.abort();
    this.release();
  }
  async stop() {
    this.stopping = true;
    const seconds = (performance.now() - this.t0) / 1000;
    await Promise.all([
      new Promise(r => { this.media.onstop = r; this.media.stop(); }),
      this.sr && new Promise(r => { this.srDone = r; setTimeout(r, 1500); try { this.sr.stop(); } catch { r(); } }),
    ]);
    this.release();
    const blob = new Blob(this.chunks, { type: this.media.mimeType || 'audio/webm' });
    let text = this.text;
    if (this.transcribe && state.user?.ai) {
      const form = new FormData();
      form.append('file', blob, 'speech');
      try { text = (await api('/ai/transcribe', form)).text || text; } catch (e) { toast(e.message); }
    }
    return { blob, peaks: peaksOf(this.levels), url: URL.createObjectURL(blob), text, seconds, firstVoice: this.firstVoice, metrics: measure(text, seconds, this.pauses) };
  }
}

const SHAPE = [18, 34, 70, 30, 12, 48, 84, 58, 24, 12, 74, 92, 44, 24, 12, 58, 84, 38, 20, 34, 16];
export const wave = (levels = SHAPE, hot = false) => h('div', { class: 'wave' + (hot ? ' hot' : ''), 'aria-hidden': 'true' }, levels.map(v => h('i', { style: `height:${v}%` })));
function peaksOf(levels, n = 22) { // the recording's outline, scaled to its own loudest moment
  const size = Math.max(1, Math.ceil(levels.length / n)), out = [];
  for (let i = 0; i < levels.length; i += size) out.push(Math.max(...levels.slice(i, i + size)));
  const top = Math.max(...out, 0.001);
  return out.map(v => +(v / top).toFixed(2));
}
const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/* Microphone panel. Calls onDone({text, url, blob, peaks, seconds, metrics, typed}).
   target: seconds shown on the countdown; recording itself runs on to max, so nobody is cut off mid-sentence.
   When speech cannot be turned into text here, the learner types what they said, so no module is a dead end. */
export function mic({ onDone, onText, onFirstVoice, target = 0, max = 120, auto = false, label = 'Gapirish', silence = 0 }) {
  const bars = wave(), live = h('p', { class: 'live-text' }), status = h('p', { class: 'small muted', role: 'status' }), clock = target ? h('div', { class: 'clock', role: 'timer' }, mmss(target)) : '';
  const go = btn(label, start, 'go'), stopB = btn('Tugatdim', stop, 'go', { hidden: true });
  const box = h('div', { class: 'mic' }, bars, clock, live, go, stopB, status);
  const levels = Array(bars.children.length).fill(0);
  let rec, limit, tick, gone = false;
  const calm = () => { clearTimeout(limit); clearInterval(tick); };
  onLeave(() => { gone = true; calm(); rec?.cancel(); });

  function type(msg, base = {}) {
    const area = h('textarea', { placeholder: 'Aytgan gapingni inglizcha yoz', 'aria-label': 'Aytgan gaping' });
    box.classList.remove('live');
    box.replaceChildren(h('p', {}, msg), base.url ? h('audio', { controls: true, src: base.url }) : '', area, btn('Davom etish', () => {
      const text = area.value.trim();
      if (!text) return toast('Avval aytgan gapingni yoz.');
      onText?.(text);
      onDone({ seconds: 0, ...base, text, typed: true, metrics: measure(text, base.seconds || 0, base.metrics?.pauses) });
    }, 'go'));
  }
  async function start() {
    if (rec) return;
    hush();
    go.disabled = true;
    rec = new Recorder({ silence, onFirstVoice, onAutoStop: stop, onText: t => { live.textContent = t; onText?.(t); },
      onLevel: v => { levels.push(v); levels.shift(); levels.forEach((x, i) => { bars.children[i].style.height = Math.min(100, x * 650) + '%'; }); } });
    try { await rec.start(); } catch (e) {
      rec = null;
      return type(e.name === 'NotAllowedError' ? 'Mikrofonga ruxsat berilmagan. Brauzer sozlamasida ruxsat ber yoki ovoz chiqarib aytib, matnini yoz.' : 'Mikrofon topilmadi. Ovoz chiqarib ayt va matnini yoz.');
    }
    if (gone) return rec.cancel();
    go.hidden = true; stopB.hidden = false;
    box.classList.add('live');
    status.textContent = 'Seni eshityapman.';
    limit = setTimeout(stop, max * 1000);
    if (target) { const t0 = Date.now(); tick = setInterval(() => { const left = target - Math.floor((Date.now() - t0) / 1000); clock.textContent = mmss(Math.max(0, left)); if (left <= 0) status.textContent = 'Fikringni yakunla.'; }, 250); }
  }
  async function stop() {
    if (!rec || rec.stopping) return;
    calm();
    stopB.disabled = true;
    status.textContent = 'Javobing matnga o‘girilyapti…';
    const r = await rec.stop();
    onLeave(() => URL.revokeObjectURL(r.url));
    if (gone) return;
    rec = null;
    if (!r.text) return type('Ovozing yozildi, lekin matnga o‘girilmadi. Eshit va aytganingni yoz.', r);
    box.classList.remove('live');
    stopB.hidden = true; status.textContent = '';
    live.textContent = r.text;
    onDone(r);
  }
  if (auto) start();
  return box;
}
export const again = (host, opts) => host.replaceChildren(mic(opts));
