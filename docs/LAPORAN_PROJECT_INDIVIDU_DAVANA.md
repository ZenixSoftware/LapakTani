# LAPORAN PROGRES PROYEK INDIVIDU — LAPAKTANI

**Mata Kuliah**: Workshop Pemrograman Framework | **Institusi**: PSDKU PENS Sumenep | **Tanggal**: 23 November 2026

---

## 1. Identitas & Informasi Proyek

| Parameter | Detail Informasi |
| :--- | :--- |
| **Nama Lengkap** | M. Davana Yudista Firdausy |
| **NRP** | `3125522002` |
| **Peran dalam Proyek** | Ketua Tim / *Lead Full-Stack Architect* |
| **Akun GitHub & Trello** | `DavaYudist` (GitHub) / `Davana Yudist (@davanayudist)` |
| **Repositori & Branch Aktif** | `ZenixSoftware/LapakTani` (Branch: `valo-Branch` — `116` *commit* individu hingga *commit* `9151047`) |
| **Domain Aktif (Cloudflare Tunnel)** | Portal Web: `https://lapaktani.velosixraptor.my.id`<br>REST API: `https://api-lapaktani.velosixraptor.my.id/api` |

Dokumen ini memuat ringkasan progres, rincian implementasi, serta dokumentasi tangkapan layar (*screenshot*) dari seluruh modul yang telah diselesaikan secara individu pada pengembangan sistem **LapakTani** (ekosistem rantai pasok pertanian dan *e-commerce multi-role* Kabupaten Sumenep) berdasarkan pembagian papan Trello serta riwayat integrasi kode pada branch `valo-Branch`. Seluruh tugas yang menjadi tanggung jawab penulis telah diselesaikan dan diverifikasi secara menyeluruh pada sisi *backend*, portal web, maupun aplikasi *mobile* (APK).

---

## 2. Ringkasan Progres Tugas Individu

