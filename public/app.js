// juru — sisi browser.
// Alur: mikrofon → Web Speech API (teks) → /api/translate (stream) → transkrip + subtitle mengambang.
// Semua teks dari luar ditulis lewat textContent. Tidak ada innerHTML untuk konten.

'use strict';

const TOKEN = document.querySelector('meta[name="juru-token"]').content;

const LANGS = [
  ['en', 'Inggris', 'en-US'], ['id', 'Indonesia', 'id-ID'], ['ja', 'Jepang', 'ja-JP'], ['ko', 'Korea', 'ko-KR'],
  ['zh', 'Mandarin', 'cmn-Hans-CN'], ['ar', 'Arab', 'ar-SA'], ['de', 'Jerman', 'de-DE'], ['fr', 'Prancis', 'fr-FR'],
  ['es', 'Spanyol', 'es-ES'], ['nl', 'Belanda', 'nl-NL'], ['ms', 'Melayu', 'ms-MY'], ['hi', 'Hindi', 'hi-IN'],
  ['ru', 'Rusia', 'ru-RU'], ['pt', 'Portugis', 'pt-BR'], ['th', 'Thai', 'th-TH'], ['vi', 'Vietnam', 'vi-VN'],
  ['tr', 'Turki', 'tr-TR'], ['it', 'Italia', 'it-IT'],
];
const SPEECH_CODE = Object.fromEntries(LANGS.map(([k, , c]) => [k, c]));
const LANG_NAME = Object.fromEntries(LANGS.map(([k, n]) => [k, n]));

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

const ui = {
  from: $('from'), to: $('to'), swap: $('swap'), rec: $('rec'), status: $('status'), meter: $('meter'),
  float: $('float'), exportBtn: $('export'), scroll: $('scroll'), log: $('log'), empty: $('empty'),
  live: $('live'), liveText: $('liveText'), manual: $('manual'), manualText: $('manualText'),
  chips: $('chips'), thread: $('thread'), askForm: $('askForm'), askText: $('askText'), toast: $('toast'),
};

const state = {
  segments: [],          // { id, t, src, dst, note, done, node }
  chat: [],              // { role, content }
  listening: false,
  startedAt: null,
  pip: null,             // jendela subtitle
  buffer: '', flushTimer: null,
  askBusy: false,
};

// ---------- utilitas ----------

function clock() {
  if (!state.startedAt) state.startedAt = Date.now();
  const s = Math.floor((Date.now() - state.startedAt) / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

let toastTimer;
function toast(msg, ms = 4200) {
  ui.toast.textContent = msg; ui.toast.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { ui.toast.hidden = true; }, ms);
}

function setStatus(text, kind = '') { ui.status.textContent = text; ui.status.className = `status ${kind}`; }

function nearBottom() { const s = ui.scroll; return s.scrollHeight - s.scrollTop - s.clientHeight < 140; }
function stick(wasNear) { if (wasNear) ui.scroll.scrollTop = ui.scroll.scrollHeight; }

// POST + baca NDJSON baris per baris.
async function streamPost(url, payload, onDelta, signal) {
  const res = await fetch(url, {
    method: 'POST', signal, credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Juru-Token': TOKEN },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    let msg = `Galat ${res.status}`;
    try { msg = (await res.json()).error || msg; } catch {}
    throw new Error(msg);
  }
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.error) throw new Error(msg.error);
      if (msg.d) onDelta(msg.d);
    }
  }
}

// ---------- bahasa ----------

function fillLangs() {
  for (const sel of [ui.from, ui.to]) for (const [k, n] of LANGS) sel.append(new Option(n, k));
  const saved = JSON.parse(localStorage.getItem('juru.langs') || 'null');
  ui.from.value = saved?.from && SPEECH_CODE[saved.from] ? saved.from : 'en';
  ui.to.value = saved?.to && SPEECH_CODE[saved.to] ? saved.to : 'id';
}
function saveLangs() { localStorage.setItem('juru.langs', JSON.stringify({ from: ui.from.value, to: ui.to.value })); }

