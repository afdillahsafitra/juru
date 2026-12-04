// juru — service worker.
// Satu-satunya bagian ekstensi yang bicara ke server lokal. Tidak ada API key di sini:
// server yang memegang kunci, dan server hanya menerima Origin ekstensi ini.

const SERVER = 'http://127.0.0.1:4747';
const ZOOM_HOST = /(^|\.)zoom\.us$|^meet\.google\.com$/; // host rapat yang didukung

function fromZoom(sender) {
  if (sender.id !== chrome.runtime.id || !sender.url) return false;
  try { return ZOOM_HOST.test(new URL(sender.url).hostname); } catch { return false; }
}

function explain(err) {
  if (err?.name === 'AbortError') return null;
  if (err instanceof TypeError) return 'Server Juru belum jalan. Buka terminal di folder juru lalu jalankan: npm start';
  return err?.message || 'Galat tidak dikenal';
}

async function post(path, payload, signal) {
  const res = await fetch(SERVER + path, {
    method: 'POST', signal, credentials: 'omit', cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload ?? {}),
  });
  if (!res.ok) {
    let msg = `Galat ${res.status}`;
    try { msg = (await res.json()).error || msg; } catch {}
    throw new Error(msg);
  }
  return res;
}

// Streaming terjemahan / jawaban: satu port per permintaan.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'juru' || !fromZoom(port.sender)) { port.disconnect(); return; }
  const ac = new AbortController();
  port.onDisconnect.addListener(() => ac.abort());

  port.onMessage.addListener(async (m) => {
    if (!['translate', 'ask', 'suggest', 'compose'].includes(m?.type)) return;
    const send = (o) => { try { port.postMessage(o); } catch {} };
    try {
      const res = await post(`/api/${m.type}`, m.payload, ac.signal);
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
          if (msg.d) send({ d: msg.d });
        }
      }
      send({ done: true });
    } catch (err) {
      const msg = explain(err);
      if (msg) send({ error: msg });
    } finally {
      try { port.disconnect(); } catch {}
    }
  });
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  // Caption yang dibaca di dalam iframe Zoom → teruskan ke frame utama tab yang sama.
  if (msg?.type === 'juru-cap' && fromZoom(sender) && sender.tab && sender.frameId !== 0) {
    chrome.tabs.sendMessage(sender.tab.id, { type: 'juru-cap', kind: msg.kind, text: String(msg.text).slice(0, 4000) }, { frameId: 0 }).catch(() => {});
    return false;
  }
  // Cek koneksi dari popup.
  if (msg?.type === 'ping' && sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL('popup.html')) {
    post('/api/ping', {})
      .then((r) => r.json()).then((j) => reply({ ok: true, model: j.model }))
      .catch((e) => reply({ ok: false, error: explain(e) }));
    return true;
  }
  return false;
});

chrome.commands.onCommand.addListener(async (cmd) => {
  if (cmd !== 'toggle-overlay') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id && tab.url && ZOOM_HOST.test(new URL(tab.url).hostname)) {
    chrome.tabs.sendMessage(tab.id, { type: 'juru-toggle' }, { frameId: 0 }).catch(() => {});
  }
});
