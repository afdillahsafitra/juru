// juru — content script untuk Zoom Web & Google Meet.
// Semua frame: membaca caption rapat dan memotongnya jadi kalimat.
// Frame utama: subtitle terjemahan, mode suara (mikrofon), saran jawaban, dan panel Tanya.
// Semua teks ditulis lewat textContent; UI hidup di Shadow DOM tertutup.

(() => {
  'use strict';
  if (window.__juruLoaded) return;
  window.__juruLoaded = true;

  const IS_TOP = window === window.top;
  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };

  // ======================================================================
  // 1. Pembaca caption (jalan di semua frame)
  // ======================================================================

  // Tebakan elemen caption Zoom Web. Zoom bisa mengubah tampilannya;
  // kalau tebakan gagal, pengguna bisa menunjuk caption-nya sendiri.
  const IS_MEET = location.hostname === 'meet.google.com';
  const CANDIDATES = IS_MEET ? [
    // Google Meet: satu elemen teks per pembicara; ambil yang terakhir.
    '.ygicle', '[jsname="tgaKEf"]', '.bh44bd', '.iTTPOb',
    '[role="region"][aria-label*="aption" i] [jsname] > span',
  ] : [
    '#live-transcription-subtitle',
    '[class*="live-transcription-subtitle__box"]',
    '[class*="live-transcription-subtitle"]',
    '[class*="closed-caption"]',
    '[class*="caption-text"]',
    '[class*="subtitle__item"]',
  ];

  let customSelector = null;
  const q = (sel) => { try { return document.querySelector(sel); } catch { return null; } };
  // Elemen terakhir yang berisi teks (Meet menumpuk baris caption).
  const lastWithText = (sel) => {
    let all; try { all = document.querySelectorAll(sel); } catch { return null; }
    for (let i = all.length - 1; i >= 0; i--) if (norm(all[i].innerText || all[i].textContent)) return all[i];
    return null;
  };
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const keyOf = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

  function findCaption() {
    if (customSelector) { const e = lastWithText(customSelector) || q(customSelector); if (e) return e; }
    for (const s of CANDIDATES) { const e = lastWithText(s); if (e) return e; }
    return null;
  }

  const reader = { committed: [], pending: '', last: '', idle: 0, found: false, spaced: true };

  // Bahasa tanpa spasi (Jepang, Mandarin, Thai) dipotong per karakter.
  function tokens(text) { reader.spaced = /\s/.test(text) || text.length < 12; return reader.spaced ? text.split(' ') : [...text]; }
  const join = (arr) => arr.join(reader.spaced ? ' ' : '');

  // Caption Zoom bergulir: kalimat lama tetap tampil sementara kata baru masuk.
  // Ambil hanya bagian setelah ekor teks yang sudah dikirim.
  function freshTokens(text) {
    const toks = tokens(text);
    const tail = reader.committed.slice(-16);
    if (!tail.length) return toks;
    const tk = toks.map(keyOf); const tl = tail.map(keyOf);
    const minK = Math.min(3, tl.length);
    for (let k = Math.min(tl.length, tk.length); k >= minK; k--) {
      const needle = tl.slice(-k).join('\u0001');
      for (let j = tk.length - k; j >= 0; j--) {
        if (tk.slice(j, j + k).join('\u0001') === needle) return toks.slice(j + k);
      }
    }
    return toks;
  }

  function emit(kind, text) {
    if (IS_TOP) { onCaption(kind, text); return; }
    if (!alive()) return;
    try { chrome.runtime.sendMessage({ type: 'juru-cap', kind, text }).catch(() => {}); } catch {}
  }

  function readCaption() {
    const el = findCaption();
    if (!el) {
      if (reader.found) { reader.found = false; commit(); emit('status', 'lost'); }
      return;
    }
    if (!reader.found) { reader.found = true; emit('status', 'found'); }
    const text = norm(el.innerText || el.textContent).slice(0, 3000);
    if (text === reader.last) return;
    reader.last = text;
    if (!text) { commit(); return; }

    reader.pending = join(freshTokens(text)).trim();
    if (reader.pending) emit('live', reader.pending);
    clearTimeout(reader.idle);
    reader.idle = setTimeout(commit, 1400); // jeda bicara = akhir kalimat
    if (reader.pending.length > 280) commit();
  }

  function commit() {
    clearTimeout(reader.idle);
    const p = reader.pending.trim(); reader.pending = '';
    if (!p) return;
    reader.committed.push(...tokens(p));
    if (reader.committed.length > 80) reader.committed.splice(0, reader.committed.length - 80);
    emit('seg', p);
  }

  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return; scheduled = true;
    setTimeout(() => { scheduled = false; readCaption(); }, 120);
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
  setInterval(readCaption, 1000);

  const SEL_KEY = 'captionSelector';
  chrome.storage.local.get(SEL_KEY).then((r) => { customSelector = r[SEL_KEY]?.[location.host] || null; });
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === 'local' && ch[SEL_KEY]) { customSelector = ch[SEL_KEY].newValue?.[location.host] || null; reader.last = ''; }
  });

  if (!IS_TOP) return;

  // ======================================================================
  // 2. Overlay (hanya frame utama)
  // ======================================================================

  const L = JURU_LANGS; // eslint-disable-line no-undef
  const langOptions = (withAuto) => [
    ...(withAuto ? [h('option', { value: 'auto' }, L.name('auto'))] : []),
    ...L.list.map((l) => h('option', { value: l.code }, l.name)),
  ];

  const state = {
    from: 'auto', to: 'id',
    segments: [], chat: [], live: '',
    captionsSeen: false, askBusy: false, built: false, shown: false, picking: false,
    listening: false, autoSuggest: false, suggestBusy: false, lastAutoSuggest: 0, composeTarget: '',
  };

  function h(tag, attrs = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else if (v != null && v !== false) e.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  }
  function icon(d) {
    const NS = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
    for (const part of d.split('|')) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', part); s.append(p); }
    return s;
  }
  const I = {
    ask: 'M5 5h14v10H9l-4 4V5Z',
    min: 'M6 12h12',
    max: 'M7 14l5-5 5 5',
    close: 'M6 6l12 12M18 6 6 18',
    mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z|M5 11a7 7 0 0 0 14 0M12 18v3',
    pen: 'M4 20h4L19 9l-4-4L4 16v4Z|M13.5 6.5l4 4',
    bulb: 'M9 18h6M10 21h4|M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3Z',
    send: 'M5 12h13m0 0-5-5m5 5-5 5',
    target: 'M12 3v4M12 17v4M3 12h4M17 12h4|M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
    chev: 'M8 10l4 4 4-4',
  };

  let host, root, ui = {};

  function build() {
    if (state.built) return;
    state.built = true;

    host = document.createElement('juru-overlay');
    const shadow = host.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet(); sheet.replaceSync(JURU_CSS); // eslint-disable-line no-undef
    shadow.adoptedStyleSheets = [sheet];
    root = h('div', { class: 'root' });
    shadow.append(root);

    // ---- kartu subtitle ----
    // Kepala kartu: identitas + bahasa di kiri, alat di kanan. "Saran jawaban" aksi utama.
    const lbl = (t) => h('span', { class: 'lbl' }, t);
    ui.dot = h('span', { class: 'dot', 'aria-hidden': 'true' });
    ui.pair = h('span', { class: 'pair' });
    ui.langBtn = h('button', { class: 'btn lang full', type: 'button', title: 'Atur bahasa', 'aria-pressed': 'false', onclick: () => toggleLangs() }, ui.pair, icon(I.chev));
    ui.micBtn = h('button', { class: 'btn mic', type: 'button', title: 'Dengarkan lewat mikrofon, tanpa caption', 'aria-label': 'Suara', 'aria-pressed': 'false', onclick: () => toggleVoice() }, icon(I.mic), h('span', { class: 'lbl on-lbl' }, 'Mendengar'));
    ui.typeBtn = h('button', { class: 'btn', type: 'button', title: 'Ketik, langsung diterjemahkan', 'aria-pressed': 'false', onclick: () => toggleCompose() }, icon(I.pen), lbl('Ketik'));
    ui.askBtn = h('button', { class: 'btn', type: 'button', title: 'Tanya tentang rapat', 'aria-pressed': 'false', onclick: () => toggleAsk() }, icon(I.ask), lbl('Tanya'));
    ui.sugBtn = h('button', { class: 'btn primary', type: 'button', title: 'Tiga pilihan balasan untuk poin terakhir', onclick: () => suggest() }, icon(I.bulb), lbl('Saran jawaban'));
    ui.miniBtn = h('button', { class: 'btn icon', type: 'button', title: 'Perkecil', 'aria-label': 'Perkecil', onclick: () => toggleMini() }, icon(I.min));
    ui.tools = h('div', { class: 'tools full', role: 'toolbar', 'aria-label': 'Alat Juru' }, ui.micBtn, ui.typeBtn, ui.askBtn, ui.sugBtn);
    ui.head = h('div', { class: 'head' }, ui.dot, h('span', { class: 'word' }, 'juru'), ui.langBtn, h('span', { class: 'spacer' }), ui.tools, ui.miniBtn);

    ui.from = h('select', {}, langOptions(true));
    ui.to = h('select', {}, langOptions(false));
    ui.from.addEventListener('change', saveLangs); ui.to.addEventListener('change', saveLangs);
    ui.auto = h('input', { type: 'checkbox' });
    ui.auto.addEventListener('change', () => { state.autoSuggest = ui.auto.checked; chrome.storage.sync.set({ autoSuggest: state.autoSuggest }); });
    ui.langs = h('div', { class: 'langs', hidden: true },
      h('label', { class: 'field' }, h('span', {}, 'Bahasa rapat'), ui.from),
      h('label', { class: 'field' }, h('span', {}, 'Saya baca'), ui.to),
      h('label', { class: 'check' }, ui.auto, 'Saran otomatis saat ada pertanyaan'),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn', type: 'button', title: 'Klik teks caption di layar kalau Juru tidak membacanya', onclick: () => startPicker() }, icon(I.target), 'Tunjuk caption'));

    ui.hint = h('div', { class: 'hint' },
      h('div', {}, h('b', {}, 'Menunggu caption rapat.'), IS_MEET
        ? [' Di Google Meet klik tombol ', h('b', {}, 'CC'), ' (Turn on captions).']
        : [' Di toolbar Zoom klik ', h('b', {}, 'Captions'), ' (CC) → ', h('b', {}, 'Show captions'), '.'],
      ' Atau biarkan Juru mendengar lewat mikrofon.'),
      h('div', { class: 'row' },
        h('button', { class: 'chip solid', type: 'button', onclick: () => toggleVoice(true) }, 'Dengarkan lewat suara'),
        h('button', { class: 'chip', type: 'button', onclick: () => startPicker() }, 'Caption sudah tampil? Tunjuk di sini'),
        h('button', { class: 'chip', type: 'button', onclick: () => toggleLangs(true) }, 'Atur bahasa')));

    ui.prev = h('p', { class: 'prev', dir: 'auto', hidden: true });
    ui.now = h('p', { class: 'now', dir: 'auto', hidden: true });
    ui.noteText = h('span', { dir: 'auto' });
    ui.note = h('p', { class: 'note', hidden: true }, h('b', {}, 'Makna'), ui.noteText);
    ui.srcText = h('bdi');
    ui.src = h('p', { class: 'src', hidden: true }, ui.srcText);
    ui.err = h('p', { class: 'err', role: 'status', hidden: true });

    // ---- ketik & terjemahkan otomatis ----
    ui.cText = h('textarea', { rows: '1', maxlength: '2000', dir: 'auto', placeholder: 'Tulis dalam bahasa apa pun, terjemahannya muncul di bawah', 'aria-label': 'Yang ingin Anda katakan' });
    ui.cTarget = h('select', {}, langOptions(false));
    ui.cOut = h('p', { class: 'c-out', dir: 'auto', 'aria-live': 'polite' });
    ui.cCopy = h('button', { class: 'chip solid', type: 'button', title: 'Salin terjemahan (Ctrl+Enter)', disabled: true, onclick: () => copyCompose() }, 'Salin');
    ui.cClear = h('button', { class: 'chip', type: 'button', disabled: true, onclick: () => { ui.cText.value = ''; runCompose(); ui.cText.focus(); } }, 'Hapus');
    ui.compose = h('div', { class: 'compose', hidden: true },
      ui.cText, ui.cOut,
      h('div', { class: 'c-row' }, h('label', { class: 'field' }, h('span', {}, 'Terjemahkan ke'), ui.cTarget), h('span', { class: 'spacer' }), ui.cClear, ui.cCopy));
    ui.cText.addEventListener('input', () => { growC(); scheduleCompose(); });
    ui.cTarget.addEventListener('change', () => { state.composeTarget = ui.cTarget.value; chrome.storage.sync.set({ composeTarget: state.composeTarget }); scheduleCompose(0); });
    for (const ev of ['keydown', 'keyup', 'keypress']) ui.cText.addEventListener(ev, (e) => e.stopPropagation()); // jangan picu pintasan rapat
    ui.cText.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); copyCompose(); } });

    ui.card = h('section', { class: 'card', 'aria-label': 'Subtitle Juru' },
      ui.head, h('div', { class: 'body' }, ui.langs, ui.hint, ui.prev, ui.now, ui.note, ui.src, ui.err, ui.compose));

    // ---- panel tanya ----
    ui.thread = h('div', { class: 'thread', 'aria-live': 'polite' });
    ui.askText = h('textarea', { rows: '2', dir: 'auto', maxlength: '2000', placeholder: 'Misal: tadi dia minta laporan kapan?', 'aria-label': 'Pertanyaan' });
    ui.send = h('button', { class: 'send', type: 'submit', 'aria-label': 'Kirim' }, icon(I.send));
    const chip = (label, q) => h('button', { class: 'chip', type: 'button', onclick: () => ask(q) }, label);
    ui.ask = h('aside', { class: 'ask', hidden: true, 'aria-label': 'Tanya tentang rapat' },
      h('div', { class: 'ask-head' }, h('h2', {}, 'Tanya'), h('p', {}, 'tentang rapat ini'),
        h('button', { class: 'btn', type: 'button', title: 'Tutup', onclick: () => toggleAsk(false) }, icon(I.close))),
      h('div', { class: 'chips' },
        chip('Ringkas', 'Ringkas rapat sejauh ini dalam beberapa poin.'),
        chip('Maksudnya apa?', 'Apa maksud kalimat terakhir yang diucapkan, dan apa yang sebenarnya diharapkan dari saya?'),
        chip('Tugas & keputusan', 'Daftar keputusan, tugas, dan tenggat yang disebut sejauh ini.'),
        h('button', { class: 'chip', type: 'button', onclick: exportTranscript }, 'Simpan .txt')),
      ui.thread,
      h('form', { class: 'composer', onsubmit: (e) => { e.preventDefault(); const v = ui.askText.value; ui.askText.value = ''; grow(); ask(v); } }, ui.askText, ui.send));
    ui.askText.addEventListener('keydown', (e) => {
      e.stopPropagation(); // jangan sampai mengetik di sini memicu pintasan Zoom
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ui.ask.querySelector('form').requestSubmit(); }
    });
    ui.askText.addEventListener('keyup', (e) => e.stopPropagation());
    ui.askText.addEventListener('input', grow);

    root.append(ui.card, ui.ask);
    document.documentElement.append(host);

    enableDrag();
    applyLangs();
    chrome.storage.local.get('cardPos').then((r) => placeCard(r.cardPos));
    render();
  }

  const growC = () => { ui.cText.style.height = 'auto'; ui.cText.style.height = `${Math.min(120, ui.cText.scrollHeight)}px`; };
  const grow = () => { ui.askText.style.height = 'auto'; ui.askText.style.height = `${Math.min(140, ui.askText.scrollHeight)}px`; };

  function show(on = true) {
    if (on) build();
    if (!host) return;
    state.shown = on;
    host.style.display = on ? '' : 'none';
  }

  // ---------- bahasa ----------

  chrome.storage.sync.get(['langs', 'autoSuggest', 'composeTarget']).then((r) => {
    if (L.has(r.composeTarget) && r.composeTarget !== 'auto') state.composeTarget = r.composeTarget;
    if (r.langs && L.has(r.langs.from) && L.has(r.langs.to) && r.langs.to !== 'auto') { state.from = r.langs.from; state.to = r.langs.to; }
    state.autoSuggest = !!r.autoSuggest;
    applyLangs();
  });
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === 'sync' && ch.langs?.newValue) {
      state.from = ch.langs.newValue.from; state.to = ch.langs.newValue.to; applyLangs();
      if (state.listening) { stopVoice(); toggleVoice(true); } // ganti bahasa pengenal suara
    }
  });
  function applyLangs() {
    if (!state.built) return;
    ui.from.value = state.from; ui.to.value = state.to; ui.auto.checked = state.autoSuggest;
    ui.cTarget.value = composeTarget();
    ui.pair.textContent = `${state.from === 'auto' ? 'Auto' : state.from.toUpperCase()} → ${state.to.toUpperCase()}`;
    ui.langBtn.setAttribute('aria-label', `Bahasa: ${L.name(state.from)} ke ${L.name(state.to)}`);
  }
  function saveLangs() { chrome.storage.sync.set({ langs: { from: ui.from.value, to: ui.to.value } }); }
  function toggleLangs(force) {
    const open = force ?? ui.langs.hidden;
    ui.langs.hidden = !open; ui.langBtn.setAttribute('aria-pressed', String(open));
  }
  function toggleAsk(force) {
    const open = force ?? ui.ask.hidden;
    ui.ask.hidden = !open; ui.askBtn.setAttribute('aria-pressed', String(open));
    ui.card.classList.toggle('shift', open && innerWidth > 820);
    if (open) setTimeout(() => ui.askText.focus(), 0);
  }
  function toggleMini() {
    const mini = ui.card.classList.toggle('mini');
    ui.miniBtn.replaceChildren(icon(mini ? I.max : I.min));
    ui.miniBtn.title = mini ? 'Perbesar' : 'Perkecil'; ui.miniBtn.setAttribute('aria-label', ui.miniBtn.title);
    if (mini) toggleAsk(false);
  }

  // ---------- geser kartu ----------

  function placeCard(pos) {
    if (!pos) return;
    const x = Math.min(Math.max(8, pos.x), innerWidth - 120);
    const y = Math.min(Math.max(8, pos.y), innerHeight - 60);
    Object.assign(ui.card.style, { left: `${x}px`, top: `${y}px`, bottom: 'auto', transform: 'none' });
  }
  function enableDrag() {
    let start = null;
    ui.head.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      const r = ui.card.getBoundingClientRect();
      start = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      ui.head.setPointerCapture(e.pointerId); ui.card.classList.add('dragging');
    });
    ui.head.addEventListener('pointermove', (e) => { if (start) placeCard({ x: e.clientX - start.dx, y: e.clientY - start.dy }); });
    const end = () => {
      if (!start) return; start = null; ui.card.classList.remove('dragging');
      const r = ui.card.getBoundingClientRect();
      chrome.storage.local.set({ cardPos: { x: Math.round(r.left), y: Math.round(r.top) } });
    };
    ui.head.addEventListener('pointerup', end); ui.head.addEventListener('pointercancel', end);
  }

  // ---------- caption masuk ----------

  function onCaption(kind, text) {
    if (kind === 'status') {
      if (text === 'found' && !state.shown && state.built === false) show(true);
      if (state.built) ui.dot.className = `dot ${text === 'found' ? 'on' : 'warn'}`;
      return;
    }
    if (!state.shown) show(true);
    state.captionsSeen = true;
    ui.dot.className = 'dot on';
    if (kind === 'live') { state.live = text; render(); }
    if (kind === 'seg') { state.live = ''; addSegment(text); }
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'juru-cap') onCaption(msg.kind, msg.text);
    if (msg?.type === 'juru-toggle') show(!state.shown);
  });

  // ---------- suara (mikrofon) ----------
  // Pengenal suara bawaan Chrome. Mendengar mikrofon: suara peserta lain ikut tertangkap
  // bila audio rapat keluar lewat speaker (atau lewat kabel virtual, lihat README).

  let recog = null;
  function toggleVoice(force) {
    const on = force ?? !state.listening;
    if (!on) { stopVoice(); return; }
    if (state.listening) return;
    build(); show(true);
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { showError('Browser ini tidak bisa mengenali suara. Buka rapat di Chrome atau Edge.'); return; }
    // Pengenal suara butuh satu bahasa; untuk "otomatis" pakai bahasa browser.
    if (state.from === 'auto') showError(`Suara mendengar dalam ${L.name((navigator.language || 'en').split('-')[0])} karena bahasa rapat diset otomatis. Pilih bahasa rapat agar lebih akurat.`, true);
    recog = new SR();
    recog.lang = state.from === 'auto' ? (navigator.language || 'en-US') : L.speech(state.from);
    recog.continuous = true; recog.interimResults = true;
    recog.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = norm(e.results[i][0].transcript);
        if (!text) continue;
        if (e.results[i].isFinal) onCaption('seg', text); else interim += `${text} `;
      }
      if (interim.trim()) onCaption('live', interim.trim());
    };
    recog.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      const msg = {
        'not-allowed': 'Mikrofon tidak diizinkan. Klik ikon gembok di bilah alamat, izinkan Mikrofon, lalu klik ikon mikrofon lagi.',
        'audio-capture': 'Mikrofon tidak ditemukan. Sambungkan mikrofon, lalu klik ikon mikrofon lagi.',
        'language-not-supported': `Suara belum bisa mendengar ${L.name(state.from)}. Pakai caption rapat untuk bahasa ini.`,
        network: 'Suara butuh internet. Periksa koneksi, lalu klik ikon mikrofon lagi.',
      }[e.error];
      showError(msg || `Suara berhenti (${e.error}). Klik ikon mikrofon untuk mencoba lagi.`);
      if (['not-allowed', 'audio-capture', 'language-not-supported'].includes(e.error)) stopVoice();
    };
    recog.onend = () => { if (state.listening) { try { recog.start(); } catch { /* sudah jalan */ } } };
    try { recog.start(); } catch (err) { showError(err.message); return; }
    state.listening = true;
    ui.micBtn.setAttribute('aria-pressed', 'true');
    ui.dot.className = 'dot on';
  }
  function stopVoice() {
    state.listening = false;
    if (recog) { recog.onend = null; try { recog.stop(); } catch {} recog = null; }
    if (state.built) ui.micBtn.setAttribute('aria-pressed', 'false');
  }

  // ---------- ketik & terjemahkan ----------

  // Tujuan: pilihan pengguna, atau bahasa rapat; bila rapat "otomatis", Inggris.
  const composeTarget = () => state.composeTarget || (state.from !== 'auto' ? state.from : 'en');

  function toggleCompose(force) {
    const open = force ?? ui.compose.hidden;
    ui.compose.hidden = !open; ui.typeBtn.setAttribute('aria-pressed', String(open));
    if (open) { ui.cTarget.value = composeTarget(); setTimeout(() => ui.cText.focus(), 0); }
  }

  let composeTimer = 0; let composePort = null; let composeSeq = 0;
  function scheduleCompose(delay = 600) {
    clearTimeout(composeTimer);
    composeTimer = setTimeout(runCompose, delay); // tunggu jeda mengetik, hemat panggilan API
  }
  async function runCompose() {
    const text = ui.cText.value.trim();
    try { composePort?.disconnect(); } catch {}
    const seq = ++composeSeq;
    ui.cClear.disabled = !text;
    if (!text) { ui.cOut.textContent = ''; ui.cOut.classList.remove('wait'); ui.cCopy.disabled = true; return; }
    ui.cOut.classList.add('wait'); ui.cCopy.disabled = true;
    let out = '';
    const context = state.segments.slice(-5).map(({ src }) => ({ src }));
    try {
      await stream('compose', { text, to: ui.cTarget.value, context }, (d) => {
        if (seq !== composeSeq) return;
        if (!out) ui.cOut.classList.remove('bad');
        out += d; ui.cOut.textContent = out;
      }, (p) => { composePort = p; });
    } catch (err) {
      if (seq === composeSeq) { ui.cOut.textContent = err.message; ui.cOut.classList.add('bad'); out = ''; }
    } finally {
      if (seq === composeSeq) { ui.cOut.classList.remove('wait'); ui.cCopy.disabled = !out.trim(); }
    }
  }
  async function copyCompose() {
    const t = ui.cOut.textContent.trim();
    if (!t || ui.cOut.classList.contains('wait')) return;
    try { await navigator.clipboard.writeText(t); ui.cCopy.textContent = 'Tersalin'; } catch { ui.cCopy.textContent = 'Gagal'; }
    setTimeout(() => { ui.cCopy.textContent = 'Salin'; }, 1500);
  }

  // ---------- terjemahan ----------

  function clock() {
    if (!state.t0) state.t0 = Date.now();
    const s = Math.floor((Date.now() - state.t0) / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  // Satu port per permintaan; background yang bicara ke server lokal.
  function stream(type, payload, onDelta, onPort) {
    return new Promise((resolve, reject) => {
      if (!alive()) { reject(new Error('Juru baru diperbarui. Muat ulang halaman rapat ini.')); return; }
      const port = chrome.runtime.connect({ name: 'juru' });
      let ended = false;
      port.onMessage.addListener((m) => {
        if (m.d) onDelta(m.d);
        else if (m.error) { ended = true; reject(new Error(m.error)); }
        else if (m.done) { ended = true; resolve(); }
      });
      port.onDisconnect.addListener(() => { if (!ended) reject(new Error('Sambungan ke server Juru terputus. Coba lagi.')); });
      onPort?.(port);
      port.postMessage({ type, payload });
    });
  }

  function splitNote(raw) {
    const i = raw.search(/\n?\s*MAKNA:/);
    if (i < 0) return [raw.trim(), ''];
    return [raw.slice(0, i).trim(), raw.slice(i).replace(/^\s*MAKNA:\s*/, '').trim()];
  }

  async function addSegment(text) {
    const seg = { t: clock(), src: text, dst: '', note: '', done: false };
    const context = state.segments.filter((s) => s.done).slice(-4).map(({ src, dst }) => ({ src, dst }));
    state.segments.push(seg);
    if (state.segments.length > 2000) state.segments.splice(0, 200);
    render();
    let raw = '';
    try {
      await stream('translate', { text, from: state.from, to: state.to, context }, (d) => {
        raw += d; [seg.dst, seg.note] = splitNote(raw); render();
      });
      seg.done = true;
      maybeAutoSuggest(seg);
    } catch (err) {
      showError(err.message);
    }
  }

  // ---------- saran jawaban ----------

  function maybeAutoSuggest(seg) {
    if (!state.autoSuggest || state.suggestBusy) return;
    if (!/[?？؟]\s*$/.test(seg.src) && !/[?？؟]\s*$/.test(seg.dst)) return;
    if (Date.now() - state.lastAutoSuggest < 20_000) return; // hemat biaya API
    state.lastAutoSuggest = Date.now();
    suggest(seg.src);
  }

  function parseSuggestions(raw) {
    const out = [];
    for (const line of raw.split('\n')) {
      const m = line.match(/^\s*(OPSI|UCAP|ARTI)\s*:\s*(.*)$/i);
      if (!m) { if (out.length && line.trim()) { const last = out.at(-1); const k = last.arti ? 'arti' : last.ucap ? 'ucap' : 'opsi'; last[k] += ` ${line.trim()}`; } continue; }
      const key = m[1].toLowerCase();
      if (key === 'opsi' || !out.length) out.push({ opsi: '', ucap: '', arti: '' });
      out.at(-1)[key] = m[2].trim();
    }
    return out;
  }

  function renderSuggestions(box, items, about) {
    box.replaceChildren(h('p', { class: 'sug-about' }, 'Balasan untuk ', h('q', { dir: 'auto' }, about)), ...items.map((it) => {
      const copy = h('button', { class: 'chip', type: 'button', title: 'Salin kalimat' }, 'Salin');
      copy.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(it.ucap); copy.textContent = 'Tersalin'; } catch { copy.textContent = 'Gagal'; }
        setTimeout(() => { copy.textContent = 'Salin'; }, 1500);
      });
      return h('div', { class: 'sug' },
        h('div', { class: 'sug-head' }, h('span', { class: 'sug-label' }, it.opsi || '…'), it.ucap ? copy : null),
        h('p', { class: 'sug-say', dir: 'auto' }, it.ucap),
        it.arti ? h('p', { class: 'sug-mean', dir: 'auto' }, it.arti) : null);
    }));
  }

  async function suggest(focus) {
    if (state.suggestBusy) return;
    const transcript = state.segments.map(({ t, src, dst }) => ({ t, src, dst }));
    if (state.live) transcript.push({ t: clock(), src: state.live, dst: '' });
    build(); show(true); toggleAsk(true);
    if (!transcript.length) { addMsg('assistant', 'Belum ada percakapan untuk dibalas. Tunggu sampai ada yang bicara, lalu coba lagi.'); return; }
    state.suggestBusy = true; ui.sugBtn.disabled = true; ui.sugBtn.setAttribute('aria-busy', 'true');
    const about = (focus || state.segments.at(-1)?.src || state.live || '').slice(0, 140);
    const box = h('div', { class: 'sugs wait' }, h('p', { class: 'sug-about' }, 'Menyusun balasan untuk ', h('q', { dir: 'auto' }, about)));
    ui.thread.append(box); ui.thread.scrollTop = ui.thread.scrollHeight;
    let raw = '';
    try {
      await stream('suggest', { transcript, focus: focus || '', from: state.from, to: state.to }, (d) => {
        raw += d; renderSuggestions(box, parseSuggestions(raw), about); ui.thread.scrollTop = ui.thread.scrollHeight;
      });
      state.chat.push({ role: 'user', content: 'Saran jawaban' }, { role: 'assistant', content: raw.trim() });
    } catch (err) {
      box.replaceChildren(h('p', { class: 'msg ai bad' }, err.message));
    } finally {
      box.classList.remove('wait'); state.suggestBusy = false; ui.sugBtn.removeAttribute('aria-busy'); render();
    }
  }

  let errTimer;
  function showError(msg, info = false) {
    if (!state.built) return;
    ui.err.textContent = msg; ui.err.hidden = false; ui.err.classList.toggle('info', info);
    clearTimeout(errTimer); errTimer = setTimeout(() => { ui.err.hidden = true; }, 9000);
  }

  function render() {
    if (!state.built) return;
    const done = state.segments.filter((s) => s.dst);
    const now = done.at(-1); const prev = done.at(-2);
    ui.prev.textContent = prev?.dst || ''; ui.prev.hidden = !prev;
    ui.now.textContent = now?.dst || ''; ui.now.hidden = !now;
    ui.noteText.textContent = now?.note || ''; ui.note.hidden = !now?.note;
    // Teks asli tetap tampil walau terjemahannya gagal atau belum datang.
    const src = state.live || state.segments.at(-1)?.src || '';
    ui.srcText.textContent = src; ui.src.hidden = !src;
    ui.hint.hidden = state.captionsSeen || state.segments.length > 0;
    // Saran jawaban baru berguna setelah ada yang bicara.
    if (!state.suggestBusy) ui.sugBtn.disabled = !state.segments.length && !state.live;
  }

  // ---------- tanya ----------

  function addMsg(role, text) {
    const p = h('p', { class: `msg ${role === 'user' ? 'me' : 'ai'}`, dir: 'auto' }, text);
    ui.thread.append(p); ui.thread.scrollTop = ui.thread.scrollHeight;
    return p;
  }

  async function ask(question) {
    question = (question || '').trim();
    if (!question || state.askBusy) return;
    toggleAsk(true);
    state.askBusy = true; ui.send.disabled = true;
    addMsg('user', question);
    const out = addMsg('assistant', ''); out.classList.add('wait');
    const transcript = state.segments.map(({ t, src, dst }) => ({ t, src, dst }));
    if (state.live) transcript.push({ t: clock(), src: state.live, dst: '' });
    let answer = '';
    try {
      await stream('ask', { question, transcript, history: state.chat, from: state.from, to: state.to }, (d) => {
        answer += d; out.textContent = answer; ui.thread.scrollTop = ui.thread.scrollHeight;
      });
      state.chat.push({ role: 'user', content: question }, { role: 'assistant', content: answer });
    } catch (err) {
      out.classList.add('bad'); out.textContent = err.message;
    } finally {
      out.classList.remove('wait'); state.askBusy = false; ui.send.disabled = false;
    }
  }

  function exportTranscript() {
    if (!state.segments.length) { addMsg('assistant', 'Belum ada transkrip untuk disimpan.'); return; }
    const head = `juru — transkrip rapat\n${new Date().toLocaleString('id-ID')}\n${L.name(state.from)} → ${L.name(state.to)}\n\n`;
    const body = state.segments.map((s) => `[${s.t}] ${s.src}\n        ${s.dst}${s.note ? `\n        (makna: ${s.note})` : ''}`).join('\n\n');
    const qa = state.chat.length ? '\n\n— tanya jawab —\n\n' + state.chat.map((m) => `${m.role === 'user' ? 'T' : 'J'}: ${m.content}`).join('\n\n') : '';
    const url = URL.createObjectURL(new Blob([head + body + qa + '\n'], { type: 'text/plain;charset=utf-8' }));
    const a = h('a', { href: url, download: `juru-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.txt` });
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  // ---------- tunjuk caption ----------

  function selectorFor(el) {
    const part = (n) => {
      if (n.id && !/\d{4,}|:/.test(n.id)) return `#${CSS.escape(n.id)}`;
      const cls = [...n.classList].filter((c) => c.length < 48 && !/\d{3,}/.test(c) && !/^(css|sc|jsx)-/.test(c)).slice(0, 3);
      return n.localName + cls.map((c) => `.${CSS.escape(c)}`).join('');
    };
    let sel = part(el); let node = el;
    for (let i = 0; i < 5; i++) {
      if (q(sel) === el) return sel;
      node = node.parentElement;
      if (!node || node === document.documentElement) break;
      sel = `${part(node)} > ${sel}`;
    }
    return sel;
  }

  function startPicker() {
    build(); show(true);
    if (state.picking) return;
    state.picking = true;
    const box = h('div', { class: 'pick-box', hidden: true });
    const tip = h('div', { class: 'pick-tip' }, 'Klik teks caption rapat.  ', h('kbd', {}, '↑'), ' perluas  ', h('kbd', {}, '↓'), ' persempit  ', h('kbd', {}, 'Esc'), ' batal');
    root.append(box, tip);
    let target = null; const stack = [];

    const place = () => {
      if (!target) { box.hidden = true; return; }
      const r = target.getBoundingClientRect();
      Object.assign(box.style, { left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.width + 6}px`, height: `${r.height + 6}px` });
      box.hidden = false;
    };
    const move = (e) => { if (e.target === host) return; if (e.target !== target) { target = e.target; stack.length = 0; place(); } };
    const key = (e) => {
      const stop = () => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
      if (e.key === 'Escape') { stop(); done(); }
      else if (e.key === 'ArrowUp' && target?.parentElement && target.parentElement !== document.body) { stop(); stack.push(target); target = target.parentElement; place(); }
      else if (e.key === 'ArrowDown' && stack.length) { stop(); target = stack.pop(); place(); }
    };
    const block = (e) => { if (e.target !== host) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); } };
    const click = (e) => {
      if (e.target === host) return;
      block(e);
      if (!target) return;
      const sel = selectorFor(target);
      const sample = norm(target.innerText || target.textContent).slice(0, 60);
      chrome.storage.local.get(SEL_KEY).then((r) => chrome.storage.local.set({ [SEL_KEY]: { ...(r[SEL_KEY] || {}), [location.host]: sel } }));
      customSelector = sel; reader.last = ''; reader.committed = [];
      showError(sample ? `Caption ditandai: “${sample}”` : 'Elemen ditandai. Menunggu teks caption…', true);
      done();
    };
    const evs = [['mousemove', move], ['keydown', key], ['click', click], ['mousedown', block], ['pointerdown', block], ['mouseup', block]];
    evs.forEach(([t, f]) => document.addEventListener(t, f, true));
    function done() {
      state.picking = false;
      evs.forEach(([t, f]) => document.removeEventListener(t, f, true));
      box.remove(); tip.remove();
    }
  }

  // Tampil otomatis di halaman rapat (Zoom Web /wc/…, Meet /abc-defg-hij), atau begitu caption terdeteksi.
  const isMeeting = () => (IS_MEET ? /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}/.test(location.pathname) : /\/wc(\/|$)/.test(location.pathname));
  const watchRoute = () => { if (isMeeting() && !state.built) show(true); };
  watchRoute();
  setInterval(watchRoute, 2000);
})();
