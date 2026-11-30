# Analisa Keamanan & Konsistensi Desain — LapakTani

Tanggal analisa: 30 November 2026 · Branch: `valo-Branch`
Cakupan: `lapaktani_backend` (Express 5 + MySQL + Redis), `lapaktani_web` (React + Vite + Tailwind), `lapaktani_app` (Flutter).

---

## Ringkasan

| Area | Status | Catatan singkat |
|---|---|---|
| Kebocoran secret di Git (file & riwayat commit) | ✅ Aman | Tidak ada `.env`, API key, private key, atau kredensial DB yang pernah ter-commit. `.gitignore` sudah benar. |
| Konfigurasi API key (`X-API-Key`) | ⚠️ Perlu perbaikan | Perbandingan sudah *constant-time*, tetapi key ikut ter-bundle ke aplikasi klien sehingga **bukan rahasia**. |
| Enkripsi data (AES-256) | ❌ Kritis | Kunci AES diturunkan dari `LAPAKTANI_API_KEY` — nilai yang sama yang dikirim ke klien. |
| JWT | ⚠️ Perlu perbaikan | Ada *fallback* secret hardcoded; token di Flutter tetap disalin ke penyimpanan plaintext. |
| Password | ⚠️ | bcrypt (cost 10) sudah baik, namun ada *backdoor* password demo yang aktif di kode login. |
| Webhook Midtrans | ✅ dengan catatan | Signature SHA-512 diverifikasi; namun signature yang benar ikut ditulis ke log. |
| Upload file | ✅ dengan catatan | Validasi MIME + ekstensi + *magic bytes* + nama UUID. Foto KTP disajikan publik tanpa auth. |
| SQL Injection | ✅ | Hampir semua query memakai *parameterized query* (`?`). |
| Konsistensi warna | ✅ Sangat konsisten | Token warna identik 1:1 di `DESIGN.md`, CSS web, dan `AppColors` Flutter. |
| Konsistensi tipografi & radius | ⚠️ Drift | Font sama (Plus Jakarta Sans), tetapi ukuran teks & radius banyak di luar skala desain. |

---

## 1. Keamanan API Key & Secret

### 1.1 Secret di repository — ✅ AMAN
- Pemindaian seluruh file ter-track dan **seluruh riwayat commit** (`git log --all -p`) dengan pola Google (`AIza…`), OpenAI/OpenRouter (`sk-…`), Groq (`gsk_…`), GitHub (`ghp_…`), AWS (`AKIA…`), private key PEM, dan connection-string berpassword: **tidak ditemukan**.
- Hanya `.env.example` (berisi placeholder) yang pernah ter-commit. `.env` asli di backend, web, dan app ter-ignore dengan benar.
- Gemini/AI provider key disimpan di tabel `system_settings` dalam bentuk terenkripsi dan ditampilkan termask (`maskApiKey`) — praktik yang baik.

### 1.2 `X-API-Key` bukan rahasia — ⚠️ SEDANG
- `lapaktani_app/pubspec.yaml` mendaftarkan `.env` sebagai **asset**, sehingga `API_KEY` ikut masuk ke APK/web build (terlihat di `build/web/assets/.env`). Siapa pun bisa mengekstraknya.
- `lapaktani_web` memakai `VITE_API_KEY`; semua variabel `VITE_*` di-*inline* ke bundle JavaScript publik.
- Dampak: `apiKeyMiddleware` hanya berfungsi sebagai *app identifier*/penyaring bot sederhana, **bukan kontrol keamanan**. Ini wajar asal tidak ada keputusan keamanan lain yang bergantung pada kerahasiaan key ini — dan masalahnya, ada (lihat 2.1).
- Sisi baik: `safeCompareKeys` memakai `crypto.timingSafeEqual` (tahan *timing attack*) dan server menolak berjalan tanpa key terkonfigurasi.

**Rekomendasi:** dokumentasikan bahwa `X-API-Key` bersifat publik; jangan pernah memakainya sebagai bahan kunci kriptografi. Untuk Flutter, gunakan `--dart-define` alih-alih file `.env` sebagai asset.

