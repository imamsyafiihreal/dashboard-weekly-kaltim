/**
 * ============================================================================
 * LANGKAH 3B: SKRIP PROVISIONING MASSAL AKUN SPPG (1.500 - 2.000 USER)
 * ============================================================================
 * Tugas skrip ini:
 * 1. Mengambil daftar seluruh unit SPPG dari URL Web App Apps Script (/exec).
 * 2. Memasukkan/memperbarui data unit ke tabel public.sppg_units di Supabase.
 * 3. Membuatkan akun login untuk tiap ID SPPG yang belum punya akun:
 *    - Username Login   : ID SPPG (HURUF BESAR, contoh: NB6IYSSW)
 *    - Email Internal   : nb6iyssw@sppg.kaltim.internal (otomatis di belakang layar)
 *    - Password Awal    : id sppg (huruf kecil, contoh: nb6iyssw)
 *    - Wajib Ganti Sandi: true (must_change_password = true)
 *
 * CARA MENJALANKAN DI POWERSHELL:
 *   cd C:\Users\BGN\Documents\Dashboard-Kaltim-MBG
 *   $env:SUPABASE_URL="https://dyxgftvobwymplgbkkcj.supabase.co"
 *   $env:SUPABASE_SERVICE_ROLE_KEY="TEMPEL_SERVICE_ROLE_KEY_DISINI"
 *   $env:GAS_URL="https://script.google.com/macros/s/URL_EXEC_ANDA/exec"
 *   node scripts/provision_sppg.mjs
 * ============================================================================
 */

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim();
const SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const GAS_URL = (process.env.GAS_URL || '').trim();
const INTERNAL_DOMAIN = 'sppg.kaltim.internal';

