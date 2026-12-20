#!/usr/bin/env node
/**
 * collect_dapodik.mjs
 *
 * Collecting & formatting data sekolah/posyandu Kalimantan Timur
 * ke format JSON Dashboard-Kaltim-MBG (`public/pilot-sekolah.json`)
 * sesuai kategori Juknis BGN 401.1/2025.
 *
 * Mode penggunaan:
 *   1. Impor dari CSV resmi (Dapodik / Data Referensi / Excel -> Save As CSV):
 *      node scripts/collect_dapodik.mjs --csv data_sekolah.csv
 *      node scripts/collect_dapodik.mjs --csv data_sekolah.csv --kecamatan "Balikpapan Selatan"
 *
 *   2. Cek/cari 1 sekolah via halaman publik Data Referensi Kemendikdasmen (by NPSN):
 *      node scripts/collect_dapodik.mjs --npsn 30401479
 *
 *   3. Validasi & ringkasan `public/pilot-sekolah.json` saat ini:
 *      node scripts/collect_dapodik.mjs --validate
 *
 * Opsi tambahan:
 *   --out <path>          Path output JSON (default: public/pilot-sekolah.json)
 *   --kabupaten <nama>    Filter berdasarkan Kabupaten/Kota
 *   --kecamatan <nama>    Filter berdasarkan Kecamatan
 *   --nama <kata>         Filter berdasarkan sebagian nama sekolah
 *   --npsn <kode>         Filter atau lookup NPSN tertentu
 *   --sppg <id_sppg>      Otomatis isi `dilayani_oleh_id_sppg` & `status_layanan: "dilayani"`
 *   --replace             Timpa seluruh file output (default: merge & pertahankan assignment SPPG)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_OUT = path.join(ROOT_DIR, 'public', 'pilot-sekolah.json');

// Bounding box kasar Kalimantan Timur untuk deteksi koordinat nyasar / 0
const KALTIM_BOUNDS = {
  minLat: -2.6,
  maxLat: 4.5,
  minLng: 113.5,
  maxLng: 119.5,
};

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      args[key] = true;
    } else {
      args[key] = next;
      i++;
    }
  }
  return args;
}

/**
 * Normalisasi jenjang sekolah ke kategori Juknis BGN 401.1/2025:
 * - PAUD/TK/KB/RA
 * - SD/MI
 * - SMP/MTs
 * - SMA/SMK/MA
 * - SLB/PKBM
 * - Posyandu (3B)
 */
export function normalizeJenjang(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return 'SD/MI';
  if (/POSYANDU|3B|BALITA|BUMIL|BUSUI/.test(s)) return 'Posyandu (3B)';
  if (/^(TK|KB|TPA|SPS|PAUD|RA)\b/.test(s) || /PAUD|TAMAN KANAK/.test(s)) {
    return 'PAUD/TK/KB/RA';
  }
  if (/^(SD|MI|SDN|SDS|MIN|MIS)\b/.test(s) || /SEKOLAH DASAR/.test(s)) {
    return 'SD/MI';
  }
  if (/^(SMP|MTS|SMPN|SMPS|MTSN|MTSS)\b/.test(s) || /MENENGAH PERTAMA/.test(s)) {
    return 'SMP/MTs';
  }
  if (/^(SMA|SMK|MA|SMAN|SMAS|SMKN|SMKS|MAN|MAS|MAK)\b/.test(s)) {
    return 'SMA/SMK/MA';
  }
  if (/SLB|PKBM|SKB|KESETARAAN|SANGGAR/.test(s)) {
    return 'SLB/PKBM';
  }
  return raw.trim();
}

export function isValidKaltimCoord(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat === 0 || lng === 0) return false;
  return (
    lat >= KALTIM_BOUNDS.minLat &&
    lat <= KALTIM_BOUNDS.maxLat &&
    lng >= KALTIM_BOUNDS.minLng &&
    lng <= KALTIM_BOUNDS.maxLng
  );
}