| Kode Trello / Tugas | Ruang Lingkup Pekerjaan | Status | Bukti Utama Kode & Endpoint |
| :---: | :--- | :---: | :--- |
| **`[US-04]`** | Registrasi & Autentikasi Multi-Role (JWT, RBAC 6 Peran, 256-bit `X-API-Key`, Penguncian Otoritas, Super Admin Governance) | **100% Selesai** | `authMiddleware.js`, `apiKeyMiddleware.js`, `authController.js`, `superAdminController.js`, `login_screen.dart`, `register_screen.dart`, `SuperAdminGovernanceHub.tsx` |
| **`[US-05]`** | Profil Petani, Asosiasi Poktan, Aktivasi Instan Penjual Retail & Pengajuan Upgrade B2B | **100% Selesai** | `profileController.js`, `agroSupplyChainController.js` (`/api/profiles/farmer`, `/api/store/apply`, `/api/store/upgrade-b2b`), `complete_farmer_profile_screen.dart`, `store_registration_screen.dart` |
| **`[US-06]`** | Validasi Akun Petani & Verifikasi Upgrade Penjual B2B oleh Penyuluh (PPL) | **100% Selesai** | `penyuluhController.js`, `agroSupplyChainController.js` (`/api/penyuluh/verify-farmer/:id`, `/api/penyuluh/stores/:id/verify-b2b`), `AuditDesk.tsx`, `PenyuluhStoreAndForumHub.tsx`, `penyuluh_hub_screen.dart` |
| **`[US-12]` & `[US-13]`** | Keranjang Belanja, Checkout ACID, Invoice, *Capped Hybrid Refund* & Isolasi Ketat Penjual (`403 SELLER_CANNOT_BUY`) | **100% Selesai** | `cartController.js`, `orderController.js`, `refundHelper.js` (`/api/cart`, `/api/orders/checkout`, `/api/orders/:id/cancel-with-refund`), `cart_screen.dart`, `checkout_screen.dart`, `buyer_orders_screen.dart` |
| **`[US-18]`**, **`[US-19]`** & **Forum Desa `[US-17]`** | Edukasi Pertanian, Badge Resmi Penyuluh, Forum Privat Desa & Antar-PPL, serta Peringatan Dini Hama (*Pest Alert*) | **100% Selesai** | `educationController.js`, `pestReportController.js` (`/api/education/articles`, `/api/pest-reports/active-alert`, `/api/petani/village-forum`), `education_feed_screen.dart`, `create_pest_report_screen.dart`, `pest_alert_banner.dart` |
| **`[US-22]`** | Bursa Kontrak Tanam B2B (*Open-Bid Lots*), *Post-Escrow Traceability* & Mesin Alokasi Defisit *Pro-Rata* | **100% Selesai** | `b2bLotController.js`, `b2bPoolController.js`, `agroSupplyChainController.js` (`/api/b2b/lots`, `/api/petani/harvest-reports/:id/declare-harvested`), `wholesale_detail_screen.dart`, `mitra_store_catalog_screen.dart`, `petani_simple_screen.dart` |
| **`[US-26]` & `[US-27]`** | Telemetri Kualitas Tanah 8-in-1 (*SmartAgri IoT*), AI Decision Support (RAG *Dual-Target*) & Peta Geospasial GIS | **100% Selesai** | `soil.js`, `penyuluhController.js` (`/api/monitoring-lahan`, `/api/penyuluh/soil-map`, `/api/penyuluh/rag-decision`, `/api/penyuluh/dispatch-decision`), `SumenepLandMonitoring.tsx`, `AiDecisionSupport.tsx`, `soil_telemetry_card.dart`, `soil_fertility_map_screen.dart` |
| **Arsitektur Lead #1** | Kepatuhan 9/9 Materi Teknis Wajib Perkuliahan (*MVP Backend Compliance*) | **100% Selesai** | `server.js` (`/api/system/mvp-compliance`), `uploadMiddleware.js`, `compressionMiddleware.js`, `nodeCache.js`, `redis.js`, `jobQueue.js`, `rateLimiter.js`, `encryption.js`, `notificationService.js` |
| **Arsitektur Lead #2** | *Global 4-Color White-Dominant Design System* & Perbaikan *Layout Overflow* Flutter | **100% Selesai** | `design_specs/DESIGN.md`, `lapaktani_web/src/index.css`, `tailwind.config.js`, `lapaktani_app/lib/core/theme/app_colors.dart`, `app_theme.dart` (71 berkas UI diselaraskan) |

> **Catatan Sinkronisasi Trello**: Seluruh kartu tugas (`[US-04]`, `[US-05]`, `[US-06]`, `[US-12]`, `[US-13]`, `[US-18]`, `[US-19]`, `[US-22]`, dan `[US-26]`) telah berstatus **`Done`** pada papan Trello. Khusus `[US-27]` masih tercatat **`In Progress`** pada ekspor Trello terakhir, namun seluruh kriteria penerimaannya telah **100% diselesaikan dan diverifikasi** pada branch `valo-Branch`.

---

## 3. Rincian Pekerjaan yang Diselesaikan & Bukti Tangkapan Layar (Web Portal, Aplikasi Mobile/APK, & Backend)

### 3.1 `[US-04]` Autentikasi Multi-Role, Penguncian Otoritas, & Keamanan Gateway

Modul ini mencakup pembangunan sistem autentikasi JWT berbasis 6 peran (`petani`, `penyuluh`, `penjual/admin`, `pembeli`, `dinas`, dan `superadmin`) berbasis *hashing* kata sandi `bcryptjs` dan pencatatan sesi pada Redis. Registrasi publik untuk peran `dinas`, `penyuluh`, dan `superadmin` juga dikunci (`HTTP 403 AUTHORITY_REGISTRATION_LOCKED`) agar akun otoritas hanya diterbitkan oleh Super Admin, serta diterapkan gerbang keamanan 256-bit `X-API-Key` menggunakan `crypto.timingSafeEqual`.

![Portal Web — Modal Login Multi-Role Otoritas](screenshots/01_web_login_portal.png)  
*Gambar 1. Portal Web (`lapaktani_web`): Modal masuk 6-Role Governance khusus Penyuluh BPP, Dinas Pertanian, dan Super Admin (`[US-04]`).*