if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !GAS_URL) {
  console.error('[GAGAL] Pastikan SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, dan GAS_URL sudah diisi di PowerShell.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function toInternalEmail(idSppg) {
  const clean = String(idSppg || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  return `${clean}@${INTERNAL_DOMAIN}`;
}

function normCert(val) {
  const s = String(val || '').trim();
  if (!s || s === '-') return 'Belum';
  return s;
}

async function main() {
  console.log('1. Mengambil daftar unit SPPG dari Google Apps Script...');
  const res = await fetch(GAS_URL, { method: 'GET', redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`Gagal mengambil data Apps Script (HTTP ${res.status})`);
  }
  const data = await res.json();
  if (data.error) {
    throw new Error(data.message || 'Apps Script mengembalikan error.');
  }

  const rawItems = Array.isArray(data.sppgItems) ? data.sppgItems : [];
  const validItems = rawItems.filter((it) => {
    const id = String(it.idSppg || '').trim().toUpperCase();
    return id && id !== '-';
  });

  // Deduplikasi berdasarkan id_sppg (HURUF BESAR)
  const unitMap = new Map();
  for (const it of validItems) {
    const idUpper = String(it.idSppg).trim().toUpperCase();
    if (!unitMap.has(idUpper)) {
      unitMap.set(idUpper, {
        id_sppg: idUpper,
        kabupaten: String(it.kabupaten || 'LAINNYA').trim().toUpperCase(),
        kecamatan: '-',
        kelurahan: '-',
        nama_sppg: String(it.namaSppg || idUpper).trim(),
        yayasan: String(it.yayasan || '-').trim(),
        jenis_sppg: String(it.jenisSppg || 'SPPG Mitra').trim(),
        status_operasional: String(it.status || 'Belum beroperasi').trim(),
        tgl_ops: String(it.tglOps || '-').trim(),
        kepala_sppg: String(it.kepalaSppg || '-').trim(),
        ahli_gizi: String(it.ahliGizi || '-').trim(),
        akuntan: String(it.akuntan || '-').trim(),
        ig: String(it.ig || '-').trim(),
        tiktok: String(it.tiktok || '-').trim(),
        fb: String(it.fb || '-').trim(),
        gmaps_url: String(it.gmapsUrl || '').trim(),
        bpjs_status: normCert(it.bpjs),
        slhs_status: normCert(it.slhs),
        halal_status: normCert(it.halal),
        chef_status: normCert(it.chef),
        pm_balita: Number(it.pmBalita) || 0,
        pm_bumil: Number(it.pmBumil) || 0,
        pm_busui: Number(it.pmBusui) || 0,
        pm_siswa: Number(it.pmSiswa) || 0,
        pm_tendik: Number(it.pmTendik) || 0,
        pm_non_tendik: Number(it.pmNonTendik) || 0,
      });
    }
  }

  const units = Array.from(unitMap.values());
  console.log(`   Ditemukan ${units.length} unit SPPG unik.`);

  // 2. Batch Upsert ke tabel sppg_units (per 200 baris)
  console.log('2. Menyimpan data master unit ke public.sppg_units...');
  for (let i = 0; i < units.length; i += 200) {
    const batch = units.slice(i, i + 200);
    const { error } = await supabase.from('sppg_units').upsert(batch, { onConflict: 'id_sppg' });
    if (error) throw new Error(`Gagal upsert batch ${i}: ${error.message}`);
  }
  console.log('   Selesai sinkron sppg_units.');

  // 3. Cek akun yang sudah terdaftar di user_profiles agar tidak dibuat ganda
  console.log('3. Memeriksa akun yang sudah terdaftar...');
  const existingSet = new Set();
  let from = 0;
  while (true) {
    const { data: rows, error } = await supabase
      .from('user_profiles')
      .select('id_sppg')
      .eq('role', 'sppg_unit')
      .range(from, from + 999);
    if (error) throw new Error(`Gagal membaca user_profiles: ${error.message}`);
    if (!rows || rows.length === 0) break;
    rows.forEach((r) => {
      if (r.id_sppg) existingSet.add(String(r.id_sppg).toUpperCase());
    });
    if (rows.length < 1000) break;
    from += 1000;
  }

  const toCreate = units.filter((u) => !existingSet.has(u.id_sppg));
  console.log(`   Sudah punya akun: ${existingSet.size} | Perlu dibuat baru: ${toCreate.length}`);

  let createdCount = 0;
  let failedCount = 0;

  for (const unit of toCreate) {
    const idUpper = unit.id_sppg;
    const initPassword = idUpper.toLowerCase();
    const internalEmail = toInternalEmail(idUpper);

    try {
      const { data: authRes, error: authErr } = await supabase.auth.admin.createUser({
        email: internalEmail,
        password: initPassword,
        email_confirm: true,
        user_metadata: {
          username: idUpper,
          id_sppg: idUpper,
          role: 'sppg_unit',
        },
      });

      if (authErr || !authRes?.user?.id) {
        throw new Error(authErr ? authErr.message : 'User ID tidak kembali dari Auth.');
      }

      const { error: profErr } = await supabase.from('user_profiles').insert({
        user_id: authRes.user.id,
        username: idUpper,
        role: 'sppg_unit',
        id_sppg: idUpper,
        must_change_password: true,
        is_active: true,
      });

      if (profErr) {
        throw new Error(profErr.message);
      }

      createdCount++;
      if (createdCount % 25 === 0 || createdCount === toCreate.length) {
        console.log(`   Progres akun baru: ${createdCount}/${toCreate.length}`);
      }
    } catch (err) {
      failedCount++;
      console.warn(`   [LEWAT] ${idUpper}: ${err.message}`);
    }
  }

  console.log('====================================================');
  console.log(`SELESAI! Akun baru dibuat: ${createdCount} | Gagal/Lewat: ${failedCount}`);
  console.log('Contoh login SPPG pertama kali:');
  if (units.length > 0) {
    const sample = units[0].id_sppg;
    console.log(`  Username : ${sample}`);
    console.log(`  Password : ${sample.toLowerCase()} (wajib ganti setelah masuk)`);
  }
}

main().catch((err) => {
  console.error('[ERROR FATAL]', err);
  process.exit(1);
});
