# Dashboard Monitoring MBG Provinsi Kalimantan Timur (v2.0.0)

Portal publik dan arsitektur manajemen data **Program Makan Bergizi Gratis (MBG)** Badan Gizi Nasional (BGN) Provinsi Kalimantan Timur.

## Pembaruan Versi v2.0.0
- **BGN Sovereign Civic UI**: Desain baru bebas *template* generik, *Asymmetric Executive KPI Ledger*, peta sebaran interaktif + **Lokasi Saya (Live GPS)**, grafik peringkat 10 Kab/Kota, dan tabel rekapitulasi 2 mode (`Berdasarkan Mitra` vs `Berdasarkan Status SPPG`).
- **Direktori & Sertifikasi Lengkap**: Tampilan matriks 2x2 untuk 4 indikator sertifikasi (`SLHS`, `Halal`, `Chef`, `BPJS`) serta dukungan format Tabel & Kartu.
- **Siap Deploy Cloudflare Pages**: Konfigurasi Vite + `public/_headers` + `.env.example` (`VITE_GAS_URL`) + skrip `SIAPKAN_FILE_DEPLOY.bat`.
- **Backend Apps Script JSON + `CacheService`**: `gas/Kode.gs` mendukung endpoint JSON langsung dengan cache 3 menit aman >100 KB.
- **Persiapan Fondasi Login 2.000 SPPG + 1 Super Admin**: Skema PostgreSQL + Row Level Security (`supabase_schema_step2.sql`), pendaftaran Super Admin (`supabase_step3_super_admin.sql`), dan skrip provisioning massal (`scripts/provision_sppg.mjs`).

## Cara Menjalankan di Lokal / Build
```powershell
npm install
copy .env.example .env.production
# Isi VITE_GAS_URL pada .env.production
npm run build
```

> **Catatan Keamanan:** Jangan pernah mengunggah `.env`, `.env.production`, atau `SUPABASE_SERVICE_ROLE_KEY` ke repositori publik GitHub.