![Portal Web — Super Admin Governance Hub](screenshots/02_web_superadmin_governance.png)  
*Gambar 2. Portal Web (`lapaktani_web`): Super Admin Governance Hub menampilkan kesehatan 9/9 modul MVP, statistik 24 pengguna 6-role, provisioning akun otoritas (registrasi publik terkunci), pengawasan toko 2-tier, dan rekap Platform Fee Ledger (`[US-04]` & `[US-13]`).*

![Aplikasi Mobile — Layar Login Multi-Role 1 APK](screenshots/11_apk_login_multirole.png)  
*Gambar 3. Aplikasi Mobile (`lapaktani_app`): Layar login terpadu dengan pemilihan peran cepat multi-role (Petani, Penyuluh BPP, Penjual, Pembeli) (`[US-04]`).*

![Aplikasi Mobile — Layar Registrasi Akun Publik](screenshots/12_apk_register_multirole.png)  
*Gambar 4. Aplikasi Mobile (`lapaktani_app`): Layar registrasi publik yang hanya membuka pilihan Pembeli, Penjual, dan Petani (peran otoritas Dinas, Penyuluh, dan Super Admin dikunci dari registrasi publik) (`[US-04]` & `[US-05]`).*

---

### 3.2 `[US-05]` & `[US-06]` Profil Petani, Aktivasi Instan Penjual Retail, & Verifikasi Upgrade B2B oleh Penyuluh

Pengembangan ini mengimplementasikan kelengkapan profil petani beserta enkripsi NIK 16 digit (`AES-256-CBC`) dan pemilih wilayah berjenjang Kabupaten Sumenep. Alur pendaftaran penjual juga disederhanakan agar pendaftar langsung aktif sebagai **Penjual Retail**, sementara peningkatan ke **Penjual B2B** diajukan melalui `/api/store/upgrade-b2b` untuk diverifikasi Penyuluh melalui `/api/penyuluh/stores/:id/verify-b2b` (apabila ditolak, toko Retail tetap aktif berjalan).

![Aplikasi Mobile — Aktivasi Toko Penjual Retail & Wilayah Sumenep](screenshots/13_apk_store_registration.png)  
*Gambar 5. Aplikasi Mobile (`lapaktani_app`): Formulir aktivasi instan toko Penjual Retail dengan pemilih wilayah berjenjang Kabupaten Sumenep (`[US-05]`).*

![Portal Web — Validasi & Persetujuan Akun Petani oleh Penyuluh](screenshots/03_web_validasi_petani_ppl.png)  
*Gambar 6. Portal Web (`lapaktani_web`): Antrean validasi & persetujuan akun petani oleh Penyuluh BPP lengkap dengan ringkasan binaan, filter geofencing, dan panel audit dokumen (`[US-06]`).*

![Portal Web — Verifikasi Upgrade Penjual B2B & Kuota Desa](screenshots/04_web_verifikasi_b2b_ppl.png)  
*Gambar 7. Portal Web (`lapaktani_web`): Antrean verifikasi upgrade Penjual B2B (`PENDING VERIFIKASI B2B`, aksi `Tolak B2B` / `ACC Penjual B2B`) serta konfigurasi kuota wilayah desa oleh Penyuluh (`[US-05]` & `[US-06]`).*

![Aplikasi Mobile — Dasbor Penyuluh Hub](screenshots/21_apk_penyuluh_hub_mobile.png)  
*Gambar 8. Aplikasi Mobile (`lapaktani_app`): Dasbor `PenyuluhHubScreen` menampilkan lencana Penyuluh Resmi, pintasan uji sampel tanah 8-in-1 Sumenep, sintesis AI RAG, dan antrean validasi petani (`[US-06]`, `[US-26]`, `[US-27]`).*

---

### 3.3 `[US-12]` & `[US-13]` Keranjang, Checkout ACID, *Capped Hybrid Refund*, & Isolasi Penjual