ui.from.addEventListener('change', () => { saveLangs(); if (state.listening) restartRecognition(); });
ui.to.addEventListener('change', saveLangs);
ui.swap.addEventListener('click', () => {
  [ui.from.value, ui.to.value] = [ui.to.value, ui.from.value];
  saveLangs(); if (state.listening) restartRecognition();
});

// ---------- transkrip ----------

function addSegment(text) {
  const wasNear = nearBottom();
  ui.empty.hidden = true;
  const seg = { id: crypto.randomUUID(), t: clock(), src: text, dst: '', note: '', done: false };
  const li = el('li', 'seg');
  const body = el('div');
  body.append(el('p', 'src', text), el('p', 'dst'));
  li.append(el('span', 't', seg.t), body, el('p', 'note'));
  seg.node = li;
  ui.log.append(li);
  state.segments.push(seg);
  stick(wasNear);
  translate(seg);
}

function renderSegment(seg) {
  const [dstNode, noteNode] = [seg.node.querySelector('.dst'), seg.node.querySelector('.note')];
  dstNode.textContent = seg.dst; noteNode.textContent = seg.note;
  updateSubtitle();
}

function splitNote(raw) {
  const i = raw.search(/\n?\s*MAKNA:/);
  if (i < 0) return [raw.trim(), ''];
  return [raw.slice(0, i).trim(), raw.slice(i).replace(/^\s*MAKNA:\s*/, '').trim()];
}

async function translate(seg) {
  const context = state.segments.filter((s) => s.done && s !== seg).slice(-4).map(({ src, dst }) => ({ src, dst }));
  let raw = '';
  try {
    await streamPost('/api/translate', { text: seg.src, from: ui.from.value, to: ui.to.value, context }, (d) => {
      const wasNear = nearBottom();
      raw += d; [seg.dst, seg.note] = splitNote(raw);
      renderSegment(seg); stick(wasNear);
    });
    seg.done = true;
    if (!seg.dst) { seg.dst = '—'; renderSegment(seg); }
  } catch (err) {
    seg.node.classList.add('err');
    seg.dst = `tidak terjemah: ${err.message}`; renderSegment(seg);
  }
}

// Potongan "final" dari pengenal suara sering pendek-pendek. Gabungkan sampai ada jeda.
function queueFinal(text) {
  state.buffer = (state.buffer + ' ' + text).trim();
  clearTimeout(state.flushTimer);
  if (state.buffer.length > 240 || /[.?!。？！]$/.test(state.buffer) && state.buffer.length > 60) return flush();
  state.flushTimer = setTimeout(flush, 900);
}
function flush() {
  clearTimeout(state.flushTimer);
  const text = state.buffer.trim(); state.buffer = '';
  if (text) addSegment(text);
}

ui.manual.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = ui.manualText.value.trim();
  if (!text) return;
  ui.manualText.value = '';
  addSegment(text);
});

// ---------- pengenalan suara ----------

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recog = null;

function makeRecognition() {
  const r = new Recognition();
  r.lang = SPEECH_CODE[ui.from.value];
  r.continuous = true;
  r.interimResults = true;
  r.maxAlternatives = 1;

  r.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      if (res.isFinal) queueFinal(res[0].transcript);
      else interim += res[0].transcript;
    }
    const live = (state.buffer + ' ' + interim).trim();
    const wasNear = nearBottom();
    ui.live.hidden = !live;
    ui.liveText.textContent = live;
    if (live) ui.empty.hidden = true;
    stick(wasNear);
    updateSubtitle(live);
  };
  r.onerror = (e) => {
    if (e.error === 'no-speech' || e.error === 'aborted') return;
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { stopListening(); toast('Akses mikrofon ditolak. Izinkan di ikon gembok pada address bar.'); return; }
    if (e.error === 'network') { setStatus('jaringan putus', 'err'); return; }
    if (e.error === 'language-not-supported') { stopListening(); toast(`Browser ini belum bisa mendengar bahasa ${LANG_NAME[ui.from.value]}.`); return; }
    setStatus(e.error, 'err');
  };
  // Chrome menghentikan pengenalan setelah hening; nyalakan lagi selama masih mendengar.
  r.onend = () => { if (state.listening && recog === r) setTimeout(() => { if (state.listening && recog === r) try { r.start(); } catch {} }, 200); };
  return r;
}

