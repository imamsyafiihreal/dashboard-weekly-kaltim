-- ============================================================================
-- LANGKAH 3A: DAFTARKAN 1 AKUN TUNGGAL SUPER ADMIN
-- ============================================================================
-- CARA PAKAI:
-- 1. Buka Supabase -> Authentication -> Users -> klik "Add user" -> "Create new user".
-- 2. Masukkan Email & Password kuat milik Anda, lalu CENTANG "Auto Confirm User".
-- 3. Ganti 'EMAIL_ADMIN_ANDA@gmail.com' dan 'ADMIN_KALTIM' di bawah ini, lalu klik Run.
-- ============================================================================

INSERT INTO public.user_profiles (
  user_id,
  username,
  role,
  id_sppg,
  must_change_password,
  is_active
)
SELECT
  id,
  'ADMIN_KALTIM',       -- Boleh diganti username admin pilihan Anda
  'super_admin',
  NULL,
  false,
  true
FROM auth.users
WHERE lower(email) = lower('EMAIL_ADMIN_ANDA@gmail.com')
ON CONFLICT (user_id) DO NOTHING;

-- Cek hasilnya (harus muncul 1 baris dengan role = super_admin):
SELECT user_id, username, role, is_active, created_at
FROM public.user_profiles
WHERE role = 'super_admin';