Bagian ini mencakup pengembangan manajemen keranjang dan transaksi *checkout* berbasis transaksi MySQL ACID dengan nomor *invoice* otomatis dan segel kriptografi `escrow_seal`. Aturan isolasi ketat ditegakkan bahwa seluruh akun Penjual dilarang melakukan pembelian (`HTTP 403 SELLER_CANNOT_BUY`), serta dirancang mesin *Capped Hybrid Refund* dengan rumus:

$$\text{Fee} = \min\Big(\text{Rp}50.000,\ \max\big(\text{Rp}10.000,\ \text{round}(2\% \times \text{Total})\big)\Big)$$

untuk pembatalan oleh Pembeli (dan `Rp0` jika dibatalkan Penjual) yang otomatis dicatat ke tabel `platform_fee_ledger`.

![Aplikasi Mobile — Beranda Pembeli & Katalog Komoditas](screenshots/10_apk_home_design_system.png)  
*Gambar 9. Aplikasi Mobile (`lapaktani_app`): Beranda Pembeli (`HomeDashboardScreen`) dengan tata letak bersih dominan putih, shortcut bursa partai B2B, filter kategori, dan navigasi bawah 4 tab (`[US-12]` & Sistem Desain Global).*

![Aplikasi Mobile — Layar Checkout & Rincian Pengiriman](screenshots/15_apk_cart_checkout.png)  
*Gambar 10. Aplikasi Mobile (`lapaktani_app`): Layar `CheckoutScreen` menampilkan tahap pengiriman/pembayaran, alamat terverifikasi, pilihan kurir berpendingin, voucher, serta proteksi enkripsi 256-bit (`[US-12]` & `[US-13]`).*

![Aplikasi Mobile — Riwayat Transaksi Pembeli](screenshots/16_apk_buyer_orders_refund.png)  
*Gambar 11. Aplikasi Mobile (`lapaktani_app`): Layar `BuyerOrdersScreen` (tab `Transaksi`) menampilkan daftar pesanan aktif, status pemrosesan, pelacakan, dan menu aksi pembatalan/refund (`[US-13]`).*

---

### 3.4 `[US-18]`, `[US-19]`, & Forum Desa `[US-17]`

Telah diselesaikan modul artikel edukasi dengan lencana **Penyuluh Resmi**, **Forum Privat Desa** antara petani dan penyuluh binaan, **Forum Antar-PPL**, serta sistem pelaporan dan peringatan dini serangan hama (*Pest Alert*) yang terhubung langsung ke aplikasi *mobile* dan basis data MySQL.

![Aplikasi Mobile — Edukasi Pertanian & Lencana Penyuluh Resmi](screenshots/18_apk_edukasi_penyuluh.png)  
*Gambar 12. Aplikasi Mobile (`lapaktani_app`): Linimasa `EducationFeedScreen` menampilkan artikel budidaya dengan lencana terverifikasi `Penyuluh Resmi • BPP Kabupaten Sumenep` (`[US-18]`).*

![Aplikasi Mobile — Formulir Pelaporan & Peringatan Dini Hama](screenshots/19_apk_pest_alert.png)  
*Gambar 13. Aplikasi Mobile (`lapaktani_app`): Layar `CreatePestReportScreen` untuk pelaporan serangan hama dan penyiaran peringatan dini berbasis Poktan (`[US-19]`).*

![Portal Web — Forum Privat Desa & Koordinasi Pupuk Subsidi](screenshots/05_web_forum_desa_ppl.png)  
*Gambar 14. Portal Web (`lapaktani_web`): Modul `Pupuk & Forum Desa` menampilkan konfirmasi distribusi pupuk subsidi dan Forum Privat Petani & PPL Desa Dungkek (`[US-17]`, `[US-18]`, `[US-19]`).*

---

### 3.5 `[US-22]` Bursa Kontrak B2B & Mesin Alokasi Defisit *Pro-Rata*