function restartRecognition() {
  flush();
  const old = recog; recog = null; try { old?.abort(); } catch {}
  recog = makeRecognition();
  try { recog.start(); } catch {}
  setStatus(`mendengar · ${LANG_NAME[ui.from.value].toLowerCase()}`, 'on');
}

async function startListening() {
  if (!Recognition) { toast('Browser ini tidak punya pengenal suara. Pakai Chrome atau Edge di komputer.'); return; }
  state.listening = true;
  ui.rec.setAttribute('aria-pressed', 'true'); ui.rec.querySelector('.label').textContent = 'Berhenti';
  restartRecognition();
  startMeter();
}

function stopListening() {
  state.listening = false;
  const r = recog; recog = null; try { r?.stop(); } catch {}
  flush();
  ui.live.hidden = true; ui.liveText.textContent = '';
  ui.rec.setAttribute('aria-pressed', 'false'); ui.rec.querySelector('.label').textContent = 'Dengarkan';
  setStatus('siap');
  stopMeter();
}

ui.rec.addEventListener('click', () => (state.listening ? stopListening() : startListening()));

// ---------- meter level: bukti bahwa audio rapat benar-benar terdengar ----------

let meter = null;
async function startMeter() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } });
    const ctx = new AudioContext(); const an = ctx.createAnalyser(); an.fftSize = 256;
    ctx.createMediaStreamSource(stream).connect(an);
    const data = new Uint8Array(an.frequencyBinCount); const bars = [...ui.meter.children];
    meter = { stream, ctx, raf: 0 };
    ui.meter.classList.add('on');
    const tick = () => {
      an.getByteTimeDomainData(data);
      let peak = 0; for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
      const lvl = Math.min(1, peak / 64);
      bars.forEach((b, i) => { b.style.height = `${4 + Math.max(0, lvl * 14 - Math.abs(i - 2) * 3)}px`; });
      meter.raf = requestAnimationFrame(tick);
    };
    tick();
  } catch { /* meter hanya hiasan; pengenal suara tetap jalan */ }
}
function stopMeter() {
  if (!meter) return;
  cancelAnimationFrame(meter.raf); meter.stream.getTracks().forEach((t) => t.stop()); meter.ctx.close();
  meter = null; ui.meter.classList.remove('on');
  [...ui.meter.children].forEach((b) => { b.style.height = ''; });
}

// ---------- subtitle mengambang di atas Zoom ----------

function updateSubtitle(live) {
  const w = state.pip; if (!w) return;
  const done = state.segments.filter((s) => s.dst);
  const now = done.at(-1); const prev = done.at(-2);
  w.document.querySelector('.sub-prev').textContent = prev?.dst || '';
  w.document.querySelector('.sub-now').textContent = now?.dst || '';
  w.document.querySelector('.sub-src').textContent = live ?? (state.listening ? ui.liveText.textContent : '') ?? '';
}

async function toggleFloat() {
  if (state.pip) { state.pip.close(); return; }
  if (!('documentPictureInPicture' in window)) {
    toast('Subtitle mengambang butuh Chrome atau Edge versi 116 ke atas.'); return;
  }
  const w = await documentPictureInPicture.requestWindow({ width: 460, height: 190 });
  const link = w.document.createElement('link'); link.rel = 'stylesheet'; link.href = new URL('/app.css', location.href).href;
  w.document.head.append(link);
  w.document.title = 'juru · subtitle';
  w.document.body.className = 'pip';
  w.document.body.append($('subtitleTpl').content.cloneNode(true));
  state.pip = w; ui.float.setAttribute('aria-pressed', 'true');
  w.addEventListener('pagehide', () => { state.pip = null; ui.float.setAttribute('aria-pressed', 'false'); });
  updateSubtitle();
}
ui.float.addEventListener('click', () => toggleFloat().catch((e) => toast(e.message)));

