# Panduan Deploy Dashboard Kaltim ke Cloudflare Pages (`weekly-report-kaltim.my.id`)

Folder ini adalah project khusus **Dashboard Publik Monitoring MBG Provinsi Kalimantan Timur** yang sudah dipisahkan dari *iframe* Google Sites agar lebih cepat, bebas batasan GPS, dan menggunakan `.env` (`VITE_GAS_URL`) seperti **Aplikasi MONITORING**.

---

## Langkah 1: Update & Deploy Backend Google Apps Script (`gas/Kode.gs`)
1. Buka proyek **Google Apps Script** Dashboard Kaltim Anda.
2. Salin seluruh isi file `gas/Kode.gs` dari folder ini ke editor Apps Script, lalu tekan `Ctrl + S`.
3. Klik **Deploy** -> **Kelola Deployment** -> klik ikon pensil (**Edit**) -> pilih **New Version** -> klik **Deploy**.
4. Salin **URL Web App** yang berakhiran `/exec`.

---

## Langkah 2: Pasang URL `/exec` di `.env.production` & Buat ZIP
1. Buka file `.env.production` di folder ini.
2. Ganti nilainya dengan URL `/exec` milik Anda:
   ```env
   VITE_GAS_URL=https://script.google.com/macros/s/AKfycb.../exec
   ```
3. Klik 2x file **`SIAPKAN_FILE_DEPLOY.bat`**.
   - Script akan menjalankan `npm run build` dan otomatis membuat file **`SIAP_UPLOAD_CLOUDFLARE.zip`**.

---

## Langkah 3: Upload ke Cloudflare Pages
1. Masuk ke **[https://dash.cloudflare.com](https://dash.cloudflare.com)**.
2. Pilih menu **Workers & Pages** -> **Create** -> tab **Pages** -> **Use direct upload**.
3. Beri nama project (misal `weekly-report-kaltim`), lalu unggah **`SIAP_UPLOAD_CLOUDFLARE.zip`** dan klik **Deploy site**.

---

## Langkah 4: Hubungkan Domain `weekly-report-kaltim.my.id` (IndoWebsite)
1. Tambahkan domain `weekly-report-kaltim.my.id` di Cloudflare (paket **Free $0**), lalu catat **2 Nameserver Cloudflare** yang diberikan.
2. Buka **Client Area IndoWebsite** -> menu **Domains** -> klik kelola **`weekly-report-kaltim.my.id`** -> **Manage Nameservers** -> ganti dengan 2 Nameserver dari Cloudflare, lalu simpan.
3. Setelah status domain di Cloudflare menjadi **Active**, buka project **`weekly-report-kaltim`** di Cloudflare Pages -> tab **Custom domains** -> klik **Set up a custom domain** -> masukkan `weekly-report-kaltim.my.id` -> **Activate domain**.