Pembangunan bursa penawaran lot partai besar (label `MENTAH` dan `SIAP_PAKAI`) dengan penyamaran identitas petani sumber sebelum status `PAID_ESCROW` serta fitur pengalihan sisa kuota B2B ke etalase retail. Pada sisi hulu, dirancang **Mesin Alokasi Defisit *Pro-Rata*** (`/api/petani/harvest-reports/:id/declare-harvested`) yang secara otomatis membagi ulang jatah panen secara proporsional apabila realisasi panen petani lebih rendah dari kontrak (contoh teruji: kontrak `200 kg + 100 kg` dengan realisasi `240 kg` otomatis dibagi menjadi `160 kg` dan `80 kg`).

![Aplikasi Mobile — Bursa Grosir & Partai B2B Pembeli](screenshots/14_apk_buyer_grosir_b2b.png)  
*Gambar 15. Aplikasi Mobile (`lapaktani_app`): Tab `Grosir` (`Bursa Grosir & Partai (B2B)`) menampilkan kuota panen borongan, progres serapan tonase, harga partai, dan estimasi panen (`[US-22]`).*

![Aplikasi Mobile — Etalase Toko Penjual B2B Terverifikasi](screenshots/20_apk_seller_etalase_b2b.png)  
*Gambar 16. Aplikasi Mobile (`lapaktani_app`): Layar `MitraStoreCatalogScreen` untuk akun Penjual menampilkan lencana `Penjual B2B Terverifikasi`, katalog retail/partai, harga grosir min. 30 kg, dan kontrol stok (`[US-05]` & `[US-22]`).*

![Aplikasi Mobile — Dasbor Petani (Siaran Panen, Pro-Rata, & Penawaran B2B)](screenshots/17_apk_petani_pro_rata_forum.png)  
*Gambar 17. Aplikasi Mobile (`lapaktani_app`): Dasbor `PetaniSimpleScreen` menampilkan siaran tanam, tombol `Umumkan Sudah Panen (Input Realisasi kg)` untuk pemicu alokasi Pro-Rata, serta rincian transparan tawaran Penjual B2B (`[US-22]` & Forum Desa).*

---

### 3.6 `[US-26]` & `[US-27]` Telemetri Tanah 8-in-1, Peta GIS, & AI Decision Support (RAG)

Modul ini mengintegrasikan penyimpanan 8 parameter sensor tanah (suhu, kelembapan, konduktivitas, pH, N, P, K, dan fertilitas) dengan peta geospasial interaktif **Leaflet** pada Portal Web (dilengkapi 12 filter komoditas/infrastruktur) dan aplikasi *mobile*. Diimplementasikan juga mesin **AI Decision Support** berbasis RAG (`/api/penyuluh/rag-decision`) yang menggabungkan data sensor, laporan hama, dan catatan harian petani untuk menghasilkan rekomendasi agronomi yang dapat dikirim ke Dinas dan/atau Petani.

![Portal Web — Peta Geospasial GIS Lahan & Infrastruktur Sumenep](screenshots/06_web_gis_peta_sumenep.png)  
*Gambar 18. Portal Web (`lapaktani_web`): Peta interaktif Leaflet Kabupaten Sumenep dengan 12 chip filter komoditas/infrastruktur, *marker cluster*, dan indikator warna tingkat kesuburan lahan (`[US-27]`).*

![Portal Web — Data Sensor Telemetri Tanah 8-in-1](screenshots/07_web_sensor_telemetri_8in1.png)  
*Gambar 19. Portal Web (`lapaktani_web`): Dasbor telemetri 8 parameter unsur hara tanah (*live*) serta rekapitulasi rata-rata 8 unsur per desa di Kabupaten Sumenep (`[US-26]`).*

![Portal Web — AI Decision Support RAG & Distribusi Tujuan Ganda](screenshots/08_web_ai_rag_decision.png)  
*Gambar 20. Portal Web (`lapaktani_web`): Mesin sintesis RAG (`AI Decision Support`) mengambil konteks sensor plot kritis Desa Dungkek, laporan OPT, dan log petani untuk menyusun rencana aksi tujuan ganda ke Dinas Pertanian & Petani (`[US-26]` & `[US-27]`).*