/**
 * Parser CSV/TSV ringan yang mendukung tanda kutip ("...") dan pemisah koma (,) atau titik koma (;).
 */
export function parseDelimitedText(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  const firstLine = lines[0];
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const delimiter = tabCount > commaCount && tabCount > semiCount ? '\t' : semiCount > commaCount ? ';' : ',';

  const splitRow = (line) => {
    const cells = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  };

  const headers = splitRow(lines[0]).map((h) =>
    h
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
  );

  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const values = splitRow(lines[i]);
    if (values.every((v) => v === '')) continue;
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = values[idx] ?? '';
    });
    rows.push(obj);
  }
  return rows;
}

function pick(row, keys) {
  for (const k of keys) {
    if (row[k] !== undefined && String(row[k]).trim() !== '') {
      return String(row[k]).trim();
    }
  }
  return '';
}

function toNumber(val, fallback = 0) {
  if (val === undefined || val === null || val === '') return fallback;
  const normalized = String(val).trim().replace(',', '.');
  const num = Number(normalized);
  return Number.isFinite(num) ? num : fallback;
}

export function mapCsvRowToRecord(row, defaultSppgId = '') {
  const npsn = pick(row, ['npsn', 'kode_npsn', 'id_sekolah']);
  const nama = pick(row, ['nama', 'nama_sekolah', 'nama_satuan_pendidikan', 'satuan_pendidikan']);
  const rawJenjang = pick(row, ['jenjang', 'bentuk_pendidikan', 'bentuk', 'tingkat']);
  const kabupaten = pick(row, ['kabupaten', 'kab_kota', 'kabupaten_kota', 'kota']).toUpperCase();
  const kecamatan = pick(row, ['kecamatan', 'kec']);
  const kelurahan = pick(row, ['kelurahan', 'desa_kelurahan', 'desa']);

  const lat = toNumber(pick(row, ['lat', 'lintang', 'latitude']), 0);
  const lng = toNumber(pick(row, ['lng', 'bujur', 'longitude', 'lon']), 0);

  const directPm = toNumber(pick(row, ['jumlah_pm', 'total_pm', 'pm']), NaN);
  const pd = toNumber(pick(row, ['pd', 'peserta_didik', 'jml_pd', 'siswa']), 0);
  const ptk = toNumber(pick(row, ['ptk', 'guru', 'tendik', 'jml_ptk']), 0);
  const jumlah_pm = Number.isFinite(directPm) ? directPm : pd + ptk;

  const sppgId = pick(row, ['dilayani_oleh_id_sppg', 'id_sppg', 'sppg']) || defaultSppgId || '';
  const rawStatus = pick(row, ['status_layanan', 'status']).toLowerCase();
  const status_layanan = ['dilayani', 'blank_spot', 'menolak'].includes(rawStatus)
    ? rawStatus
    : sppgId
      ? 'dilayani'
      : 'blank_spot';

  return {
    npsn,
    nama,
    jenjang: normalizeJenjang(rawJenjang || nama),
    kabupaten,
    kecamatan,
    kelurahan,
    lat,
    lng,
    jumlah_pm,
    dilayani_oleh_id_sppg: sppgId,
    status_layanan,
  };
}

/**
 * Lookup 1 sekolah via halaman publik Data Referensi Kemendikdasmen (non-API HTML).
 * Tidak melakukan bypass CAPTCHA/WAF; jika struktur halaman berubah atau diblokir, berhenti dengan pesan jelas.
 */
