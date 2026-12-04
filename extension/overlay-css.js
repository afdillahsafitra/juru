// Gaya overlay Juru. Dipasang lewat adoptedStyleSheets di dalam Shadow DOM tertutup,
// jadi CSS Zoom/Meet tidak bisa mengganggu Juru, dan sebaliknya.
// eslint-disable-next-line no-unused-vars
const JURU_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }

.root {
  --bg: rgba(15, 14, 12, .9);
  --solid: #13120f;
  --raise: #1d1c18;
  --hover: rgba(237, 232, 220, .07);
  --line: rgba(237, 232, 220, .12);
  --line-2: rgba(237, 232, 220, .22);
  --ink: #efeadf;
  --ink-2: #bdb7a9;
  --muted: #9a9486;
  --rec: #ff5b35;
  --note: #d9b067;
  --note-bg: rgba(217, 176, 103, .1);
  --serif: "Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif;
  --sans: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --mono: ui-monospace, "SF Mono", "Cascadia Mono", Consolas, monospace;
  /* skala teks: meta 12 · ui 13 · baca 15 · ucap 18 · subtitle 23 */
  --t-meta: 12px; --t-ui: 13px; --t-read: 15px; --t-say: 18px; --t-sub: 23px;
  font: var(--t-ui)/1.45 var(--sans);
  color: var(--ink);
  color-scheme: dark;
  -webkit-font-smoothing: antialiased;
}
button, select, textarea, input { font: inherit; color: inherit; }
svg { width: 15px; height: 15px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
:focus-visible { outline: 2px solid var(--note); outline-offset: 2px; border-radius: 6px; }
::selection { background: rgba(217, 176, 103, .32); color: var(--ink); }
.root * { scrollbar-width: thin; scrollbar-color: rgba(237, 232, 220, .18) transparent; }
textarea { caret-color: var(--note); }
.spacer { flex: 1; }

/* ---------- kartu subtitle ---------- */

.card {
  position: fixed; z-index: 2147483646;
  left: 50%; bottom: 150px; transform: translateX(-50%);
  width: min(760px, calc(100vw - 32px));
  container-type: inline-size;
  background: var(--bg);
  backdrop-filter: blur(14px) saturate(1.1);
  -webkit-backdrop-filter: blur(14px) saturate(1.1);
  border: 1px solid var(--line);
  border-radius: 16px;
  box-shadow: 0 18px 50px rgba(0,0,0,.45), 0 1px 0 rgba(255,255,255,.04) inset;
  padding: 8px 18px 14px;
  user-select: text;
}
.card.shift { left: 16px; transform: none; width: min(760px, calc(100vw - 408px)); }
.card.dragging { cursor: grabbing; }

.head { display: flex; align-items: center; gap: 4px; margin: 0 -8px 8px; cursor: grab; user-select: none; }
.dot { width: 7px; height: 7px; margin: 0 4px 0 8px; border-radius: 50%; background: #5d594f; flex: none; }
.dot.on { background: var(--rec); animation: breathe 1.8s ease-in-out infinite; }
.dot.warn { background: var(--note); }
@keyframes breathe { 50% { opacity: .35; } }
.word { font: italic 600 17px/1 var(--serif); letter-spacing: -.02em; color: var(--ink); margin-right: 6px; }
.word::after { content: "."; color: var(--rec); font-style: normal; }
.tools { display: flex; align-items: center; gap: 4px; }

.btn {
  display: inline-flex; align-items: center; gap: 6px; min-height: 30px;
  border: 1px solid transparent; background: none; color: var(--ink-2);
  padding: 5px 10px; border-radius: 8px; cursor: pointer; font-size: var(--t-ui); white-space: nowrap;
  transition: background-color .15s ease-out, color .15s ease-out, border-color .15s ease-out;
}
.btn:hover { background: var(--hover); color: var(--ink); }
.btn:active { background: rgba(237,232,220,.12); }
.btn:disabled { opacity: .45; cursor: default; background: none; }
.btn[aria-pressed="true"] { color: var(--note); border-color: rgba(217,176,103,.35); background: var(--note-bg); }
.btn.icon { padding: 5px 7px; }
.btn.primary { color: var(--solid); background: var(--note); font-weight: 600; margin-left: 4px; }
.btn.primary:hover { background: #e6c07c; color: var(--solid); }
.btn.primary[aria-busy="true"] { opacity: .7; }
.btn.lang { padding: 5px 6px 5px 8px; gap: 2px; }
.btn.lang svg { width: 13px; height: 13px; opacity: .7; }
.pair { font: 500 var(--t-meta)/1 var(--sans); letter-spacing: .02em; font-variant-numeric: tabular-nums; }
.btn.mic .on-lbl { display: none; }
.btn.mic[aria-pressed="true"] { color: var(--rec); border-color: rgba(255,91,53,.35); background: rgba(255,91,53,.1); }
.btn.mic[aria-pressed="true"] .on-lbl { display: inline; }

/* kartu sempit: alat jadi ikon saja (tetap punya nama aksesibel) */
@container (max-width: 600px) {
  .tools .lbl { display: none; }
  .tools .btn { padding: 5px 7px; }
  .btn.primary { margin-left: 2px; }
}

.prev { margin: 0 0 4px; font: var(--t-read)/1.4 var(--serif); color: #8d887b; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.now { margin: 0; font: var(--t-sub)/1.33 var(--serif); letter-spacing: -.005em; color: var(--ink); text-wrap: pretty; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.note { display: flex; gap: 8px; align-items: baseline; margin: 8px 0 0; padding: 6px 10px; border-radius: 8px; background: var(--note-bg); font: italic 14px/1.4 var(--serif); color: var(--note); }
.note b { font: 600 var(--t-meta)/1 var(--sans); font-style: normal; flex: none; }
.src { margin: 10px 0 0; padding-top: 8px; border-top: 1px solid var(--line); font: var(--t-meta)/1.4 var(--sans); color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; direction: rtl; text-align: left; }
.src bdi { direction: ltr; unicode-bidi: plaintext; }

.hint { margin: 2px 0 0; color: var(--ink-2); font-size: var(--t-read); line-height: 1.5; max-width: 64ch; }
.hint b { color: var(--ink); font-weight: 600; }
.hint .row { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
.err { margin: 8px 0 0; font-size: var(--t-ui); color: #f0a48e; }
.err.info { color: var(--ink-2); }

.chip {
  border: 1px solid var(--line); background: var(--raise); color: var(--ink-2);
  border-radius: 8px; padding: 5px 11px; min-height: 30px; font-size: var(--t-ui); cursor: pointer;
  transition: border-color .15s ease-out, color .15s ease-out;
}
.chip:hover { color: var(--ink); border-color: var(--line-2); }
.chip:disabled { opacity: .45; cursor: default; color: var(--ink-2); border-color: var(--line); }
.chip.solid { background: var(--ink); color: var(--solid); border-color: var(--ink); font-weight: 600; }
.chip.solid:disabled { background: var(--raise); color: var(--ink-2); border-color: var(--line); font-weight: 400; }

/* bahasa */
.langs { display: flex; align-items: end; gap: 10px 12px; flex-wrap: wrap; margin: 0 0 12px; padding-bottom: 12px; border-bottom: 1px solid var(--line); }
.field { display: grid; gap: 4px; }
.field > span { color: var(--muted); font-size: var(--t-meta); }
select {
  appearance: none; background: var(--raise) no-repeat right 8px center / 12px
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23bdb7a9' stroke-width='2' stroke-linecap='round'%3E%3Cpath d='M8 10l4 4 4-4'/%3E%3C/svg%3E");
  border: 1px solid var(--line); border-radius: 8px; padding: 5px 28px 5px 10px; min-height: 30px;
  font-size: var(--t-ui); cursor: pointer; color: var(--ink); max-width: 210px;
}
select:hover { border-color: var(--line-2); }
option { background: var(--solid); color: var(--ink); }
.check { display: inline-flex; align-items: center; gap: 7px; min-height: 30px; color: var(--ink-2); font-size: var(--t-ui); cursor: pointer; }
.check input { accent-color: var(--note); margin: 0; width: 15px; height: 15px; }

/* ketik & terjemahkan: bagian dari kartu, dipisah garis, bukan kotak di dalam kotak */
.compose { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--line); }
.compose textarea {
  display: block; width: 100%; resize: none; min-height: 40px; max-height: 120px;
  background: var(--raise); border: 1px solid var(--line); border-radius: 10px;
  padding: 9px 12px; outline: none; color: var(--ink); font-size: var(--t-read); line-height: 1.45;
}
.compose textarea:focus { border-color: rgba(217,176,103,.5); }
.compose textarea::placeholder, .composer textarea::placeholder { color: var(--muted); }
.c-out { margin: 10px 2px 0; font: var(--t-say)/1.4 var(--serif); color: var(--ink); white-space: pre-wrap; overflow-wrap: anywhere; }
.c-out:empty:not(.wait) { display: none; }
.c-out.wait { color: var(--ink-2); }
.c-out.wait:empty::before { content: "Menerjemahkan…"; font: var(--t-ui) var(--sans); color: var(--muted); }
.c-out.bad { font: var(--t-ui)/1.45 var(--sans); color: #f0a48e; }
.c-row { display: flex; align-items: end; gap: 8px; margin-top: 10px; flex-wrap: wrap; }

/* versi mini */
.card.mini { width: auto; padding: 6px; border-radius: 999px; }
.card.mini .head { margin: 0; }
.card.mini .body, .card.mini .full { display: none; }

/* ---------- panel tanya ---------- */

.ask {
  position: fixed; z-index: 2147483647; top: 64px; right: 16px; bottom: 96px;
  width: min(376px, calc(100vw - 32px));
  background: var(--solid); border: 1px solid var(--line); border-radius: 16px;
  box-shadow: 0 18px 50px rgba(0,0,0,.5);
  display: grid; grid-template-rows: auto auto 1fr auto; overflow: hidden;
}
.ask-head { display: flex; align-items: center; gap: 10px; padding: 14px 10px 2px 16px; }
.ask-head h2 { margin: 0; font: italic 600 20px/1 var(--serif); color: var(--ink); }
.ask-head p { margin: 0; font-size: var(--t-meta); color: var(--muted); flex: 1; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; padding: 10px 16px 12px; border-bottom: 1px solid var(--line); }
.thread { overflow-y: auto; overscroll-behavior: contain; padding: 16px; display: flex; flex-direction: column; gap: 18px; }
.thread:empty::before { content: "Tanya apa saja tentang rapat ini. Transkripnya ikut dikirim setiap kali Anda bertanya."; color: var(--muted); font-size: var(--t-ui); }
.msg { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.msg.me { align-self: flex-end; max-width: 88%; background: var(--raise); border: 1px solid var(--line); padding: 7px 11px; border-radius: 12px 12px 3px 12px; font-size: var(--t-ui); }
.msg.ai { font: var(--t-read)/1.55 var(--serif); color: var(--ink); }
.msg.ai.wait:empty::before { content: "Membaca transkrip…"; font: var(--t-ui) var(--sans); color: var(--muted); }
.msg.ai.bad { font: var(--t-ui)/1.45 var(--sans); color: #f0a48e; }
.composer { display: flex; align-items: end; gap: 8px; margin: 0 12px 12px; border: 1px solid var(--line); border-radius: 12px; padding: 7px 7px 7px 12px; background: var(--raise); }
.composer:focus-within { border-color: rgba(217,176,103,.5); }
.composer textarea { flex: 1; resize: none; border: 0; background: none; outline: none; padding: 4px 0; max-height: 140px; font-size: var(--t-read); color: var(--ink); }
.send { border: 0; border-radius: 9px; background: var(--ink); color: var(--solid); width: 32px; height: 32px; display: grid; place-items: center; cursor: pointer; flex: none; }
.send:disabled { opacity: .35; cursor: default; }

/* saran jawaban: daftar pilihan, dipisah garis */
.sugs { display: flex; flex-direction: column; }
.sug-about { margin: 0 0 4px; font-size: var(--t-meta); color: var(--muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.sug-about q { color: var(--ink-2); font-style: italic; }
.sugs.wait .sug-about { color: var(--note); }
.sug { padding: 12px 0; border-top: 1px solid var(--line); }
.sug:last-child { padding-bottom: 0; }
.sug-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px; min-height: 26px; }
.sug-label { font-size: var(--t-meta); font-weight: 600; color: var(--note); }
.sug .chip { padding: 3px 10px; min-height: 26px; font-size: var(--t-meta); }
.sug-say { margin: 0; font: var(--t-read)/1.45 var(--serif); color: var(--ink); overflow-wrap: anywhere; }
.sug-mean { margin: 4px 0 0; font-size: var(--t-ui); color: var(--ink-2); overflow-wrap: anywhere; }

/* layar sempit: panel tanya jadi lembar bawah */
@media (max-width: 820px) {
  .ask { top: auto; left: 12px; right: 12px; bottom: 12px; width: auto; height: min(72vh, 560px); }
}

/* ---------- penunjuk caption ---------- */

.pick-box { position: fixed; z-index: 2147483645; pointer-events: none; border: 2px solid var(--rec); background: rgba(255,91,53,.10); border-radius: 6px; transition: all .06s linear; }
.pick-tip {
  position: fixed; z-index: 2147483647; left: 50%; top: 16px; transform: translateX(-50%);
  background: var(--ink); color: var(--solid); padding: 9px 14px; border-radius: 10px; font-size: var(--t-ui);
  box-shadow: 0 10px 30px rgba(0,0,0,.4); pointer-events: none;
}
.pick-tip kbd { font: 11px var(--mono); border: 1px solid rgba(0,0,0,.25); border-radius: 4px; padding: 1px 5px; margin: 0 2px; }

@media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
`;
