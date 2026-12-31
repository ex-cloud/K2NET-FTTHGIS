---
name: native-mobile-field-app
description: >-
  Use this skill whenever creating, modifying, testing, or releasing features in the
  K2NET Native Mobile Field Ops application (apps/mobile-field, Capacitor 6+ Android/iOS,
  FieldNativeController/FieldNativeService, FCM/APNs push in notification-gateway,
  Offline PMTiles, BLE OPM, or In-App Version & OTA Patch Updates). Enforces Zero-Trust
  4-Gate onboarding, OWASP MASVS-L2, Native SQLite FieldStorageDriver, 0-duplication
  reuse of /field tabs, and mandatory pnpm verify:mobile unit testing.
---

# SOP: Pengembangan & Quality Gate Aplikasi Native Mobile (`apps/mobile-field`)

Gunakan skill ini setiap kali membangun, memodifikasi, mengetes, atau merilis pembaruan pada aplikasi native Android & iOS K2NET Field Operations (`apps/mobile-field/`), backend native telemetry (`FieldNativeController`/`FieldNativeService`), maupun push adapter (`services/notification-gateway`).

## Referensi Arsitektur Wajib
- **PRD Internasional**: [`docs/sop_sdlc/specs/prd-native-mobile-field-ops.md`](file:///opt/project5/docs/sop_sdlc/specs/prd-native-mobile-field-ops.md)
- **Threat Model OWASP MASVS-L2**: [`docs/sop_sdlc/security/threat-model-mobile-field-ops.md`](file:///opt/project5/docs/sop_sdlc/security/threat-model-mobile-field-ops.md)
- **Keputusan Arsitektur**: [`ADR-0047`](file:///opt/project5/docs/sop_sdlc/adr/0047-agent1-arsitektur-native-mobile-app-capacitor-dan-field-ops-v2-enterprise.md)
- **Domain Quality Gate**: [`docs/sop_sdlc/qa/quality-gate-checklist.md`](file:///opt/project5/docs/sop_sdlc/qa/quality-gate-checklist.md)

---

## 1. Struktur Workspace & Prinsip Anti-Duplikasi (WAJIB)
- **Unified Workspace**: Android (`android/`) dan iOS (`ios/`) WAJIB berada di dalam 1 workspace monorepo **`apps/mobile-field/`** (berbasis Capacitor 6+ + Vite 6 + React 19).
- **Zero Duplikasi Fitur `/field`**: Seluruh tab kerja (`FieldWorkOrdersTab`, `FieldOdpMapTab`, `FieldOntScannerTab`, `FieldSyncQueueTab`), `useFieldOpsSessionCore`, dan `fieldSyncEngine` WAJIB di-reuse dari `@tenant-field/...` (`apps/studio-tenant/src/`). **Dilarang menyalin-tempel komponen tab lapangan.**
- **Pluggable Storage (`FieldStorageDriver`)**: Di browser tetap menggunakan IndexedDB; di aplikasi native WAJIB mengaktifkan `SqliteFieldStorageDriver` (`@capacitor-community/sqlite`) lewat `registerFieldStorageDriver()` agar data offline tahan OS cache eviction.
- **Konfigurasi Dinamis (0 Hardcode)**: `MOBILE_APP_ID`, `MOBILE_APP_NAME`, `MOBILE_DEEP_LINK_SCHEME`, dan URL rilis WAJIB berasal dari environment variable / endpoint `GET /api/v1/field/native/client-policy` & `version-check`.

---

## 2. 4 Gerbang Zero-Trust & Standar Keamanan OWASP MASVS-L2
1. **Gerbang 1 — Device Eligibility & Security Posture (`DeviceCheckScreen.tsx`)**:
   - Memeriksa Android API ≥ 28 (`targetSdk 35`), iOS ≥ 15.0, WebGL2, Kamera, GPS, Storage ≥ 250 MB, Kunci Layar OS aktif, Root/Jailbreak (`WARN_AND_AUDIT` default, dapat diubah Tenant Admin ke `BLOCK`), dan **Mock GPS / Fake GPS wajib `BLOCK`**.
2. **Gerbang 2 — Multi-Tenant QR Onboarding (`WorkspaceOnboardingScreen.tsx`)**:
   - 1 binary global melayani seluruh mitra ISP (`<slug>.kdua.net`). Wajib menolak subdomain reserved (`system-gis`, `auth-gis`, `default`), HTTP cleartext, dan domain asing, serta memverifikasi live ke `/api/v1/auth/tenant-context`.
3. **Gerbang 3 — OIDC PKCE RFC 8252 (`oidcNative.ts`)**:
   - Login Keycloak (`k2net-tenants`) WAJIB melalui System Browser (Chrome Custom Tabs / `ASWebAuthenticationSession`) dengan PKCE `S256` — **dilarang form password di WebView**.
4. **Gerbang 4 — Biometric Lock, Privacy Blur & Full Local Wipe**:
   - Privacy Screen Blur aktif saat aplikasi ke background (`appStateChange`).
   - Saat Sign Out, Ganti Workspace, menerima `403 DEVICE_REVOKED`, atau menerima Silent Push `DEVICE_REVOKED_WIPE`: WAJIB menjalankan `performFullLocalSecurityWipe()` (hapus Keystore/Keychain token, device ID, SQLite, IndexedDB, foto pending).
5. **Transport & Manifest Guardrails**:
   - Android: `cleartextTrafficPermitted="false"` di `network_security_config.xml`, `allowBackup="false"`, `minSdkVersion >= 28`, `targetSdkVersion >= 35`.
   - iOS: `PrivacyInfo.xcprivacy` wajib ada, `NSAllowsArbitraryLoads = false`, seluruh usage descriptions lengkap.

---

## 3. Tata Kelola Versi, Tab Aplikasi & Pembaruan Patch OTA (WAJIB)
- **Tab Aplikasi / Versi (`AppVersionTab.tsx`)**: Setiap rilis/pengembangan baru WAJIB mempertahankan tab informasi versi (`App Version`, `Active Patch`, `Release Channel`, `Platform & Storage`, `Release Notes`) di navigasi bawah aplikasi.
- **Alur Pembaruan Dinamis (`GET /api/v1/field/native/version-check`)**:
  - `UP_TO_DATE`: Aplikasi & patch terkini.
  - `PATCH_AVAILABLE`: End-user dapat klik **Update Patch Sekarang** → mengunduh bundle patch HTTPS, **WAJIB memverifikasi checksum SHA-256** (`PATCH_CHECKSUM_MISMATCH` membatalkan update), lalu menerapkan patch tanpa menghapus antrean outbox SQLite/IndexedDB.
  - `BINARY_UPDATE_AVAILABLE`: Banner + tombol unduh rilis APK / Play Store / App Store (`https://` only).
  - `FORCE_UPDATE_REQUIRED`: Memblokir akses operasional bila versi aplikasi di bawah `minAndroidVersion`/`minIosVersion` kebijakan tenant.
- **Increment Versi**: Setiap pembaruan fitur/bugfix mobile WAJIB memperbarui versi/patch di `apps/mobile-field/package.json` & `MOBILE_LATEST_PATCH_VERSION` (atau `MOBILE_LATEST_ANDROID_VERSION`/`MOBILE_LATEST_IOS_VERSION`) serta menambahkan test unit untuk logika baru.

---

## 4. Mandatory Quality Gate & Unit Testing (`scripts/verify-mobile.sh`)

> 🛑 **ATURAN MUTLAK**: Dilarang melakukan commit, push, atau menandai fase mobile selesai sebelum `pnpm verify:mobile` (dan `--full` bila menyentuh Java/Go) lulus **100% (0 Error, 0 Warning)**!

```bash
# 1. Verifikasi standar mobile (TypeScript strict, ESLint --max-warnings 0, Vitest, Manifest OWASP, Vite Build, i18n EN/ID)
pnpm verify:mobile

# 2. Verifikasi penuh lintas stack (+ Spring Boot FieldNative/Push/Security tests + Go notification-gateway tests)
bash scripts/verify-mobile.sh --full
```

### Checklist Wajib Sebelum Commit
- [ ] `pnpm verify:mobile` lulus 100% (0 TS error, 0 ESLint warning, seluruh Vitest PASS).
- [ ] Semua teks baru terdaftar simultan di `packages/i18n/src/locales/en/fieldOps.json` & `id/fieldOps.json` (`pnpm audit:i18n` PASS).
- [ ] 0 warna hardcoded (`bg-zinc-*`, `text-white`, hex) — gunakan token semantik Monochrome Enterprise & `@k2net/ui` (`size="sm"` / `size="xs"`).
- [ ] 0 mock/hardcode logika bisnis pada jalur produksi; unit test Vitest/JUnit/Go test mencakup edge-case keamanan (Mock GPS, Revoke, SHA-256 mismatch, PKCE, Strict Project Isolation).
- [ ] Build APK/AAB/IPA hanya berjalan di GitHub Actions CI/CD — **dilarang menjalankan heavy native/Docker build di server produksi**.