async function lookupByNpsn(npsn) {
  const cleanNpsn = String(npsn).trim();
  const url = `https://referensi.data.kemendikdasmen.go.id/pendidikan/npsn/${encodeURIComponent(cleanNpsn)}`;
  console.log(`Mengambil data publik NPSN ${cleanNpsn} dari ${url} ...`);

  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Dashboard-Kaltim-MBG-Collector/1.0',
      Accept: 'text/html',
    },
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} saat mengakses Data Referensi (${url}). Gunakan mode --csv sebagai alternatif.`);
  }

  const html = await res.text();
  if (/captcha|cloudflare|turnstile|verify you are human/i.test(html)) {
    throw new Error('Halaman dilindungi verifikasi anti-bot/CAPTCHA. Gunakan ekspor CSV resmi Dapodik dengan mode --csv.');
  }

  const stripTags = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const extractRow = (label) => {
    const re = new RegExp(`<td[^>]*>\\s*${label}\\s*<\\/td>\\s*<td[^>]*>[:\\s]*<\\/td>\\s*<td[^>]*>([\\s\\S]*?)<\\/td>`, 'i');
    const m = html.match(re);
    if (m) return stripTags(m[1]);
    const re2 = new RegExp(`<td[^>]*>\\s*${label}\\s*<\\/td>\\s*<td[^>]*>([\\s\\S]*?)<\\/td>`, 'i');
    const m2 = html.match(re2);
    return m2 ? stripTags(m2[1]) : '';
  };

  const nama = extractRow('Nama') || extractRow('Nama Satuan Pendidikan');
  if (!nama) {
    throw new Error(
      `Data NPSN ${cleanNpsn} tidak ditemukan di HTML Data Referensi. Pastikan NPSN benar atau gunakan --csv.`
    );
  }

  const jenjangRaw = extractRow('Bentuk Pendidikan') || extractRow('Jenjang');
  const kelurahan = extractRow('Desa/Kelurahan') || extractRow('Kelurahan');
  const kecamatan = extractRow('Kecamatan');
  const kabupaten = (extractRow('Kabupaten/Kota') || extractRow('Kab\\.-Kota/Negara')).toUpperCase();
  const lintangMatch = html.match(/Lintang\s*[:=]\s*(-?\d+(?:[.,]\d+)?)/i);
  const bujurMatch = html.match(/Bujur\s*[:=]\s*(-?\d+(?:[.,]\d+)?)/i);

  return {
    npsn: cleanNpsn,
    nama,
    jenjang: normalizeJenjang(jenjangRaw || nama),
    kabupaten,
    kecamatan,
    kelurahan,
    lat: lintangMatch ? toNumber(lintangMatch[1], 0) : 0,
    lng: bujurMatch ? toNumber(bujurMatch[1], 0) : 0,
    jumlah_pm: 0,
    dilayani_oleh_id_sppg: '',
    status_layanan: 'blank_spot',
  };
}

function filterRecords(records, args) {
  return records.filter((r) => {
    if (args.kabupaten && !r.kabupaten.toLowerCase().includes(String(args.kabupaten).toLowerCase())) return false;
    if (args.kecamatan && !r.kecamatan.toLowerCase().includes(String(args.kecamatan).toLowerCase())) return false;
    if (args.nama && !r.nama.toLowerCase().includes(String(args.nama).toLowerCase())) return false;
    if (args.npsn && args.csv && r.npsn !== String(args.npsn).trim()) return false;
    return true;
  });
}

function mergeRecords(existing, incoming, replace = false) {
  if (replace) return incoming;
  const byKey = new Map();
  const makeKey = (r) => (r.npsn ? `npsn:${r.npsn}` : `nama:${r.nama.toLowerCase()}|${r.kecamatan.toLowerCase()}`);

  for (const item of existing) {
    byKey.set(makeKey(item), item);
  }
  for (const item of incoming) {
    const key = makeKey(item);
    const prev = byKey.get(key);
    if (prev) {
      byKey.set(key, {
        ...prev,
        ...item,
        // Pertahankan mapping SPPG & jumlah PM jika data baru belum mengisinya
        jumlah_pm: item.jumlah_pm > 0 ? item.jumlah_pm : prev.jumlah_pm,
        dilayani_oleh_id_sppg: item.dilayani_oleh_id_sppg || prev.dilayani_oleh_id_sppg || '',
        status_layanan: item.dilayani_oleh_id_sppg
          ? item.status_layanan
          : prev.dilayani_oleh_id_sppg
            ? prev.status_layanan
            : item.status_layanan,
      });
    } else {
      byKey.set(key, item);
    }
  }
  return Array.from(byKey.values());
}

function validateAndSummarize(records) {
  let totalPm = 0;
  let dilayani = 0;
  let blankSpot = 0;
  let menolak = 0;
  const badCoords = [];

  for (const r of records) {
    totalPm += Number(r.jumlah_pm) || 0;
    if (r.status_layanan === 'dilayani') dilayani++;
    else if (r.status_layanan === 'menolak') menolak++;
    else blankSpot++;

    if (!isValidKaltimCoord(Number(r.lat), Number(r.lng))) {
      badCoords.push(`${r.npsn || '-'} | ${r.nama} (${r.lat}, ${r.lng})`);
    }
  }

  console.log('\n=== RINGKASAN DATA SEKOLAH / SASARAN ===');
  console.log(`Total Unit      : ${records.length}`);
  console.log(`Total PM        : ${totalPm.toLocaleString('id-ID')}`);
  console.log(`Dilayani        : ${dilayani}`);
  console.log(`Blank Spot      : ${blankSpot}`);
  console.log(`Menolak         : ${menolak}`);

  if (badCoords.length > 0) {
    console.warn(`\n⚠️  Ditemukan ${badCoords.length} unit dengan koordinat 0 / di luar Kaltim (perlu verifikasi):`);
    badCoords.slice(0, 15).forEach((line) => console.warn(`   - ${line}`));
    if (badCoords.length > 15) console.warn(`   ... dan ${badCoords.length - 15} lainnya.`);
  } else {
    console.log('✅ Semua koordinat valid berada di wilayah Kalimantan Timur.');
  }
}

async function main() {
  const args = parseArgs(process.argv);
  const outPath = path.resolve(args.out || DEFAULT_OUT);

  let existing = [];
  if (fs.existsSync(outPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(outPath, 'utf8'));
      if (Array.isArray(parsed)) existing = parsed;
    } catch (err) {
      console.warn(`⚠️  Gagal membaca ${outPath}: ${err.message}`);
    }
  }

  if (args.validate) {
    validateAndSummarize(existing);
    return;
  }

  let incoming = [];

  if (args.csv) {
    const csvPath = path.resolve(String(args.csv));
    if (!fs.existsSync(csvPath)) {
      console.error(`❌ File CSV tidak ditemukan: ${csvPath}`);
      process.exit(1);
    }
    const rawCsv = fs.readFileSync(csvPath, 'utf8');
    const rows = parseDelimitedText(rawCsv);
    incoming = rows
      .map((row) => mapCsvRowToRecord(row, typeof args.sppg === 'string' ? args.sppg : ''))
      .filter((r) => r.nama.length > 0);
    incoming = filterRecords(incoming, args);
    console.log(`✅ Membaca ${incoming.length} baris valid dari CSV (${path.basename(csvPath)}).`);
  } else if (args.npsn) {
    const rec = await lookupByNpsn(args.npsn);
    if (typeof args.sppg === 'string' && args.sppg) {
      rec.dilayani_oleh_id_sppg = args.sppg;
      rec.status_layanan = 'dilayani';
    }
    incoming = [rec];
    console.log(`✅ Ditemukan: ${rec.nama} (${rec.jenjang}) - ${rec.kecamatan}, ${rec.kabupaten}`);
  } else {
    console.log(`Penggunaan:
  node scripts/collect_dapodik.mjs --csv <file.csv> [--kecamatan "..."] [--sppg ID_SPPG]
  node scripts/collect_dapodik.mjs --npsn <kode_npsn> [--sppg ID_SPPG]
  node scripts/collect_dapodik.mjs --validate`);
    return;
  }

  const finalData = mergeRecords(existing, incoming, Boolean(args.replace));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(finalData, null, 2) + '\n', 'utf8');
  console.log(`💾 Tersimpan ke: ${outPath}`);
  validateAndSummarize(finalData);
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  main().catch((err) => {
    console.error(`❌ Error: ${err.message}`);
    process.exit(1);
  });
}
