/**
 * ============================================================================
 * DASHBOARD PUBLIK MONITORING MBG - PROVINSI KALIMANTAN TIMUR
 * Badan Gizi Nasional (BGN)
 * ============================================================================
 * PANDUAN SINGKAT:
 * 1. File ini (Kode.gs) bertugas sebagai "Backend" (Pengambil & Pengolah Data)
 *    dari Google Spreadsheet untuk dikirim ke tampilan web (Index.html).
 * 2. Ada 2 Sheet utama yang dibaca:
 *    - Sheet "REKAPITULASI" : Untuk angka KPI Utama, Grafik, & Tabel 10 Kab/Kota.
 *    - Sheet "KALTIM"       : Untuk daftar rinci per unit Dapur SPPG, Peta, & Sertifikasi.
 *
 * CATATAN KONVERSI HURUF KOLOM SPREADSHEET KE INDEKS ANGKA (row[...]):
 * Di pemrograman Apps Script, kolom dimulai dari angka 0 (bukan 1):
 *   A = 0  | B = 1  | C = 2  | D = 3  | E = 4  | F = 5  | G = 6  | H = 7
 *   I = 8  | J = 9  | K = 10 | L = 11 | M = 12 | N = 13 | O = 14 | P = 15
 *   Q = 16 | R = 17 | S = 18 | T = 19 | U = 20 | V = 21 | W = 22 | X = 23
 *   Y = 24 | Z = 25 | AA= 26 | AB= 27 | AC= 28 | AD= 29 | ...    | AQ= 42 | AW= 48
 * ============================================================================
 */

// Konfigurasi ID Spreadsheet dan Nama Sheet yang menjadi sumber data utama
var SPREADSHEET_ID = '1fD0XMxZt8kAYpguk1N9aDZNhm8fqqOTzoRbqOMJMD__Xhr57_wNLt0av';
var SHEET_NAME_REKAP = 'REKAPITULASI';
var SHEET_NAME_KALTIM = 'KALTIM';

/**
 * FUNGSI 1: doGet(e)
 * ----------------------------------------------------------------------------
 * Mendukung 2 mode pemanggilan:
 * 1. Default (Cloudflare Pages / API JSON): Mengembalikan JSON langsung untuk fetch(VITE_GAS_URL).
 * 2. Fallback HTML (?format=html): Menampilkan halaman HtmlService jika dibuka langsung.
 */