![Portal Web — AI Policy Brief & Kotak Masuk Eskalasi Dinas Pertanian](screenshots/09_web_dinas_policy_brief.png)  
*Gambar 21. Portal Web (`lapaktani_web`): Portal Dinas Pertanian menampilkan Kotak Masuk Rekomendasi & Eskalasi RAG Penyuluh, 3 pilar kebijakan tanah/air/intervensi kritis, serta zonasi komoditas (`[US-26]` & `[US-27]`).*

---

### 3.7 Kepatuhan 9/9 Materi Teknis MVP & Sistem Desain Global

Seluruh 9 komponen wajib perkuliahan pada *backend* (JWT, Multer + validasi *magic bytes*, Compression Gzip/Deflate, L1 Node Cache, L2 Redis Cache, Asynchronous Job Queue, Sliding-Window Rate Limiter, Enkripsi `AES-256-CBC` & `X-API-Key`, serta Notifikasi Transaksi & Server Loss Guard) diimplementasikan dan terpantau melalui `/api/system/mvp-compliance`. Selain itu, disajikan dokumen `design_specs/DESIGN.md` dan diterapkan sistem tema global 4 warna agraria di atas kanvas putih dominan (`#388E5C`, `#2B7A9E`, `#E5A93B`, `#3D3228`) lintas Web dan Flutter sekaligus memperbaiki seluruh galat `RenderFlex overflow` seperti tampak konsisten pada *Gambar 1* sampai dengan *Gambar 21*.

![Diagnostik Backend — Kepatuhan 9/9 Materi Wajib MVP & Uji Keamanan](screenshots/22_backend_mvp_compliance_9of9.png)  
*Gambar 22. Verifikasi langsung `GET /api/system/mvp-compliance?enqueue_test=true` (`HTTP 200 OK`, skor `9/9 (100%)` pada `MySQL 8.4 + Redis 6379`) beserta pengujian *live* proteksi `X-API-Key` (`401`), penguncian registrasi otoritas (`403 AUTHORITY_REGISTRATION_LOCKED`), L1 Node Cache (`MISS -> HIT`), dan L2 Redis Cache + Kompresi Gzip.*

---

## 4. Ringkasan Hasil Pengujian & Verifikasi

| Pengujian | Ringkasan Hasil Aktual | Status |
| :--- | :--- | :---: |
| **Audit Sintaks Backend (`node --check`)** | `55/55` berkas JavaScript pada `lapaktani_backend` lolos tanpa galat sintaks (*exit code* `0`). | **LULUS** |
| **Unit Verifikasi Modul Inti Backend** | Rumus *Capped Hybrid Refund* (`Rp200rb` $\rightarrow$ *fee* `Rp10rb`; `Rp1jt` $\rightarrow$ `Rp20rb`; `Rp5jt` $\rightarrow$ `Rp50rb`; Penjual $\rightarrow$ `Rp0`), `AES-256-CBC`, JWT 6 peran, L1 Node Cache `HIT`, dan kompresi Gzip (`1.811 bytes` $\rightarrow$ `53 bytes`) terverifikasi akurat. | **LULUS** |
| **Build Produksi Web Portal (`npm run build`)** | Kompilasi TypeScript dan Vite selesai bersih (`38` modul dalam `5,23` detik, *exit code* `0`). | **LULUS** |
| **Analisis & Uji Aplikasi Mobile (`Flutter`)** | `flutter analyze` menghasilkan `"No issues found!"` (`0` *error*/*warning*) dan `flutter test` lulus (`All tests passed!`). | **LULUS** |
| **Uji *End-to-End* (E2E) & Kepatuhan 9/9 MVP** | `/api/system/mvp-compliance` mengembalikan skor `9/9 (100%)`; L1/L2 Cache `HIT`, Rate Limiter `429`, blokir `403 AUTHORITY_REGISTRATION_LOCKED` & `SELLER_CANNOT_BUY`, *Pro-Rata* `240 kg` (`160/80 kg`), serta pencatatan `platform_fee_ledger` seluruhnya lulus uji. | **LULUS** |