---

## 2. Enkripsi

### 2.1 Kunci AES diturunkan dari API key publik — ❌ KRITIS
`lapaktani_backend/src/utils/encryption.js`:
```js
const secretSource =
  process.env.ENCRYPTION_SECRET ||
  process.env.LAPAKTANI_API_KEY ||   // <- nilai ini ada di bundle web & APK
  process.env.JWT_SECRET ||
  'lapaktani_aes256_master_key_2026';
```
- `ENCRYPTION_SECRET` **tidak di-set** di `.env` backend maupun `.env.example`, sehingga kunci AES = `SHA-256(LAPAKTANI_API_KEY)`.
- `LAPAKTANI_API_KEY` sama dengan `API_KEY`/`VITE_API_KEY` yang dikirim ke klien (1.2). Artinya siapa pun yang memiliki dump database dapat mendekripsi **NIK, data KYC, dan API key AI provider** hanya dengan mengekstrak key dari aplikasi.
- Jika semua env kosong, dipakai string hardcoded yang ada di repo publik.

### 2.2 Mode AES-256-CBC tanpa autentikasi — ⚠️ SEDANG
- IV acak 16 byte per enkripsi sudah benar, tetapi CBC tanpa MAC tidak menjamin integritas (rentan *bit-flipping*/padding-oracle bila error dekripsi terekspos).
- **Rekomendasi:** migrasi ke `aes-256-gcm` (IV 12 byte + auth tag) dengan prefix versi baru `enc:v2:`; dekripsi `enc:v1:` tetap didukung untuk data lama.