// ---------- tanya ----------

function addMsg(role, text) {
  const p = el('p', `msg ${role === 'user' ? 'me' : 'ai'}`, text);
  ui.thread.append(p); ui.thread.scrollTop = ui.thread.scrollHeight;
  return p;
}

async function ask(question) {
  question = question.trim();
  if (!question || state.askBusy) return;
  state.askBusy = true; ui.askForm.querySelector('.send').disabled = true;

  addMsg('user', question);
  const out = addMsg('assistant', ''); out.classList.add('wait');
  // Sertakan juga yang sedang diucapkan, supaya "barusan dia bilang apa" bisa dijawab.
  const transcript = state.segments.map(({ t, src, dst }) => ({ t, src, dst }));
  const pending = (state.buffer + ' ' + (state.listening ? ui.liveText.textContent : '')).trim();
  if (pending) transcript.push({ t: clock(), src: pending, dst: '' });

  let answer = '';
  try {
    await streamPost('/api/ask', {
      question, transcript, history: state.chat, from: ui.from.value, to: ui.to.value,
    }, (d) => { answer += d; out.textContent = answer; ui.thread.scrollTop = ui.thread.scrollHeight; });
    state.chat.push({ role: 'user', content: question }, { role: 'assistant', content: answer });
  } catch (err) {
    out.classList.add('err'); out.textContent = err.message;
  } finally {
    out.classList.remove('wait');
    state.askBusy = false; ui.askForm.querySelector('.send').disabled = false;
  }
}

ui.askForm.addEventListener('submit', (e) => { e.preventDefault(); const q = ui.askText.value; ui.askText.value = ''; autoGrow(); ask(q); });
ui.askText.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ui.askForm.requestSubmit(); } });
const autoGrow = () => { ui.askText.style.height = 'auto'; ui.askText.style.height = `${Math.min(160, ui.askText.scrollHeight)}px`; };
ui.askText.addEventListener('input', autoGrow);
ui.chips.addEventListener('click', (e) => { const q = e.target.closest('button')?.dataset.q; if (q) ask(q); });

// ---------- simpan transkrip ----------

ui.exportBtn.addEventListener('click', () => {
  if (!state.segments.length) { toast('Belum ada transkrip untuk disimpan.'); return; }
  const head = `juru — transkrip rapat\n${new Date().toLocaleString('id-ID')}\n${LANG_NAME[ui.from.value]} → ${LANG_NAME[ui.to.value]}\n\n`;
  const body = state.segments.map((s) => `[${s.t}] ${s.src}\n        ${s.dst}${s.note ? `\n        (makna: ${s.note})` : ''}`).join('\n\n');
  const qa = state.chat.length ? '\n\n— tanya jawab —\n\n' + state.chat.map((m) => `${m.role === 'user' ? 'T' : 'J'}: ${m.content}`).join('\n\n') : '';
  const url = URL.createObjectURL(new Blob([head + body + qa + '\n'], { type: 'text/plain;charset=utf-8' }));
  const a = el('a'); a.href = url; a.download = `juru-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.txt`;
  a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
});

// ---------- pintasan ----------

document.addEventListener('keydown', (e) => {
  if (e.altKey && e.code === 'KeyR') { e.preventDefault(); ui.rec.click(); }
  if (e.altKey && e.code === 'KeyF') { e.preventDefault(); ui.float.click(); }
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); ui.askText.focus(); }
});

window.addEventListener('beforeunload', (e) => { if (state.segments.length) { e.preventDefault(); } });

fillLangs();
if (!Recognition) setStatus('tanpa pengenal suara', 'err');