function doGet(e) {
  var format = (e && e.parameter && e.parameter.format) ? String(e.parameter.format).toLowerCase() : 'json';

  if (format === 'html') {
    var fileCandidates = ['Index Kaltim', 'Index', 'index'];
    var template = null;
    for (var i = 0; i < fileCandidates.length; i++) {
      try {
        template = HtmlService.createTemplateFromFile(fileCandidates[i]);
        if (template) break;
      } catch (err) {}
    }
    if (!template) {
      template = HtmlService.createTemplateFromFile('Index Kaltim');
    }
    return template.evaluate()
      .setTitle('Dashboard Publik MBG Kalimantan Timur - Badan Gizi Nasional')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1.0, viewport-fit=cover')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }

  try {
    var noCache = (e && e.parameter && e.parameter.nocache === '1');
    var payload = getKaltimDashboardData(noCache);
    return ContentService
      .createTextOutput(JSON.stringify(payload))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (errApi) {
    return ContentService
      .createTextOutput(JSON.stringify({
        error: true,
        message: errApi && errApi.message ? errApi.message : String(errApi)
      }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * FUNGSI PEMBANTU: include(filename)
 * ----------------------------------------------------------------------------
 * Membaca dan menyisipkan konten file HTML lain (seperti Style.html atau Script.html)
 * langsung ke dalam Index Kaltim.html saat dievaluasi oleh Google Apps Script.
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * FUNGSI 2: openTargetSpreadsheet()
 * ----------------------------------------------------------------------------
 * Membuka file Google Spreadsheet berdasarkan SPREADSHEET_ID di atas.
 * Jika gagal (misal ID kosong), otomatis mencoba membuka Spreadsheet yang
 * sedang menempel langsung dengan script ini (ActiveSpreadsheet).
 */
function openTargetSpreadsheet() {
  var ss = null;

  if (SPREADSHEET_ID && String(SPREADSHEET_ID).trim() !== '') {
    try {
      ss = SpreadsheetApp.openById(String(SPREADSHEET_ID).trim());
    } catch (errById) {
      ss = null;
    }
  }

  if (!ss) {
    try {
      ss = SpreadsheetApp.getActiveSpreadsheet();
    } catch (errActive) {
      ss = null;
    }
  }

  if (!ss) {
    throw new Error('Spreadsheet tidak dapat dibuka. Pastikan ID Spreadsheet benar atau script terhubung langsung di dalam Google Sheet.');
  }

  return ss;
}

/**
 * FUNGSI 3: findSheetByNameSafe(ss, targetName)
 * ----------------------------------------------------------------------------
 * Mencari tab Sheet (misal "REKAPITULASI" atau "KALTIM") secara aman.
 * Tahan terhadap perbedaan huruf besar/kecil atau spasi tidak sengaja di nama tab.
 */
function findSheetByNameSafe(ss, targetName) {
  if (!ss) return null;
  var exact = ss.getSheetByName(targetName);
  if (exact) return exact;

  var wanted = String(targetName || '').trim().toUpperCase();
  var sheets = ss.getSheets();

  for (var i = 0; i < sheets.length; i++) {
    var nameNorm = String(sheets[i].getName() || '').trim().toUpperCase();
    if (nameNorm === wanted) return sheets[i];
  }

  for (var j = 0; j < sheets.length; j++) {
    var namePart = String(sheets[j].getName() || '').trim().toUpperCase();
    if (namePart.indexOf(wanted) !== -1) return sheets[j];
  }

  return null;
}

/**
 * FUNGSI 4: toNum(val)
 * ----------------------------------------------------------------------------
 * Mengubah isi sel Spreadsheet menjadi angka bulat (Number) yang bersih.
 * - Jika sel kosong, berisi strip "-", atau error rumus (#REF!, #VALUE!), diubah jadi 0.
 * - Menghapus tanda pemisah ribuan (koma/titik) agar aman dijumlahkan.
 */
function toNum(val) {
  if (val === null || val === undefined || val === '' || val === '-') return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : Math.round(val);
  var s = String(val).trim();
  if (s.indexOf('=AI(') === 0 || s.indexOf('#') === 0) return 0;
  var cleaned = s.replace(/,/g, '').replace(/[^0-9.-]/g, '');
  var num = parseFloat(cleaned);
  return isNaN(num) ? 0 : Math.round(num);
}

/**
 * FUNGSI 5: toStr(val)
 * ----------------------------------------------------------------------------
 * Mengubah isi sel Spreadsheet menjadi teks (String) yang rapi.
 * - Jika isi sel berupa Tanggal (Date), otomatis diformat menjadi "dd/MM/yyyy".
 * - Menghapus spasi berlebih di awal dan akhir teks.
 */
function toStr(val) {
  if (val === null || val === undefined) return '';
  if (Object.prototype.toString.call(val) === '[object Date]') {
    if (isNaN(val.getTime())) return '';
    return Utilities.formatDate(val, Session.getScriptTimeZone() || 'GMT+8', 'dd/MM/yyyy');
  }
  var s = String(val).trim();
  if (s.indexOf('=AI(') === 0 || s.indexOf('#') === 0) return '-';
  return s;
}

/**
 * FUNGSI 6: normalizeKabName(raw)
 * ----------------------------------------------------------------------------
 * Menyeragamkan penulisan nama 10 Kabupaten/Kota di Kalimantan Timur.
 * Contoh: "1. Kab. Paser" atau "KALIMANTAN TIMUR - PASER" -> menjadi "PASER".
 * Tujuannya agar nama wilayah di Sheet REKAPITULASI, Sheet KALTIM, dan Peta
 * selalu cocok 100% saat difilter.
 */
function normalizeKabName(raw) {
  var s = toStr(raw).toUpperCase();
  s = s.replace(/^\d+\.\s*/, '');
  s = s.replace(/^KALIMANTAN\s+TIMUR\s*-\s*/i, '');
  s = s.replace(/\(.*?\)/g, '');
  s = s.replace(/^KAB\.?\s+/i, '');
  s = s.replace(/^KABUPATEN\s+/i, '');
  s = s.trim();

  if (s.indexOf('BALIKPAPAN') !== -1) return 'KOTA BALIKPAPAN';
  if (s.indexOf('SAMARINDA') !== -1) return 'KOTA SAMARINDA';
  if (s.indexOf('BONTANG') !== -1) return 'KOTA BONTANG';
  if (s.indexOf('PENAJAM') !== -1) return 'PENAJAM PASER UTARA';
  if (s.indexOf('KARTANEGARA') !== -1) return 'KUTAI KARTANEGARA';
  if (s.indexOf('KUTAI TIMUR') !== -1) return 'KUTAI TIMUR';
  if (s.indexOf('KUTAI BARAT') !== -1) return 'KUTAI BARAT';
  if (s.indexOf('MAHAKAM') !== -1) return 'MAHAKAM ULU';
  if (s.indexOf('BERAU') !== -1) return 'BERAU';
  if (s.indexOf('PASER') !== -1) return 'PASER';
  return s || 'LAINNYA';
}

/**
 * FUNGSI 7: maskNamePublic(fullName)
 * ----------------------------------------------------------------------------
 * Menyamarkan nama belakang petugas (Kepala SPPG, Ahli Gizi, Akuntan)
 * demi pelindungan data pribadi (UU PDP) pada portal publik.
 * Contoh: "Imam Syafiih" -> "Imam S."
 */
function maskNamePublic(fullName) {
  var s = toStr(fullName);
  if (!s || s === '-' || s.length < 2) return '-';
  s = s.replace(/\(.*?\)/g, '').replace(/[0-9+-]/g, '').trim();
  var parts = s.split(/\s+/);
  if (parts.length === 1) return parts[0];
  return parts[0] + ' ' + parts[1].charAt(0).toUpperCase() + '.';
}

// Titik Koordinat Tengah (Latitude, Longitude) untuk 10 Kabupaten/Kota Kaltim
var KALTIM_COORDS = {
  'KOTA SAMARINDA': [-0.5022, 117.1536],
  'KOTA BALIKPAPAN': [-1.2379, 116.8529],
  'KOTA BONTANG': [0.1333, 117.5000],
  'KUTAI KARTANEGARA': [-0.4412, 117.0064],
  'KUTAI TIMUR': [0.5432, 117.5518],
  'KUTAI BARAT': [-0.2319, 115.6888],
  'PASER': [-1.8844, 116.0969],
  'PENAJAM PASER UTARA': [-1.2483, 116.6853],
  'BERAU': [2.1557, 117.4925],
  'MAHAKAM ULU': [0.3833, 114.9333]
};

/**
 * FUNGSI 8: recordAndGetVisitorCount()
 * ----------------------------------------------------------------------------
 * Mencatat dan mengambil jumlah kunjungan Portal Publik secara permanen
 * menggunakan penyimpanan internal Apps Script (PropertiesService).
 * Menghasilkan: { total: totalKunjungan, today: kunjunganHariIni }
 */
function recordAndGetVisitorCount() {
  try {
    var props = PropertiesService.getScriptProperties();
    var todayStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'GMT+8', 'yyyy-MM-dd');

    var totalVisits = parseInt(props.getProperty('TOTAL_VISITS') || '0', 10);
    var lastDate = props.getProperty('LAST_VISIT_DATE') || '';
    var todayVisits = parseInt(props.getProperty('TODAY_VISITS') || '0', 10);

    // Jika berganti hari baru, reset hitungan "Hari ini" kembali ke 1
    if (lastDate !== todayStr) {
      todayVisits = 1;
      lastDate = todayStr;
    } else {
      todayVisits += 1;
    }
    totalVisits += 1;

    props.setProperties({
      'TOTAL_VISITS': String(totalVisits),
      'LAST_VISIT_DATE': lastDate,
      'TODAY_VISITS': String(todayVisits)
    });

    return {
      total: totalVisits,
      today: todayVisits
    };
  } catch (e) {
    return { total: 1, today: 1 };
  }
}

/**
 * FUNGSI 9: getKaltimDashboardData(forceRefresh)
 * ----------------------------------------------------------------------------
 * FUNGSI UTAMA yang dipanggil oleh frontend (Cloudflare Pages via fetch / google.script.run).
 * Menggunakan CacheService RAM (3 menit, chunked aman >100KB) agar Spreadsheet tidak
 * dibaca berulang kali saat ratusan pengunjung membuka dashboard bersamaan.
 */
function readChunkedCache_(keyPrefix) {
  try {
    var cache = CacheService.getScriptCache();
    var metaRaw = cache.get(keyPrefix + '_META');
    if (!metaRaw) return null;
    var count = parseInt(metaRaw, 10);
    if (!count || count < 1) return null;
    var keys = [];
    for (var i = 0; i < count; i++) {
      keys.push(keyPrefix + '_' + i);
    }
    var parts = cache.getAll(keys);
    var combined = '';
    for (var j = 0; j < keys.length; j++) {
      if (!parts[keys[j]]) return null;
      combined += parts[keys[j]];
    }
    return JSON.parse(combined);
  } catch (e) {
    return null;
  }
}

function writeChunkedCache_(keyPrefix, obj, ttlSeconds) {
  try {
    var cache = CacheService.getScriptCache();
    var jsonStr = JSON.stringify(obj);
    var chunkSize = 85000;
    var chunks = {};
    var idx = 0;
    for (var pos = 0; pos < jsonStr.length; pos += chunkSize) {
      chunks[keyPrefix + '_' + idx] = jsonStr.substring(pos, pos + chunkSize);
      idx++;
    }
    chunks[keyPrefix + '_META'] = String(idx);
    cache.putAll(chunks, ttlSeconds || 180);
  } catch (e) {}
}

function getKaltimDashboardData(forceRefresh) {
  var visitorData = recordAndGetVisitorCount();
  var cachedCore = forceRefresh ? null : readChunkedCache_('KALTIM_DASH_V1');

  if (!cachedCore) {
    var ss = openTargetSpreadsheet();
    var rekapKaltim = parseRekapKaltim(ss);
    var sppgDetail = parseSheetKaltimPublic(ss);

    var webAppUrl = '';
    try {
      webAppUrl = ScriptApp.getService().getUrl();
    } catch (errUrl) {}

    cachedCore = {
      provTotal: rekapKaltim.provTotal,
      kabList: rekapKaltim.kabList,
      kabMap: rekapKaltim.kabMap,
      sppgItems: sppgDetail,
      webAppUrl: webAppUrl
    };
    writeChunkedCache_('KALTIM_DASH_V1', cachedCore, 180);
  }

  var payload = {
    provTotal: cachedCore.provTotal,
    kabList: cachedCore.kabList,
    kabMap: cachedCore.kabMap,
    sppgItems: cachedCore.sppgItems,
    visitor: visitorData,
    webAppUrl: cachedCore.webAppUrl
  };

  return JSON.parse(JSON.stringify(payload));
}

/**
 * FUNGSI 10: parseRekapKaltim(ss)
 * ----------------------------------------------------------------------------
 * Membaca data agregat resmi dari Sheet "REKAPITULASI" khusus bagian Provinsi
 * Kalimantan Timur (10 Kabupaten/Kota + Baris TOTAL).
 *
 * PEMETAAN KOLOM SHEET "REKAPITULASI":
 * - row[0] / row[1] (Kolom A / B) : No & Nama Wilayah Kabupaten/Kota
 * - row[2]..row[5]  (Kolom C..F)  : Potensi Sasaran (Siswa, Bumil, Busui, Balita)
 * - row[6]          (Kolom G)     : Total Potensi Sasaran
 * - row[7]          (Kolom H)     : Target SPPG
 * - row[8]          (Kolom I)     : SPPG Beroperasi
 * - row[9]          (Kolom J)     : SPPG Stop / Evaluasi
 * - row[10]         (Kolom K)     : SPPG Belum Beroperasi (Persiapan)
 * - row[11]         (Kolom L)     : Total SPPG Terdata
 * - row[14]..row[16](Kolom O..Q)  : Realisasi PM Balita, Bumil, Busui
 * - row[17]         (Kolom R)     : Total Realisasi Kelompok 3B
 * - row[18]         (Kolom S)     : Realisasi PM Siswa
 * - row[19]         (Kolom T)     : Realisasi PM Tendik
 * - row[20]         (Kolom U)     : Realisasi PM Non-Tendik
 * - row[21]         (Kolom V)     : Total Seluruh Penerima Manfaat (PM)
 * - row[23,25,27,29](Kolom X,Z,AB,AD): Jumlah Sudah Sertifikasi (BPJS, SLHS, Chef, Halal)
 * - row[31]         (Kolom AF)    : Tanggal Update Data
 */
function parseRekapKaltim(ss) {
  var sheet = findSheetByNameSafe(ss, SHEET_NAME_REKAP);
  if (!sheet) {
    throw new Error('Sheet "' + SHEET_NAME_REKAP + '" tidak ditemukan di Spreadsheet.');
  }

  var data = sheet.getDataRange().getValues();
  var inKaltimSection = false;
  var kabList = [];
  var kabMap = {};
  var provTotal = null;

  // Penampung cadangan jika baris TOTAL di spreadsheet tidak terbaca
  var sumFallback = {
    wilayah: 'PROVINSI KALIMANTAN TIMUR',
    potSiswa: 0, potBumil: 0, potBusui: 0, potBalita: 0, potTotal: 0,
    targetSppg: 0, sppgBeroperasi: 0, sppgStop: 0, sppgBelum: 0, totalSppg: 0,
    pmBalita: 0, pmBumil: 0, pmBusui: 0, total3B: 0,
    pmSiswa: 0, pmTendik: 0, pmNonTendik: 0, totalPm: 0,
    bpjsSudah: 0, slhsSudah: 0, chefSudah: 0, halalSudah: 0,
    updateTanggal: '-'
  };

  for (var i = 0; i < data.length; i++) {
    var row = data[i];
    var c0 = toStr(row[0]);
    var c1 = toStr(row[1]);
    var upper0 = c0.toUpperCase();
    var upper1 = c1.toUpperCase();

    // Mulai membaca ketika menemukan header bagian "KALIMANTAN TIMUR"
    if (upper0.indexOf('KALIMANTAN TIMUR') !== -1 || upper1.indexOf('KALIMANTAN TIMUR') !== -1) {
      inKaltimSection = true;
      continue;
    }

    // Berhenti membaca jika sudah masuk ke blok provinsi lain di bawahnya
    if (inKaltimSection && (
        upper0.indexOf('PROVINSI KALIMANTAN UTARA') !== -1 ||
        upper0.indexOf('PROVINSI KALIMANTAN SELATAN') !== -1 ||
        upper0.indexOf('PROVINSI KALIMANTAN TENGAH') !== -1 ||
        upper0.indexOf('PROVINSI KALIMANTAN BARAT') !== -1 ||
        upper1.indexOf('PROVINSI KALIMANTAN UTARA') !== -1 ||
        upper1.indexOf('PROVINSI KALIMANTAN SELATAN') !== -1
    )) {
      break;
    }

    if (!inKaltimSection) continue;

    // Jika menemukan baris TOTAL / JUMLAH akhir Provinsi Kalimantan Timur
    if (upper0 === 'TOTAL' || upper1 === 'TOTAL' || upper0.indexOf('JUMLAH') === 0 || upper1.indexOf('JUMLAH') === 0) {
      var pSiswa = toNum(row[2]), pBumil = toNum(row[3]), pBusui = toNum(row[4]), pBalita = toNum(row[5]);
      var pTot = toNum(row[6]) > 0 ? toNum(row[6]) : (pSiswa + pBumil + pBusui + pBalita);

      var tSppg = toNum(row[7]);
      var sAktif = toNum(row[8]);
      var sStop = toNum(row[9]);
      var sBelum = toNum(row[10]);
      var totSppg = toNum(row[11]) > 0 ? toNum(row[11]) : (sAktif + sStop + sBelum);

      var mBalita = toNum(row[14]), mBumil = toNum(row[15]), mBusui = toNum(row[16]);
      var tot3B = toNum(row[17]) > 0 ? toNum(row[17]) : (mBalita + mBumil + mBusui);
      var mSiswa = toNum(row[18]), mTendik = toNum(row[19]), mNonTendik = toNum(row[20]);
      var totPm = toNum(row[21]) > 0 ? toNum(row[21]) : (tot3B + mSiswa + mTendik + mNonTendik);

      provTotal = {
        wilayah: 'PROVINSI KALIMANTAN TIMUR',
        potSiswa: pSiswa, potBumil: pBumil, potBusui: pBusui, potBalita: pBalita, potTotal: pTot,
        targetSppg: tSppg, sppgBeroperasi: sAktif, sppgStop: sStop, sppgBelum: sBelum, totalSppg: totSppg,
        pmBalita: mBalita, pmBumil: mBumil, pmBusui: mBusui, total3B: tot3B,
        pmSiswa: mSiswa, pmTendik: mTendik, pmNonTendik: mNonTendik, totalPm: totPm,
        bpjsSudah: toNum(row[23]), slhsSudah: toNum(row[25]), chefSudah: toNum(row[27]), halalSudah: toNum(row[29]),
        updateTanggal: toStr(row[31])
      };
      break;
    }

    // Membaca baris masing-masing dari 10 Kabupaten/Kota
    var candidateName = c1 || c0;
    if (!candidateName || upper1 === 'NAMA WILAYAH' || upper1.indexOf('NOTE') === 0) continue;

    var kabNorm = normalizeKabName(candidateName);
    if (!KALTIM_COORDS[kabNorm] && isNaN(parseFloat(c0))) continue;
    if (kabMap[kabNorm]) continue;

    var coord = KALTIM_COORDS[kabNorm] || [-0.5022, 117.1536];

    var potSiswa = toNum(row[2]), potBumil = toNum(row[3]), potBusui = toNum(row[4]), potBalita = toNum(row[5]);
    var potTotal = toNum(row[6]) > 0 ? toNum(row[6]) : (potSiswa + potBumil + potBusui + potBalita);

    var targetSppg = toNum(row[7]);
    var sppgBeroperasi = toNum(row[8]);
    var sppgStop = toNum(row[9]);
    var sppgBelum = toNum(row[10]);
    var totalSppg = toNum(row[11]) > 0 ? toNum(row[11]) : (sppgBeroperasi + sppgStop + sppgBelum);

    var pmBalita = toNum(row[14]), pmBumil = toNum(row[15]), pmBusui = toNum(row[16]);
    var total3B = toNum(row[17]) > 0 ? toNum(row[17]) : (pmBalita + pmBumil + pmBusui);
    var pmSiswa = toNum(row[18]), pmTendik = toNum(row[19]), pmNonTendik = toNum(row[20]);
    var rawTotPm = toNum(row[21]);
    var totalPm = rawTotPm > 0 ? rawTotPm : (total3B + pmSiswa + pmTendik + pmNonTendik);

    var itemObj = {
      wilayah: kabNorm,
      lat: coord[0],
      lng: coord[1],
      potSiswa: potSiswa, potBumil: potBumil, potBusui: potBusui, potBalita: potBalita, potTotal: potTotal,
      targetSppg: targetSppg, sppgBeroperasi: sppgBeroperasi, sppgStop: sppgStop, sppgBelum: sppgBelum, totalSppg: totalSppg,
      pmBalita: pmBalita, pmBumil: pmBumil, pmBusui: pmBusui, total3B: total3B,
      pmSiswa: pmSiswa, pmTendik: pmTendik, pmNonTendik: pmNonTendik, totalPm: totalPm,
      bpjsSudah: toNum(row[23]), slhsSudah: toNum(row[25]), chefSudah: toNum(row[27]), halalSudah: toNum(row[29]),
      updateTanggal: toStr(row[31])
    };

    kabList.push(itemObj);
    kabMap[kabNorm] = itemObj;

    // Menambahkan ke akumulasi cadangan (fallback)
    sumFallback.potSiswa += potSiswa;
    sumFallback.potBumil += potBumil;
    sumFallback.potBusui += potBusui;
    sumFallback.potBalita += potBalita;
    sumFallback.potTotal += potTotal;
    sumFallback.targetSppg += targetSppg;
    sumFallback.sppgBeroperasi += sppgBeroperasi;
    sumFallback.sppgStop += sppgStop;
    sumFallback.sppgBelum += sppgBelum;
    sumFallback.totalSppg += totalSppg;
    sumFallback.pmBalita += pmBalita;
    sumFallback.pmBumil += pmBumil;
    sumFallback.pmBusui += pmBusui;
    sumFallback.total3B += total3B;
    sumFallback.pmSiswa += pmSiswa;
    sumFallback.pmTendik += pmTendik;
    sumFallback.pmNonTendik += pmNonTendik;
    sumFallback.totalPm += totalPm;
    sumFallback.bpjsSudah += itemObj.bpjsSudah;
    sumFallback.slhsSudah += itemObj.slhsSudah;
    sumFallback.chefSudah += itemObj.chefSudah;
    sumFallback.halalSudah += itemObj.halalSudah;
  }

  return {
    provTotal: provTotal || sumFallback,
    kabList: kabList,
    kabMap: kabMap
  };
}

/**
 * FUNGSI 11: parseSheetKaltimPublic(ss)
 * ----------------------------------------------------------------------------
 * Membaca daftar seluruh unit Dapur SPPG dari Sheet "KALTIM" untuk ditampilkan
 * pada Tabel Direktori SPPG, Kartu Katalog, Peta Sebaran, dan Tabel Sertifikasi.
 *
 * PEMETAAN KOLOM SHEET "KALTIM" (SUDAH DISESUAIKAN & DIPERBAIKI):
 * - row[0]  (Kolom A)  : Nomor Urut
 * - row[1]  (Kolom B)  : ID SPPG
 * - row[2]  (Kolom C)  : Nama SPPG & Lokasi (Kecamatan/Kelurahan)
 * - row[3]  (Kolom D)  : Jenis SPPG (Mitra / Reguler / dll)
 * - row[4]  (Kolom E)  : Status Operasional SPPG (16 Status Rinci)
 * - row[5]  (Kolom F)  : Tanggal Operasional
 * - row[6]  (Kolom G)  : Nama Kepala SPPG (Disamarkan untuk publik)
 * - row[8]  (Kolom I)  : Akun Instagram
 * - row[9]  (Kolom J)  : Akun TikTok
 * - row[10] (Kolom K)  : Akun Facebook
 * - row[13] (Kolom N)  : Status BPJS Ketenagakerjaan
 * - row[14] (Kolom O)  : Status Sertifikat Laik Higiene Sanitasi (SLHS)
 * - row[15] (Kolom P)  : Status Sertifikasi Halal
 * - row[16] (Kolom Q)  : Status Sertifikasi Chef
 *
 * --- BAGIAN PENERIMA MANFAAT PER UNIT SPPG (KOLOM V s/d AC) ---
 * - row[21] (Kolom V)  : PM Balita
 * - row[22] (Kolom W)  : PM Ibu Hamil (Bumil)
 * - row[23] (Kolom X)  : PM Ibu Menyusui (Busui)
 * - row[24] (Kolom Y)  : Total Kelompok 3B (Jika kosong, otomatis V + W + X)
 * - row[25] (Kolom Z)  : PM Siswa
 * - row[26] (Kolom AA) : PM Tenaga Pendidik (Tendik / Guru)
 * - row[27] (Kolom AB) : PM Non-Tendik (Staf Kependidikan)
 * - row[28] (Kolom AC) : Total Penerima Manfaat (Jika kosong, otomatis Y + Z + AA + AB)
 *
 * --- BAGIAN INFORMASI TAMBAHAN ---
 * - row[37] (Kolom AL) : Tanggal Update
 * - row[38..40] (AM..AO): Keterangan Tambahan Status
 * - row[42] (Kolom AQ) : Nama Yayasan / Mitra Pengelola
 * - row[44/45]         : Nama Akuntan (Disamarkan)
 * - row[46/47]         : Nama Ahli Gizi (Disamarkan)
 * - Kolom Maps (Auto)  : Link Google Maps / Titik Koordinat Lokasi Dapur SPPG
 */
function parseSheetKaltimPublic(ss) {
  var sheet = findSheetByNameSafe(ss, SHEET_NAME_KALTIM);
  if (!sheet) return [];

  var data = sheet.getDataRange().getValues();
  var items = [];
  var currKab = 'LAINNYA';

  // Deteksi otomatis kolom Link Google Maps / Koordinat dari baris header (Default: Kolom AW / indeks 48)
  var gmapsColIdx = 48;
  for (var hr = 0; hr < Math.min(4, data.length); hr++) {
    for (var hc = 0; hc < data[hr].length; hc++) {
      var hText = toStr(data[hr][hc]).toLowerCase();
      if (hText.indexOf('maps') !== -1 || hText.indexOf('gmaps') !== -1 || hText.indexOf('koordinat') !== -1 || hText.indexOf('titik lokasi') !== -1) {
        gmapsColIdx = hc;
        break;
      }
    }
  }

  // Membaca baris demi baris mulai dari baris ke-3 (indeks 2)
  for (var r = 2; r < data.length; r++) {
    var row = data[r];
    var v0 = toStr(row[0]); // Kolom A: No
    var v1 = toStr(row[1]); // Kolom B: ID SPPG
    var v2 = toStr(row[2]); // Kolom C: Nama SPPG
    var v3 = toStr(row[3]); // Kolom D: Jenis SPPG

    var isNum0 = !isNaN(parseFloat(v0)) && isFinite(v0) && parseFloat(v0) > 0;

    // 1. Deteksi baris sub-judul pemisah wilayah Kabupaten/Kota (misal baris bertuliskan "1. KABUPATEN PASER")
    if (!isNum0 && v0 && !v1 && !v2) {
      var upperV0 = v0.toUpperCase();
      if (upperV0.indexOf('TOTAL') === -1 && upperV0.indexOf('JUMLAH') === -1) {
        currKab = normalizeKabName(v0);
      }
      continue;
    }

    // 2. Lewati jika baris ini adalah baris judul tabel (header) atau baris jumlah/subtotal
    var upperV2 = v2.toUpperCase();
    if (!v2 || upperV2 === 'NAMA SPPG' || upperV2.indexOf('JUMLAH') !== -1 || upperV2.indexOf('TOTAL') !== -1) {
      continue;
    }

    // 3. Pastikan nama Kabupaten/Kota terdeteksi (jika belum, tebak dari Nama SPPG)
    var rowKab = currKab;
    if (rowKab === 'LAINNYA') {
      var guessedKab = normalizeKabName(v2);
      if (KALTIM_COORDS[guessedKab]) {
        rowKab = guessedKab;
      }
    }

    // 4. PENGAMBILAN & PERHITUNGAN DATA PENERIMA MANFAAT (KOLOM V s/d AC)
    //    - Kolom V (21) = Balita, Kolom W (22) = Bumil, Kolom X (23) = Busui
    //    - Kolom Y (24) = Total 3B
    //    - Kolom Z (25) = PM Siswa
    //    - Kolom AA (26) = Tendik, Kolom AB (27) = Non-Tendik
    //    - Kolom AC (28) = Total Penerima Manfaat
    var balita = toNum(row[21]);
    var bumil = toNum(row[22]);
    var busui = toNum(row[23]);
    var col3B = toNum(row[24]);
    var tot3B = col3B > 0 ? col3B : (balita + bumil + busui);

    var siswa = toNum(row[25]);
    var tendik = toNum(row[26]);
    var nonTendik = toNum(row[27]);
    var colTotPm = toNum(row[28]);
    var totPm = colTotPm > 0 ? colTotPm : (tot3B + siswa + tendik + nonTendik);

    // 5. Deteksi kategori besar Status Operasional (BEROPERASI, BELUM, SUSPEND, KARHUTLA)
    var rawStatus = toStr(row[4]) || 'Belum beroperasi';
    var rawKet = toStr(row[38]) + ' ' + toStr(row[39]) + ' ' + toStr(row[40]);
    var combinedText = (rawStatus + ' ' + rawKet).toLowerCase();

    var hasSuspend = combinedText.indexOf('suspend') !== -1;
    var hasKarhutla = combinedText.indexOf('karhutla') !== -1 || combinedText.indexOf('kebakaran') !== -1 || combinedText.indexOf('asap') !== -1;

    var statusCategory = 'BELUM';
    var sLower = rawStatus.toLowerCase();

    if (hasKarhutla) {
      statusCategory = 'KARHUTLA';
    } else if (hasSuspend) {
      statusCategory = 'SUSPEND';
    } else if (sLower.indexOf('beroperasi') !== -1 && sLower.indexOf('belum') === -1 && sLower.indexOf('stop') === -1 && sLower.indexOf('berhenti') === -1) {
      statusCategory = 'BEROPERASI';
    } else if (sLower.indexOf('stop') !== -1 || sLower.indexOf('berhenti') !== -1 || sLower.indexOf('evaluasi') !== -1) {
      statusCategory = 'SUSPEND';
    }

    // 6. Masukkan data bersih unit SPPG ke dalam daftar untuk dikirim ke Frontend
    items.push({
      no: v0 || '-',
      idSppg: v1 || '-',
      namaSppg: v2,
      kabupaten: rowKab,
      jenisSppg: v3 || 'SPPG Mitra',
      status: rawStatus,
      statusCategory: statusCategory,
      tglOps: toStr(row[5]),
      kepalaSppg: maskNamePublic(row[6]),
      ig: toStr(row[8]),
      tiktok: toStr(row[9]),
      fb: toStr(row[10]),
      bpjs: toStr(row[13]) || '-',
      slhs: toStr(row[14]) || '-',
      halal: toStr(row[15]) || '-',
      chef: toStr(row[16]) || '-',
      pmBalita: balita,
      pmBumil: bumil,
      pmBusui: busui,
      total3B: tot3B,
      pmSiswa: siswa,
      pmTendik: tendik,
      pmNonTendik: nonTendik,
      totalPm: totPm,
      updateTanggal: toStr(row[37]),
      yayasan: toStr(row[42]) || '-',
      akuntan: maskNamePublic(row[45] || row[44]),
      ahliGizi: maskNamePublic(row[47] || row[46]),
      gmapsUrl: row.length > gmapsColIdx ? toStr(row[gmapsColIdx]) : ''
    });
  }

  return items;
}
