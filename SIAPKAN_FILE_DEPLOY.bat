@echo off
title Build & Siapkan ZIP Deploy Cloudflare Pages - Dashboard Kaltim MBG
cd /d "%~dp0"

echo ========================================================
echo   MEMPROSES BUILD DASHBOARD KALTIM MBG...
echo ========================================================
call npm.cmd run build
if %ERRORLEVEL% NEQ 0 (
  echo.
  echo [GAGAL] Proses build gagal. Periksa pesan error di atas lalu coba lagi.
  pause
  exit /b 1
)

echo.
echo ========================================================
echo   MEMBUAT FILE: SIAP_UPLOAD_CLOUDFLARE.zip
echo ========================================================
python -c "import os, zipfile; src='dist'; dst='SIAP_UPLOAD_CLOUDFLARE.zip'; zf=zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED); [zf.write(os.path.join(r,f), os.path.relpath(os.path.join(r,f), src).replace('\\','/')) for r,_,fs in os.walk(src) for f in fs]; zf.close(); print('Isi ZIP:', zipfile.ZipFile(dst).namelist())"

if %ERRORLEVEL% NEQ 0 (
  echo [PERINGATAN] Python tidak ditemukan, mencoba membuat zip via tar.exe bawaan Windows...
  tar -a -c -f SIAP_UPLOAD_CLOUDFLARE.zip -C dist .
)

echo.
echo ========================================================
echo   SELESAI! File SIAP_UPLOAD_CLOUDFLARE.zip sudah siap!
echo   Silakan unggah ke Cloudflare Pages.
echo ========================================================
explorer /select,"%~dp0SIAP_UPLOAD_CLOUDFLARE.zip"
pause
