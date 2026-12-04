'use strict';
const $ = (id) => document.getElementById(id);
const envLine = `JURU_EXTENSION_ID=${chrome.runtime.id}`;
$('envLine').textContent = envLine;

/* global JURU_LANGS */
$('from').append(new Option(JURU_LANGS.name('auto'), 'auto'));
for (const sel of [$('from'), $('to')]) for (const l of JURU_LANGS.list) sel.append(new Option(l.name, l.code));
chrome.storage.sync.get('langs').then(({ langs }) => { $('from').value = langs?.from || 'auto'; $('to').value = langs?.to || 'id'; });
const save = () => chrome.storage.sync.set({ langs: { from: $('from').value, to: $('to').value } });
$('from').addEventListener('change', save); $('to').addEventListener('change', save);

chrome.runtime.sendMessage({ type: 'ping' }).then((r) => {
  if (r?.ok) {
    $('dot').className = 'dot ok'; $('connTitle').textContent = 'Terhubung ke server Juru'; $('connSub').textContent = r.model;
  } else {
    $('dot').className = 'dot bad';
    const notRegistered = /JURU_EXTENSION_ID/.test(r?.error || '');
    $('connTitle').textContent = notRegistered ? 'Ekstensi belum didaftarkan' : 'Belum terhubung';
    $('connSub').textContent = notRegistered ? 'Server menolak ekstensi yang ID-nya tidak dikenal.' : (r?.error || '');
    $('setup').hidden = !notRegistered;
  }
});

$('copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(envLine);
  $('copy').textContent = 'Tersalin';
  setTimeout(() => { $('copy').textContent = 'Salin'; }, 1500);
});

$('toggle').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let host = ''; try { host = new URL(tab?.url || '').hostname; } catch {}
  if (!/(^|\.)zoom\.us$|^meet\.google\.com$/.test(host)) { $('toggle').textContent = 'Buka tab Zoom / Meet dulu'; return; }
  chrome.tabs.sendMessage(tab.id, { type: 'juru-toggle' }, { frameId: 0 }).catch(() => {});
  window.close();
});