**Rekomendasi perbaikan 2.1 (prioritas tertinggi):**
1. Tambahkan `ENCRYPTION_SECRET` (32 byte acak, mis. `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) ke `.env` & `.env.example`.
2. Hapus fallback ke `LAPAKTANI_API_KEY`, `JWT_SECRET`, dan string hardcoded; *fail fast* bila `ENCRYPTION_SECRET` kosong.
3. Jalankan skrip re-enkripsi: dekripsi dengan kunci lama → enkripsi ulang dengan kunci baru.
4. Rotasi `LAPAKTANI_API_KEY` dan Gemini API key karena keduanya sudah dianggap terekspos.

### 2.3 Password hashing — ✅
bcrypt dengan `genSalt(10)` pada `authController.register`. Layak; bisa dinaikkan ke cost 12.

---

## 3. Autentikasi & Otorisasi

| # | Temuan | Lokasi | Tingkat |
|---|---|---|---|
| 3.1 | **Backdoor password demo**: `DEMO_ALIAS_PASSWORDS` mengizinkan login `superadmin@lapaktani.id` dengan `superadmin123` (dan akun lain) selama hash di DB masih `password123`. Jika seed dipakai di produksi, akun Super Admin bisa diambil alih. | `authController.js:151-207` | ❌ Kritis |
| 3.2 | JWT secret fallback hardcoded `'lapaktani_secret_2026'` bila `JWT_SECRET` kosong → token bisa dipalsukan. | `authMiddleware.js:24` | ⚠️ Tinggi |
| 3.3 | Flutter menyimpan token ke `flutter_secure_storage` **dan juga** ke `SharedPreferences` (plaintext, 3 key berbeda), sehingga manfaat secure storage hilang. | `lapaktani_app/lib/core/services/api_service.dart:56-67` | ⚠️ Sedang |
| 3.4 | Web menyimpan JWT di `localStorage` (rentan dicuri via XSS). Untuk skala tugas ini masih umum; idealnya cookie `HttpOnly; Secure; SameSite`. | `lapaktani_web/src/services/api.ts:155-163` | ℹ️ Rendah |
| 3.5 | JWT berlaku 7 hari tanpa mekanisme revoke/refresh. Role disimpan di token, jadi pencabutan role tidak berlaku sampai token kedaluwarsa. | `authMiddleware.js` | ℹ️ Rendah |
| 3.6 | Registrasi mandiri untuk role Dinas/Penyuluh/Super Admin sudah diblokir. | `authController.js:21-27` | ✅ Baik |

**Rekomendasi:** hapus `DEMO_ALIAS_PASSWORDS` (atau aktifkan hanya bila `NODE_ENV !== 'production'`), wajibkan `JWT_SECRET` saat startup, hapus penulisan token ke `SharedPreferences` (cukup migrasi sekali lalu hapus key lama).

---

## 4. Keamanan API Lainnya

| # | Temuan | Tingkat |
|---|---|---|
| 4.1 | **Rate limiter percaya header `X-Forwarded-For`** dari klien. Penyerang cukup mengganti header ini tiap request untuk membypass limit (termasuk brute force login). Gunakan `app.set('trust proxy', 1)` lalu `req.ip`. | ⚠️ Tinggi |
| 4.2 | Bucket rate limiter (`Map`) tidak pernah dibersihkan → memori tumbuh terus (potensi DoS). Tambahkan sweeper periodik atau gunakan Redis. | ⚠️ Sedang |
| 4.3 | Webhook Midtrans menulis **signature yang benar** ke log saat mismatch, serta seluruh payload callback. Log menjadi oracle bagi siapa pun yang dapat membacanya. Gunakan juga perbandingan constant-time. | ⚠️ Sedang |
| 4.4 | `/uploads` disajikan statis **tanpa autentikasi**, termasuk folder `ktp/` (foto KTP). Nama file UUID membuatnya sulit ditebak, tetapi URL yang bocor = data pribadi terekspos. Sajikan KTP lewat endpoint ber-auth. | ⚠️ Sedang |
| 4.5 | `/api/health` mengembalikan `err.message` DB/Redis mentah; `/api/system/mvp-compliance` membuka detail internal (konfigurasi multer, cache, enkripsi) hanya dengan API key publik. Batasi ke Super Admin. | ℹ️ Rendah |
| 4.6 | Tidak ada security headers (`helmet`): tanpa HSTS, `X-Content-Type-Options`, CSP; header `X-Powered-By: Express` masih aktif. | ℹ️ Rendah |
| 4.7 | CORS: menerima semua subdomain `*.velosixraptor.my.id` dan `localhost` port berapa pun dengan `credentials: true`. Pertimbangkan membatasi localhost hanya di mode development. | ℹ️ Rendah |
| 4.8 | `express.json()` tanpa `limit` eksplisit (default 100kb — aman, tetapi sebaiknya eksplisit). | ℹ️ Info |
| 4.9 | Upload: validasi MIME + ekstensi + magic bytes + rename UUID + batas 10 MB. | ✅ Baik |
| 4.10 | SQL: query memakai placeholder `?`. Satu-satunya interpolasi (`ALTER TABLE … ${colDef}`) berasal dari konstanta migrasi internal, bukan input user. | ✅ Baik |
| 4.11 | Base URL AI provider dapat diatur Super Admin → potensi SSRF terbatas (hanya role tertinggi). | ℹ️ Info |

---

## 5. Konsistensi Desain

Sumber kebenaran: `design_specs/DESIGN.md` (LapakTani Agri-Commerce Design System).

### 5.1 Warna — ✅ Sangat konsisten
- 20 token warna di `DESIGN.md` (primary `#388E5C`, secondary `#2B7A9E`, tertiary `#E5A93B`, neutral `#3D3228`, error `#C94A29`, beserta tint/border/dark) **identik** dengan `--lt-*` di `lapaktani_web/src/index.css` dan `AppColors` di `lapaktani_app/lib/core/theme/app_colors.dart`.
- Web: tidak ada pemakaian palet default Tailwind (`bg-green-600`, dll.). Hex hardcoded di komponen hanya warna logo Google (wajar).
- Flutter: tidak ada `Color(0x…)` di luar folder `core/theme`, tidak ada `Colors.green/blue/...` liar.

### 5.2 Font — ✅ Konsisten
Plus Jakarta Sans dipakai di spesifikasi, Tailwind (`fontFamily.sans`), CSS global, dan `GoogleFonts.plusJakartaSansTextTheme()` di Flutter.

### 5.3 Skala tipografi — ⚠️ Drift
Spesifikasi hanya mengenal ukuran 10 / 12 / 14 / 15 / 16 / 18+ px. Kenyataannya:

| Ukuran | Web (`text-[Npx]`) | Flutter (`fontSize: N`) | Ada di spec? |
|---|---|---|---|
| 10 | 48 | 78 | ✅ label-sm |
| 10.5 | 29 | 79 | ❌ |
| 11 | 103 | 231 | ❌ |
| 11.5 | 65 | 141 | ❌ |
| 12 | 109 | 217 | ✅ body-sm/label-md |
| 12.5 | 63 | 85 | ❌ |
| 13 | 57 | 160 | ❌ |

- Web memiliki **647** nilai arbitrer `[Npx]`; Flutter ratusan `fontSize` literal alih-alih `Theme.of(context).textTheme`.
- Ukuran 10.5–11.5 px terlalu kecil untuk target pengguna (petani, sering di HP dan di luar ruangan) dan menyulitkan aksesibilitas.

**Rekomendasi:** daftarkan skala spec sebagai `fontSize` di `tailwind.config.js` (`text-label-sm`, `text-body-sm`, …) dan `TextTheme` di Flutter, lalu ganti 10.5/11/11.5 → 12 dan 12.5/13 → 14 secara bertahap.

### 5.4 Radius — ⚠️ Drift & penamaan bentrok
- Spec: `sm 4`, `DEFAULT 8`, `md 12`, `lg 16`, `xl 24`, `full`.
- Web tidak meng-override `borderRadius` di `tailwind.config.js`, sehingga `rounded-xl` = **12px** (default Tailwind) padahal `xl` di spec = 24px; `rounded-lg` = 8px padahal spec `lg` = 16px. Kartu (spec 16px) mayoritas memakai `rounded-xl` (12px).
- Flutter memakai 10 nilai radius berbeda; yang terbanyak `10` (203×), `14` (40×), `6` (52×), `20` (43×), `3`, `2` — tidak ada di skala spec.

**Rekomendasi:** definisikan `borderRadius` sesuai spec di Tailwind dan buat konstanta `AppRadius { sm=4, base=8, md=12, lg=16, xl=24 }` di Flutter; petakan 10→8 atau 12, 14→12 atau 16, 20→16 atau 24.

### 5.5 Struktur komponen — ℹ️
- Web sudah punya primitif bersama (`components/ui/PagePrimitives.tsx`) — bagus, tetapi beberapa komponen sangat besar (`SuperAdminGovernanceHub.tsx` 1.803 baris, `WebDirectMessageDrawer.tsx` 982 baris). Memecahnya akan memudahkan penerapan token secara konsisten.
- Hanya 8 `style={{…}}` inline di web — disiplin styling via kelas sudah baik.

---

## 6. Prioritas Perbaikan

1. **(Kritis)** Set `ENCRYPTION_SECRET` terpisah, hapus fallback, re-enkripsi data, rotasi `LAPAKTANI_API_KEY` & AI key.
2. **(Kritis)** Hapus/batasi `DEMO_ALIAS_PASSWORDS` dan pastikan akun seed produksi tidak memakai `password123`.
3. **(Tinggi)** Wajibkan `JWT_SECRET`; perbaiki rate limiter (`trust proxy` + `req.ip`).
4. **(Sedang)** Hentikan penyimpanan token di `SharedPreferences`; lindungi file KTP; jangan log signature Midtrans.
5. **(Sedang)** Migrasi AES-CBC → AES-GCM; tambah `helmet`.
6. **(Desain)** Tokenisasi skala tipografi & radius di Tailwind dan Flutter, lalu refactor bertahap.

---

## 7. Status Perbaikan (30 November 2026)

| Temuan | Status | Perubahan |
|---|---|---|
| 2.1 Kunci AES dari API key publik | ✅ Diperbaiki | `encryption.js` kini wajib memakai `ENCRYPTION_SECRET` (≥ 32 karakter, tidak boleh sama dengan `LAPAKTANI_API_KEY`); semua fallback dihapus. Server menolak start bila tidak di-set. |
| 2.2 AES-CBC tanpa autentikasi | ✅ Diperbaiki | Enkripsi baru memakai **AES-256-GCM** (`enc:v2:`). Data lama `enc:v1:` tetap terbaca dengan kunci lama dan otomatis di-enkripsi ulang ke v2 saat startup (`reencryptLegacySecrets` untuk `system_settings`). Ciphertext yang dimodifikasi ditolak. |
| 3.1 Backdoor password demo | ✅ Diperbaiki | Alias password hanya aktif bila `ENABLE_DEMO_ALIAS_LOGIN=true` dan `NODE_ENV` ≠ `production`. Tombol demo di `LoginModal.tsx` hanya muncul di `npm run dev` atau bila `VITE_ENABLE_DEMO_LOGIN=true`; password demo tidak lagi ada di bundle produksi. |
| 3.2 JWT secret hardcoded | ✅ Diperbaiki | `JWT_SECRET` wajib ≥ 32 karakter dan bukan nilai contoh; server gagal start bila lemah. Verifikasi dikunci ke `HS256`. Fallback di `routes/b2b.js` dihapus. `JWT_SECRET` lokal sudah dirotasi. |
| 3.3 Token Flutter plaintext | ✅ Diperbaiki | Token hanya disimpan di `flutter_secure_storage`; token lama di `SharedPreferences` dipindahkan sekali lalu dihapus. Plaintext hanya dipakai bila secure storage tidak tersedia di platform tersebut. |
| 4.1 Rate limiter bisa dibypass via `X-Forwarded-For` | ✅ Diperbaiki | Memakai `req.ip` + `app.set('trust proxy', TRUST_PROXY)` (default `loopback`). Header hanya dipercaya dari reverse proxy di host yang sama. |
| 4.2 Memori rate limiter tumbuh terus | ✅ Diperbaiki | Sweeper periodik menghapus bucket kedaluwarsa. |
| 4.3 Signature Midtrans di log | ✅ Diperbaiki | Signature yang benar dan payload lengkap tidak lagi di-log; perbandingan memakai `crypto.timingSafeEqual`. |
| 4.6 `X-Powered-By` | ✅ Diperbaiki | Dinonaktifkan. |
| 1.2, 3.4, 3.5, 4.4, 4.5, 4.7 dan bagian 5 (desain) | ⏳ Belum | Masih sesuai rekomendasi di atas. |

### Temuan tambahan saat perbaikan
- **NIK disimpan plaintext di database** (`user_profiles.nik_number`, `store_applications.nik`). Fungsi enkripsi hanya dipakai untuk respons API, bukan penyimpanan. Perlu migrasi terpisah karena banyak query (penyuluh, poktan, toko) membaca kolom ini.
- **Akun seed Super Admin memakai password `superadmin123`** (`migrate_streamlined_agro_flow.js`). Segera ganti password akun ini di server produksi.

### Langkah manual yang wajib dilakukan di server
1. Tambahkan `ENCRYPTION_SECRET` dan ganti `JWT_SECRET` dengan nilai acak di `.env` server produksi (lihat `lapaktani_backend/.env.example`). Mengganti `JWT_SECRET` membuat semua pengguna harus login ulang.
2. Bila reverse proxy (nginx/cloudflared) tidak berjalan di host yang sama, set `TRUST_PROXY` sesuai jumlah/alamat proxy.
3. Rotasi `LAPAKTANI_API_KEY` (di backend, web, dan app) serta Gemini API key, karena keduanya sudah dianggap terekspos.
4. Build ulang dan deploy web portal agar bundle lama yang berisi password demo terganti.
5. Ganti password akun `superadmin@lapaktani.id` dan akun demo lain di database produksi.

---

## 8. Perbaikan PII: Foto KTP Privat & Enkripsi NIK (30 November 2026)

| Temuan | Status | Perubahan |
|---|---|---|
| 4.4 Foto KTP publik di `/uploads` | ✅ Diperbaiki | KTP, swafoto+KTP, dan SK toko kini disimpan di `lapaktani_backend/private_uploads/{ktp,store_sk}/` (di luar static mount, di-ignore git). Akses hanya lewat `GET /api/files/private/:kategori/:berkas` (X-API-Key + JWT, sanitasi `path.basename`). Hak akses: **pemilik**, **Penyuluh**, **Super Admin**; selain itu `403`. `/uploads/ktp`, `/uploads/docs`, `/uploads/kyc` kini `401`. |
| Kepemilikan berkas | ✅ | Pemilik dicatat di tabel `private_files` saat unggah (endpoint `/api/upload/ktp` & `/store-sk` kini wajib login). Profil hanya boleh merujuk berkas privat milik sendiri — menempelkan URL KTP milik orang lain ditolak `400`. |
| NIK plaintext di MySQL | ✅ Diperbaiki | `user_profiles.nik_number` dan `store_applications.nik` kini berisi ciphertext AES-256-GCM (`VARCHAR(255)`) + kolom `nik_hash` (HMAC-SHA256 blind index, kunci diturunkan dari `ENCRYPTION_SECRET`). Keunikan NIK dipindah dari kolom ciphertext ke `UNIQUE(nik_hash)`; pencarian memakai `nik_hash = ?`. |
| Tampilan NIK | ✅ | Default termask (`3529**********01`). NIK lengkap hanya untuk Penyuluh & Super Admin (verifikasi). Dinas, Poktan, dan pemilik melihat versi termask. `nik_hash` tidak pernah dikirim ke klien. Klien boleh mengirim balik nilai termask = "NIK tidak berubah". |
| Migrasi data lama | ✅ | `src/config/migrate_pii_protection.js` (idempoten, jalan saat startup): enkripsi NIK plaintext/`enc:v1`, isi `nik_hash`, pindahkan berkas identitas lama dari `public/uploads` (termasuk KTP lama yang dulu diunggah ke folder `products/`) ke penyimpanan privat dan tulis ulang URL-nya. |
| Klien | ✅ | Web: komponen `PrivateImage` / `PrivateDocumentLink` (fetch ber-auth → Blob/ObjectURL, di-revoke saat unmount) dipakai di AuditDesk, FarmerDetailPanel, QueueTable, PenyuluhStoreAndForumHub. Flutter: unggah KTP & swafoto ke `/upload/ktp`, widget `PrivateNetworkImage` (header Authorization + X-API-Key, render dari memori). |

### Hasil verifikasi
- Uji end-to-end terhadap server & MySQL asli: **57/57 lulus** — 401 tanpa token/API key, 403 untuk petani lain/pembeli/penjual lain/dinas, 200 + byte identik untuk pemilik/Penyuluh/Super Admin, path traversal ditolak, gambar produk publik tetap 200, NIK tersimpan sebagai ciphertext + hash, duplikat NIK 409, backfill idempoten, `mvp-compliance` tetap **9/9 (100%)**.
- `node --check` seluruh berkas backend, `npm run build` (web) exit 0, `flutter analyze` tanpa isu, `flutter test` 10/10 lulus.

### Catatan
- Model data belum mengenal penugasan Penyuluh ke desa/petani tertentu (semua Penyuluh melihat seluruh antrean verifikasi), sehingga akses dokumen diberikan berdasarkan peran Penyuluh.
- `avatar_url` petani adalah swafoto yang memegang KTP; kini bersifat privat. Di feed edukasi, avatar penulis yang privat diganti `null` (klien menampilkan inisial).
- Di server produksi, migrasi berjalan otomatis saat backend di-restart. Backup database terlebih dahulu.
