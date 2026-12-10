-- ============================================================================
-- LANGKAH 2: SKEMA DATABASE & KEAMANAN RLS (SUPABASE / POSTGRESQL)
-- Dashboard Monitoring MBG Kalimantan Timur (2.000 SPPG + 1 Super Admin)
-- Cara pakai: Salin seluruh isi file ini -> buka SQL Editor di Supabase -> Run.
-- ============================================================================

-- 1. TABEL MASTER & OPERASIONAL UNIT SPPG
CREATE TABLE IF NOT EXISTS public.sppg_units (
  id_sppg            TEXT PRIMARY KEY,
  kabupaten          TEXT NOT NULL,
  kecamatan          TEXT NOT NULL DEFAULT '-',
  kelurahan          TEXT NOT NULL DEFAULT '-',
  nama_sppg          TEXT NOT NULL,
  yayasan            TEXT NOT NULL DEFAULT '-',
  jenis_sppg         TEXT NOT NULL DEFAULT 'SPPG Mitra',
  status_operasional TEXT NOT NULL DEFAULT 'Belum beroperasi',
  tgl_ops            TEXT DEFAULT '-',

  -- Personel Inti (Kontak WA bersifat privat, hanya untuk unit terkait & Admin)
  kepala_sppg        TEXT NOT NULL DEFAULT '-',
  ahli_gizi          TEXT NOT NULL DEFAULT '-',
  akuntan            TEXT NOT NULL DEFAULT '-',
  no_wa_privat       TEXT DEFAULT '',

  -- Media Sosial & Lokasi
  ig                 TEXT DEFAULT '-',
  tiktok             TEXT DEFAULT '-',
  fb                 TEXT DEFAULT '-',
  gmaps_url          TEXT DEFAULT '',

  -- Sertifikasi (Status resmi hanya boleh disahkan oleh Super Admin; bukti diisi SPPG)
  bpjs_status        TEXT NOT NULL DEFAULT 'Belum',
  bpjs_bukti         TEXT DEFAULT '',
  slhs_status        TEXT NOT NULL DEFAULT 'Belum',
  slhs_bukti         TEXT DEFAULT '',
  halal_status       TEXT NOT NULL DEFAULT 'Belum',
  halal_bukti        TEXT DEFAULT '',
  chef_status        TEXT NOT NULL DEFAULT 'Belum',
  chef_bukti         TEXT DEFAULT '',

  -- Penerima Manfaat (PM)
  pm_balita          INTEGER NOT NULL DEFAULT 0 CHECK (pm_balita >= 0),
  pm_bumil           INTEGER NOT NULL DEFAULT 0 CHECK (pm_bumil >= 0),
  pm_busui           INTEGER NOT NULL DEFAULT 0 CHECK (pm_busui >= 0),
  total_3b           INTEGER NOT NULL DEFAULT 0,
  pm_siswa           INTEGER NOT NULL DEFAULT 0 CHECK (pm_siswa >= 0),
  pm_tendik          INTEGER NOT NULL DEFAULT 0 CHECK (pm_tendik >= 0),
  pm_non_tendik      INTEGER NOT NULL DEFAULT 0 CHECK (pm_non_tendik >= 0),
  total_pm           INTEGER NOT NULL DEFAULT 0,

  updated_by         UUID,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sppg_units_kabupaten ON public.sppg_units (kabupaten);
CREATE INDEX IF NOT EXISTS idx_sppg_units_status ON public.sppg_units (status_operasional);

-- 2. TABEL PROFIL PENGGUNA & PENGUNCI TUNGGAL 1 SUPER ADMIN
CREATE TABLE IF NOT EXISTS public.user_profiles (
  user_id              UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username             TEXT NOT NULL UNIQUE,
  role                 TEXT NOT NULL CHECK (role IN ('super_admin', 'sppg_unit')),
  id_sppg              TEXT UNIQUE REFERENCES public.sppg_units(id_sppg) ON DELETE SET NULL,
  must_change_password BOOLEAN NOT NULL DEFAULT true,
  is_active            BOOLEAN NOT NULL DEFAULT true,
  last_login_at        TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_role_sppg_binding CHECK (
    (role = 'super_admin' AND id_sppg IS NULL)
    OR
    (role = 'sppg_unit' AND id_sppg IS NOT NULL)
  )
);

-- Pengunci mutlak: di level database hanya boleh ada MAKSIMAL 1 akun super_admin
CREATE UNIQUE INDEX IF NOT EXISTS idx_only_one_super_admin
  ON public.user_profiles (role)
  WHERE role = 'super_admin';

-- 3. TABEL AUDIT LOG PERUBAHAN DATA (APPEND-ONLY)
CREATE TABLE IF NOT EXISTS public.sppg_audit_logs (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_sppg        TEXT,
  actor_user_id  UUID,
  actor_username TEXT,
  action_type    TEXT NOT NULL,
  old_values     JSONB,
  new_values     JSONB,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_sppg_time
  ON public.sppg_audit_logs (id_sppg, created_at DESC);

-- 4. TABEL CACHE SNAPSHOT PUBLIK (1 BARIS JSON RINGKAS UNTUK HEMAT BANDWIDTH)
CREATE TABLE IF NOT EXISTS public.public_dashboard_snapshot (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  payload    JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.public_dashboard_snapshot (id, payload)
VALUES (1, '{"provTotal": {}, "kabList": [], "kabMap": {}, "sppgItems": []}'::jsonb)
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 5. FUNGSI BANTU RLS (ANTI-REKURSI DENGAN SECURITY DEFINER)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles
    WHERE user_id = auth.uid()
      AND role = 'super_admin'
      AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.my_sppg_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id_sppg
  FROM public.user_profiles
  WHERE user_id = auth.uid()
    AND role = 'sppg_unit'
    AND is_active = true
  LIMIT 1;
$$;

-- ============================================================================
-- 6. TRIGGER KEAMANAN KOLOM, HITUNG OTOMATIS PM, DAN AUDIT LOG
-- ============================================================================
CREATE OR REPLACE FUNCTION public.fn_sppg_units_before_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Jika yang mengedit bukan Super Admin (dan bukan service_role), kunci kolom master & status resmi
  IF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL AND NOT public.is_super_admin() THEN
    NEW.id_sppg            := OLD.id_sppg;
    NEW.kabupaten          := OLD.kabupaten;
    NEW.nama_sppg          := OLD.nama_sppg;
    NEW.jenis_sppg         := OLD.jenis_sppg;
    NEW.status_operasional := OLD.status_operasional;
    NEW.bpjs_status        := OLD.bpjs_status;
    NEW.slhs_status        := OLD.slhs_status;
    NEW.halal_status       := OLD.halal_status;
    NEW.chef_status        := OLD.chef_status;
  END IF;

  -- Hitung otomatis Total 3B dan Total Penerima Manfaat
  NEW.total_3b   := COALESCE(NEW.pm_balita, 0) + COALESCE(NEW.pm_bumil, 0) + COALESCE(NEW.pm_busui, 0);
  NEW.total_pm   := NEW.total_3b + COALESCE(NEW.pm_siswa, 0) + COALESCE(NEW.pm_tendik, 0) + COALESCE(NEW.pm_non_tendik, 0);
  NEW.updated_by := COALESCE(auth.uid(), NEW.updated_by);
  NEW.updated_at := now();

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sppg_units_before_write ON public.sppg_units;
CREATE TRIGGER trg_sppg_units_before_write
  BEFORE INSERT OR UPDATE ON public.sppg_units
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_sppg_units_before_write();

CREATE OR REPLACE FUNCTION public.fn_sppg_units_audit_log()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_username TEXT;
BEGIN
  SELECT username INTO v_username
  FROM public.user_profiles
  WHERE user_id = auth.uid()
  LIMIT 1;

  INSERT INTO public.sppg_audit_logs (
    id_sppg,
    actor_user_id,
    actor_username,
    action_type,
    old_values,
    new_values
  )
  VALUES (
    NEW.id_sppg,
    auth.uid(),
    COALESCE(v_username, 'system'),
    TG_OP,
    CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END,
    to_jsonb(NEW)
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sppg_units_audit_log ON public.sppg_units;
CREATE TRIGGER trg_sppg_units_audit_log
  AFTER INSERT OR UPDATE ON public.sppg_units
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_sppg_units_audit_log();

-- Kunci kolom sensitif pada user_profiles agar unit SPPG tidak bisa menaikkan role dirinya sendiri
CREATE OR REPLACE FUNCTION public.fn_user_profiles_protect()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL AND NOT public.is_super_admin() THEN
    NEW.user_id  := OLD.user_id;
    NEW.username := OLD.username;
    NEW.role     := OLD.role;
    NEW.id_sppg  := OLD.id_sppg;
    NEW.is_active := OLD.is_active;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_user_profiles_protect ON public.user_profiles;
CREATE TRIGGER trg_user_profiles_protect
  BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_user_profiles_protect();

-- ============================================================================
-- 7. AKTIFKAN ROW LEVEL SECURITY (RLS) & ATURAN HAK AKSES
-- ============================================================================
ALTER TABLE public.sppg_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sppg_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_dashboard_snapshot ENABLE ROW LEVEL SECURITY;

-- Policy: public_dashboard_snapshot (Publik hanya boleh baca snapshot, Admin boleh ubah)
DROP POLICY IF EXISTS "Snapshot publik dapat dibaca semua orang" ON public.public_dashboard_snapshot;
CREATE POLICY "Snapshot publik dapat dibaca semua orang"
  ON public.public_dashboard_snapshot
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Hanya Super Admin boleh kelola snapshot" ON public.public_dashboard_snapshot;
CREATE POLICY "Hanya Super Admin boleh kelola snapshot"
  ON public.public_dashboard_snapshot
  FOR ALL
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- Policy: sppg_units (Kepala SPPG terkunci hanya 1 baris miliknya; Super Admin semua)
DROP POLICY IF EXISTS "Baca unit SPPG milik sendiri atau Super Admin" ON public.sppg_units;
CREATE POLICY "Baca unit SPPG milik sendiri atau Super Admin"
  ON public.sppg_units
  FOR SELECT
  TO authenticated
  USING (public.is_super_admin() OR id_sppg = public.my_sppg_id());

DROP POLICY IF EXISTS "Edit unit SPPG milik sendiri atau Super Admin" ON public.sppg_units;
CREATE POLICY "Edit unit SPPG milik sendiri atau Super Admin"
  ON public.sppg_units
  FOR UPDATE
  TO authenticated
  USING (public.is_super_admin() OR id_sppg = public.my_sppg_id())
  WITH CHECK (public.is_super_admin() OR id_sppg = public.my_sppg_id());

DROP POLICY IF EXISTS "Tambah dan hapus unit hanya oleh Super Admin" ON public.sppg_units;
CREATE POLICY "Tambah dan hapus unit hanya oleh Super Admin"
  ON public.sppg_units
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "Hapus unit hanya oleh Super Admin" ON public.sppg_units;
CREATE POLICY "Hapus unit hanya oleh Super Admin"
  ON public.sppg_units
  FOR DELETE
  TO authenticated
  USING (public.is_super_admin());

-- Policy: user_profiles
DROP POLICY IF EXISTS "Baca profil sendiri atau Super Admin" ON public.user_profiles;
CREATE POLICY "Baca profil sendiri atau Super Admin"
  ON public.user_profiles
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_super_admin());

DROP POLICY IF EXISTS "Update profil sendiri atau Super Admin" ON public.user_profiles;
CREATE POLICY "Update profil sendiri atau Super Admin"
  ON public.user_profiles
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid() OR public.is_super_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_super_admin());

DROP POLICY IF EXISTS "Kelola user baru hanya Super Admin" ON public.user_profiles;
CREATE POLICY "Kelola user baru hanya Super Admin"
  ON public.user_profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_super_admin());

-- Policy: sppg_audit_logs (Hanya baca; tidak ada policy UPDATE/DELETE agar log anti-hapus)
DROP POLICY IF EXISTS "Baca log milik sendiri atau Super Admin" ON public.sppg_audit_logs;
CREATE POLICY "Baca log milik sendiri atau Super Admin"
  ON public.sppg_audit_logs
  FOR SELECT
  TO authenticated
  USING (public.is_super_admin() OR id_sppg = public.my_sppg_id());
