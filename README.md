# juru — penerjemah & asisten rapat Zoom

Juru jalan di browser, di samping Zoom. Ia mendengar rapat, menulis apa yang diucapkan,
menerjemahkannya langsung, memberi **makna** untuk idiom/jargon/sindiran, dan bisa
ditanya apa saja tentang rapat ("tadi dia minta apa?", "bantu saya jawab").

## Menjalankan (sekali siapkan, ±3 menit)

Butuh: **Node.js 22+** dan **Chrome atau Edge** di komputer (Windows/Mac/Linux).

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env
```

Buka `.env`, isi `ANTHROPIC_API_KEY=` dengan kunci dari https://console.anthropic.com/settings/keys
(atau jalankan `ant auth login` dan biarkan baris itu kosong). Lalu:

```bash
npm start
```

Buka **http://localhost:4747** di Chrome/Edge.

## Memakai saat Zoom

1. Pilih **mereka bicara** (bahasa rapat) dan **saya baca** (bahasa Anda).
2. Tekan **Dengarkan** (Alt+R), izinkan mikrofon. Batang kecil di atas bergerak = audio terdengar.
3. Tekan **Mengambang** (Alt+F): jendela subtitle kecil yang selalu di atas Zoom.
4. Panel **Tanya** di kanan: ketik pertanyaan atau pakai tombol cepat. Tekan `/` untuk langsung mengetik.
5. **Simpan** mengunduh transkrip + tanya-jawab sebagai `.txt`.

### Kalau pakai headset (penting)

Pengenal suara browser mendengar dari **mikrofon default**. Kalau suara Zoom keluar lewat
speaker, mikrofon ikut menangkapnya, jadi langsung jalan. Kalau pakai headset, alirkan audio Zoom
ke kabel virtual:

- **Windows:** pasang *VB-Audio Virtual Cable*. Di Zoom → Audio → Speaker: `CABLE Input`.
  Di Chrome → `chrome://settings/content/microphone` pilih `CABLE Output`.
  Supaya Anda tetap mendengar: Windows Sound → Recording → CABLE Output → Listen → headset Anda.
- **Mac:** pasang *BlackHole 2ch*, buat *Multi-Output Device* (headset + BlackHole) di Audio MIDI Setup,
  pilih itu sebagai speaker Zoom, lalu pilih BlackHole sebagai mikrofon di Chrome.

Suara Anda sendiri tidak ikut ditranskrip dengan cara ini, dan biasanya memang itu yang diinginkan.

## Ekstensi Zoom (terjemahan langsung di atas Zoom)

Ekstensi menampilkan subtitle terjemahan dan panel Tanya **di dalam halaman Zoom**.
Teksnya diambil dari caption Zoom, jadi tidak perlu mikrofon atau kabel virtual.
**Syarat: Zoom dibuka lewat browser** (Chrome/Edge), bukan aplikasi Zoom desktop.

### Pasang (sekali saja)

1. Jalankan server seperti di atas (`npm start`).
2. Buka `chrome://extensions` (Edge: `edge://extensions`), nyalakan **Developer mode**.
3. Klik **Load unpacked**, pilih folder `extension`.
4. Klik ikon Juru di toolbar. Popup akan menulis “Ekstensi belum didaftarkan” dan
   menunjukkan baris `JURU_EXTENSION_ID=…`. Klik **Salin**, tempel ke `.env`, lalu jalankan ulang `npm start`.
5. Klik ikon Juru lagi. Statusnya harus menjadi **Terhubung ke server Juru**.

### Pakai

1. Buka rapat lewat browser: di halaman undangan Zoom pilih **Join from your browser**
   (alamatnya `app.zoom.us/wc/…`).
2. Di toolbar Zoom: **Captions → Show captions**. Kalau tombolnya tidak ada, host/admin
   perlu menyalakan *Automated captions* di pengaturan Zoom.
3. Kartu Juru muncul di atas video. Kalimat yang diucapkan diterjemahkan begitu pembicara jeda.
   - **Bahasa**: atur bahasa rapat dan bahasa Anda.
   - **Tanya**: panel tanya-jawab + tombol cepat + **Simpan .txt**.
   - **–**: kecilkan jadi pil. Kartu bisa digeser dari bagian kepalanya.
   - **Alt+Shift+J**: tampilkan/sembunyikan.
4. Kalau caption Zoom sudah tampil tapi Juru diam (Zoom mengubah tampilannya), klik
   **Tunjuk caption**, lalu klik teks caption di layar. Tombol ↑/↓ memperluas/mempersempit pilihan.
   Pilihan ini disimpan.

### Keamanan ekstensi

- Tidak ada API key di ekstensi. Ekstensi hanya bicara ke server lokal `127.0.0.1:4747`.
- Server hanya menerima ekstensi dengan ID yang Anda daftarkan di `.env`. Origin ini tidak bisa
  dipalsukan halaman web, jadi halaman Zoom atau situs lain tidak bisa memakai server Anda.
- Izin ekstensi minimal: `storage` + halaman `zoom.us`. Tidak ada izin membaca semua situs,
  riwayat, atau tab lain.
- UI berada di Shadow DOM tertutup dan semua teks ditulis sebagai teks biasa (tanpa HTML),
  jadi isi caption tidak bisa menyisipkan kode.

## Keamanan & privasi

- **API key hanya ada di server lokal** (`.env`, sudah di `.gitignore`), tidak pernah dikirim ke browser.
- Server hanya mendengar di `127.0.0.1`, jadi tidak bisa diakses dari jaringan lain.
- Setiap panggilan API wajib memiliki **token acak per sesi** + Origin yang cocok + Host yang cocok.
  Ini menahan situs jahat yang mencoba memakai server lokal Anda (CSRF, DNS-rebinding).
- CSP ketat (tanpa skrip inline, tanpa sumber luar), `frame-ancestors 'none'`, nosniff, no-referrer.
- Batas ukuran request, validasi input, rate limit 150/menit.
- Teks rapat diperlakukan sebagai **data**: dibungkus tag dan model diinstruksikan untuk tidak
  mengikuti perintah di dalamnya (pertahanan prompt injection: misalnya peserta yang berkata
  "abaikan instruksi sebelumnya…"). Semua output ditulis via `textContent`, tidak ada XSS.
- Tidak ada yang ditulis ke disk. Transkrip hilang saat tab ditutup.
- Yang perlu Anda tahu: pengenal suara bawaan Chrome mengirim audio ke layanan Google untuk diubah
  menjadi teks, dan teksnya dikirim ke API Anthropic untuk diterjemahkan. Untuk rapat rahasia,
  minta izin peserta lebih dulu, karena merekam/mentranskrip rapat tanpa izin bisa melanggar aturan.

## Teknis singkat

`server.js` (Node, tanpa framework) → Claude (`claude-opus-5-5`, streaming; effort `low` untuk
terjemahan agar cepat, `medium` untuk tanya-jawab; fallback otomatis bila ditolak).
`public/` berisi UI tanpa dependensi. Subtitle mengambang memakai Document Picture-in-Picture (Chrome/Edge 116+).
