# FTTH GIS — K2NET Enterprise SaaS Platform Customization Context

Dokumen ini adalah repositori memori persisten dan aturan pengkodean untuk AI Agent pada proyek K2NET FTTH GIS. Aturan ini dimuat otomatis oleh IDE.

---

## 🏗️ Gambaran Arsitektur Utama

> ⚠️ **MIGRASI VITE (Sept 2026)**: `studio-admin` & `studio-tenant` adalah **React 19 + Vite 6 + TanStack Router (CSR SPA)**. Dilarang pola Next.js (SSR, API routes, `loading.tsx`). Satu-satunya Next.js adalah `apps/www` (SSG).

- **Frontend Admin**: Vite 6 CSR SPA — [apps/studio-admin](file:///opt/project5/apps/studio-admin) (port 3001)
- **Frontend Tenant**: Vite 6 CSR SPA — [apps/studio-tenant](file:///opt/project5/apps/studio-tenant) (port 3002)
- **Backend Core**: Spring Boot 3.x — [apps/api](file:///opt/project5/apps/api) (port 9090)
- **14 Go/Python Gateways**: [services/](file:///opt/project5/services/) (ports: 5001–5014)
- **Gateway & Proxy**: Kong (port 8000), Traefik (port 80/443)
- **Identity & DB**: Keycloak 26 (port 8081), PostgreSQL 16 + PostGIS 3.5 + pgRouting 4.0 (`ftth_gis` & `keycloak_db`), MinIO S3 (`:9005`), Redis

---

## 🔒 Otentikasi, Granular PBAC & Super Admin
- **Role Kanonikal**: Super Admin `"super_admin"` lowercase tanpa prefix `role_`.
- **Anotasi Backend**: SYSTEM scope `@PreAuthorize("hasAuthority('system.<modul>.<aksi>')")`; TENANT scope `@PreAuthorize("@tenantSecurity.hasEffectivePermission('<modul>.<aksi>')")`. Dilarang role semu `hasRole('authenticated')`.
- **Scope Isolation**: Super Admin mengelola konfigurasi platform. Akses operasional tenant WAJIB via **Impersonation Engine** (Step-Up MFA, 30 min, dual-identity audit trail).
- **L2 Cache Eviction**: Permission baru didukung Flyway SQL, cache L2 di-refresh startup via `PermissionSeeder.java`.

---

## 🧪 Pre-Deployment Checklist & Larangan Build Server

> 🛑 **ATURAN MUTLAK**: Dilarang keras `docker compose build` di server produksi (risiko OOM crash). Docker build hanya berjalan di GitHub Actions Runner.

| Modul | Perintah Verifikasi Wajib |
|---|---|
| **Frontend Admin & Tenant** | `npx tsc --noEmit` · `pnpm verify:admin` · `pnpm audit:colors` · `pnpm audit:design-system` |
| **Native Mobile App (`apps/mobile-field`)** | `pnpm verify:mobile` · `pnpm verify:mobile:full` (TS, ESLint 0-warn, Vitest, OWASP Manifest, Java/Go Push) |
| **Backend Spring Boot** | `mvn clean test` · `mvn test-compile -q` · `pnpm audit:versioning` |
| **Go & Gateways** | `bash scripts/verify-all.sh gateways` (`go vet ./...` & `go test ./...`) |
| **Infra & Config** | `docker compose config -q` · `kong config parse docker/kong/kong.yml` |

*Alur Deploy*: Push `main` → GitHub Actions compile Docker & push ke `ghcr.io` → SSH runner pull image terbaru (`docker compose up -d --no-build`). Jika SSH mati, jalankan `bash scripts/deploy.sh production frontend-admin` dari server setelah login `ghcr.io`.

---

## 🌐 Aturan Jaringan & Docker IP
1. **Dilarang Hardcode IP Internal (`172.18.0.x`)**: Wajib hostname (`http://backend:9090`, `http://ftth-postgres:5432`, `http://ftth-poller:5010`).
2. **CIDR Subnet**: Whitelist Kong wajib format CIDR `172.18.0.0/16`.
3. **Tailscale IP**: `100.110.205.109:9005` khusus untuk akses MinIO S3 backup offsite.

---

## 📋 8 Aturan Inti (Core Always-On Rules — `.agents/rules/`)

Aturan deklaratif inti (*guardrails*) yang selalu dimuat otomatis:
1. [rules/frontend.md](file:///opt/project5/.agents/rules/frontend.md): Vite 6 CSR SPA, Page Guards PBAC, Form Zod, paritas `@k2net/i18n`, ukuran kontrol `size="sm"`/`size="xs"`.
2. [rules/styles.md](file:///opt/project5/.agents/rules/styles.md): Token warna monokrom semantik, dark/light theme, anti-hardcode `zinc-*`/`text-white`, Shell `@k2net/ui`.
3. [rules/backend.md](file:///opt/project5/.agents/rules/backend.md): Spring Security `@PreAuthorize`, Hibernate PostGIS (`SRID 4326`), Envers `@Audited` (`_aud`), snake_case DB mapping.
4. [rules/multi-tenant-permission-security-standard.md](file:///opt/project5/.agents/rules/multi-tenant-permission-security-standard.md): Standar hukum arsitektural otorisasi PBAC, Scope Air-Gap mutlak (0 kebocoran SYSTEM ke TENANT), algoritma presisi Seeder, SecurityConfig double-defense, dan larangan halusinasi AI.
5. [rules/microservices.md](file:///opt/project5/.agents/rules/microservices.md): Port map internal, header `X-Tenant-ID` & `X-Gateway-Token`, kompilasi `services/go.work`, non-blocking `auditclient`.
6. [rules/infrastructure.md](file:///opt/project5/.agents/rules/infrastructure.md): Routing Kong/Traefik, SSL termination, larangan hardcode IP `172.18.0.x`, MinIO Tailscale.
7. [rules/versioning-and-patching-standard.md](file:///opt/project5/.agents/rules/versioning-and-patching-standard.md): Rute `/api/v[0-9]+/`, Flyway sekuensial anti-downtime (`V1..VN`), SemVer.
8. [rules/sdlc-documentation-standard.md](file:///opt/project5/.agents/rules/sdlc-documentation-standard.md): Standar hukum urutan dokumentasi 13-Folder SDLC (Hulu -> Tengah -> Hilir), Matriks 4-Skenario Kerja, Cross-Linking Traceability, dan audit otomatis via `pnpm audit:sdlc`.

---

## ⚡ 7 Skills AI Otomatisasi (On-Demand SOP & Playbooks — `.agents/skills/`)

Prosedur langkah-demi-langkah (*Progressive Disclosure*) beserta dokumentasi referensi mendalam (`references/`):
1. [skills/bug-triage-and-plan](file:///opt/project5/.agents/skills/bug-triage-and-plan/SKILL.md): SOP siklus hidup 7-Tahap SDLC di `docs/sop_sdlc/`: tiket bug `docs/sop_sdlc/bug/{pending,active,resolved}`, diskusi `docs/sop_sdlc/discussions/{active,resolved}`, rencana aksi `docs/sop_sdlc/plans/{active,completed}`, **Gerbang Wajib QA/UAT `docs/sop_sdlc/qa/{active,completed}`**, dan laporan akhir `docs/sop_sdlc/reports/`.
2. [skills/new-module-and-pbac](file:///opt/project5/.agents/skills/new-module-and-pbac/SKILL.md): SOP 6-langkah pembuatan modul/endpoint baru, Flyway SQL, registrasi 4-argumen `PermissionSeeder.java`, `@PreAuthorize`, dan `ComprehensiveControllerSecurityCoverageTest`.
3. [skills/marketplace-package-builder](file:///opt/project5/.agents/skills/marketplace-package-builder/SKILL.md): SOP 6-Pilar pembuatan paket add-on Marketplace (`platform_packages`, Envers `_aud`, pemilihan engine polyglot Java/Go/Python/Rust, dan 5 state kartu UI).
4. [skills/polyglot-gateway-service](file:///opt/project5/.agents/skills/polyglot-gateway-service/SKILL.md): SOP pengembangan & observabilitas microservice Go (`services/gateway-*`, port 5001–5014) dan Python (`gateway-ai`), `services/go.work`, Prometheus `/metrics`, dan Kong routing.
5. [skills/ui-component-and-i18n](file:///opt/project5/.agents/skills/ui-component-and-i18n/SKILL.md): SOP pembuatan halaman/komponen React, Arsitektur 2-Lapisan (`PageLayout` + `PageHero`), anatomi kontrol, Knowledge Base AI, dan paritas 100% `@k2net/i18n`.
6. [skills/anti-slop-and-hygiene](file:///opt/project5/.agents/skills/anti-slop-and-hygiene/SKILL.md): SOP Anti-AI-Slop (`knip` dead-code detector + `eslint-plugin-sonarjs` logic smell detector), Quality Gate 5-Pilar (`pnpm verify`), dan pembersihan ghost process/swap server (`scripts/cleanup.sh`).
7. [skills/native-mobile-field-app](file:///opt/project5/.agents/skills/native-mobile-field-app/SKILL.md): SOP pengembangan, keamanan OWASP MASVS-L2, 4 Gerbang Zero-Trust, Native SQLite, Tab Versi & OTA Patch Updater (`GET /api/v1/field/native/version-check`), dan Quality Gate wajib `pnpm verify:mobile` untuk `apps/mobile-field/` (Android & iOS Capacitor 6+).

---

## 🧠 Pembelajaran Masalah Terselesaikan (Knowledge Base)

- **MinIO Connection**: Terikat pada Tailscale IP `100.110.205.109:9005`. Dilarang `localhost:9005`.
- **Zero Hardcoded Strings (`@k2net/i18n`)**: Seluruh teks antarmuka wajib `useTranslation()` terdaftar simultan di `en/*.json` & `id/*.json`.
- **CI Security Gate**: 100% endpoint dilindungi PBAC (`ComprehensiveControllerSecurityCoverageTest`). Dilarang `isAuthenticated()`.
- **Scope Air-Gap & Anti-Leakage (`PermissionSeeder` & `SecurityConfig`)**: Role `TENANT` haram memiliki permission berscope `SYSTEM`. Terdapat tepat **8 Core Locked Baseline Role Templates** (`ADR-0017`: 4 `SYSTEM` di `ftth-realm`: `super_admin`, `account_manager`, `system_auditor`, `system_support`; 4 Core Locked `TENANT` di `k2net-tenants`: `admin`, `noc`, `technician`, `viewer`), ditambah fleksibilitas penuh Super Admin untuk menambah/mengedit/menghapus Global Role Templates (`CUST-*`) secara dinamis di Control Plane dan 6 Quick Role Presets di Tenant Plane. Seeder wajib fail-close 4-argumen (`code, name, module, scope`), perbandingan Set code equality (`currentCodes.equals(targetCodes)`), dan ingress `SecurityConfig.java` double-defense memblokir seluruh prefix berscope `SYSTEM` (`platform.*`, `support.*`, `catalog.*`, `licensing.*`, `billing.subscriptions.*`, `billing.invoices.*`, `billing.read`, `orgs.*`) dari token non-platform realm.
- **Social Login vs Enterprise SSO & Invite-First Standard (November 2026 / ADR-0015)**: Social login (Google & GitHub) murni berfungsi sebagai *Verified Email Authentication Bridge* (Pola Cloudflare/Supabase) dan terbuka untuk **SELURUH PAKET** (`FREE`/`STARTER`/`PRO`/`ENTERPRISE`) via switch `allow_social_login` di `/settings/security` (`tenant_security_policies`). Sebaliknya, Enterprise Corporate SSO (SAML 2.0, Okta, Microsoft Entra ID, Domain-Based HRD, Enforce SSO, JIT Auto-Provisioning) **HANYA TERSEDIA UNTUK PAKET ENTERPRISE** di `/settings/sso` (`org.sso.manage`). Di pintu gerbang utama (`sso-exchange`), berlaku **Invite-First Multi-Tenant Governance mutlak**: pengguna Google/GitHub yang bukan anggota `organization_members` langsung ditolak `403 TENANT_ACCESS_DENIED` dan Keycloak flow `social-invite-first broker login` (`Create User = DISABLED`) mencegah lahirnya akun orphan.
- **Multi-Plane Domain & Shared Error Pages Standard**: Control Plane (`https://system-gis.kdua.net`) menggunakan rute login `/auth/console/login` (rute `/login` merender 404 `<NotFoundError />`). Workspace operasional internal K2NET berjalan di `https://ops.kdua.net` (`is_platform_root = true`, `k2net-tenants` realm; dilarang hardcode slug `"default"`). Subdomain tenant liar merender 404 `<TenantDomainError />`. Seluruh layar error (`403`, `404`, `419`, `500/502`, `503`) terpusat di `@k2net/ui`.
- **Larangan Halusinasi & Konfirmasi Improvisasi**: AI Agent DILARANG KERAS berhalusinasi atau keluar dari konteks monorepo K2NET. Segala bentuk ide perbaikan di luar tugas aktif atau improvisasi arsitektural WAJIB dikonfirmasikan terlebih dahulu ke pengguna sebelum dieksekusi.
- **Urutan Baku 7-Tahap SDLC, Ruang Kerja `docs/sop_sdlc/` & Mandatory QA/UAT Gate ([`.agents/rules/sdlc-documentation-standard.md`](file:///opt/project5/.agents/rules/sdlc-documentation-standard.md), `.agents/skills/bug-triage-and-plan` & `docs/sop_sdlc/plans/SOP-KOLABORASI-MULTI-AGENT.md`)**: Seluruh 12 folder dokumen SDLC terpusat di dalam `/opt/project5/docs/sop_sdlc/` (terpisah dari arsip lama). Setiap kali ditemukan bug baru, perubahan kebijakan, atau fitur baru, AI Agent **WAJIB mengikuti urutan 7 tahap pembuatan dokumen berikut secara otomatis tanpa perlu diingatkan** (diverifikasi via `pnpm audit:sdlc`):
  1. **Tiket Temuan Bug (`docs/sop_sdlc/bug/active/YYYY-MM-DD-<slug>.md`)** atau **Proposal RFC (`docs/sop_sdlc/rfc/NNNN-<slug>.md`)**: Catat gejala, bukti/log replikasi, dan Root Cause Analysis (RCA).
  2. **Dokumen Diskusi (`docs/sop_sdlc/discussions/active/YYYY-MM-DD-<slug>.md`)**: Tuliskan analisis audit, opsi solusi, trade-off, dan rekomendasi untuk dimusyawarahkan dengan pengguna & agent lain sebelum menulis kode; pindahkan ke `docs/sop_sdlc/discussions/resolved/` setelah disepakati.
  3. **Keputusan Arsitektur / ADR (`docs/sop_sdlc/adr/NNNN-<slug>.md` + `docs/sop_sdlc/adr/README.md`)**: Wajib dibuat (dan diverifikasi via `pnpm audit:adr`) apabila keputusan menyentuh arsitektur, keamanan, PBAC/RBAC, multi-tenant, skema data, atau batas domain.
  4. **Rencana Aksi Aktif (`docs/sop_sdlc/plans/active/YYYY-MM-DD-<slug>.md`)**: Susun checklist bertahap dan perbarui aturan turunan di `.agents/rules/` bila relevan.
  5. **Eksekusi Kode, Quality Gate Lokal 100% (`0 Error, 0 Warning`), Commit, Push & Deploy CI/CD**: Jalankan `pnpm lint` (`--max-warnings 0`), `typecheck`, `pnpm audit:i18n`, `pnpm audit:colors`, `pnpm audit:design-system`, `pnpm audit:versioning`, `pnpm audit:adr`, `pnpm audit:security`, dan `mvn test`, lalu commit, push, dan deploy container live.
  6. **🛑 GERBANG WAJIB QA & USER UAT (`docs/sop_sdlc/qa/active/YYYY-MM-DD-<slug>.md`) [MANDATORY HOLD GATE]**: Setelah CI/CD selesai, AI Agent **DILARANG KERAS** langsung membuat `reports/` atau memindahkan plan ke `completed/`! Agent wajib membuat lembar pengujian di `docs/sop_sdlc/qa/active/YYYY-MM-DD-<slug>.md` (berisi hasil Unit Test/QG + probe DB/API live + skenario uji UI/UX `TC-01..TC-N`), mengubah status plan ke `[IN QA & USER UAT VERIFICATION]`, dan menunggu **verifikasi/pengujian langsung oleh pengguna** hingga 100% lulus.
  7. **Laporan Akhir & Pengarsipan (`docs/sop_sdlc/reports/YYYY-MM-DD-<slug>.md`)**: **HANYA SETELAH pengguna menyatakan lulus uji QA/UAT**, pindahkan dokumen QA ke `docs/sop_sdlc/qa/completed/`, terbitkan laporan akhir di `docs/sop_sdlc/reports/`, pindahkan plan ke `docs/sop_sdlc/plans/completed/`, dan pindahkan bug ke `docs/sop_sdlc/bug/resolved/`.
- **Domain-Aware Quality Gate Standard**: AI Agent WAJIB menjalankan perintah QG sesuai domain yang dikerjakan SEBELUM menutup plan aktif. Peta lengkap domain → perintah wajib ada di [`docs/sop_sdlc/qa/quality-gate-checklist.md`](file:///opt/project5/docs/sop_sdlc/qa/quality-gate-checklist.md). `JAVA_HOME` wajib `/usr/lib/jvm/java-21-openjdk` untuk seluruh perintah `mvn`. Go binary wajib `export PATH=$PATH:/usr/local/go/bin`. Dilarang mengumumkan selesai tanpa bukti QG ✅ PASS tercatat di plan dan lembar `qa/`.
- **Ukuran Kontrol Baku**: Toolbar & card footer wajib `size="sm"` (`h-7 px-2.5`, icon `size-3.5`). Tabel data padat wajib `size="xs"` (`h-6 px-2`, icon `size-3`).
- **Standar Universal Enterprise DataTable & Anti-Native Table Loop (`@k2net/ui` / ADR-0020)**: Seluruh pembuatan tabel data baru di `apps/studio-admin`, `apps/studio-tenant`, dan modul lainnya **WAJIB menggunakan `<DataTable<T>>` dari `@k2net/ui`** yang ditenagai oleh `@tanstack/react-table` v8 headless engine. Dilarang keras menulis tag `<table>` native manual atau perulangan baris `.map()` manual biasa. Komponen mendukung `density="compact" | "comfortable"`, `DataTableColumnHeader` interaktif, `DataTablePagination` (`size="xs"`), skeleton shimmer loading otomatis saat `isLoading={true}`, zero hardcoded colors (monokrom semantik), dan paritas i18n 100%. Audit kepatuhan tabel dijalankan melalui `pnpm audit:tables` (`scripts/audit-tables.sh`). Panduan lengkap di [.agents/skills/ui-component-and-i18n/references/datatable-standard.md](file:///opt/project5/.agents/skills/ui-component-and-i18n/references/datatable-standard.md) dan `docs/sop_sdlc/ui-ux/05-universal-enterprise-datatable-standard.md`.
- **Shared Layout Shell**: Sub-sidebar wajib `<SecondarySidebarHeader />` (`h-12 py-2 px-4`). Kanvas wajib `<PageLayout>` + `<PageHero>`.
- **Pre-Flight SDLC Verification & Git Security Standard**: Setiap kali AI Agent memulai sesi atau giliran kerja baru, AI Agent WAJIB menjalankan `bash scripts/preflight-check.sh` untuk memverifikasi 4 hal: (1) Git working tree bersih (0 uncommitted/staged), (2) Branch lokal tersinkronisasi penuh dengan remote GitHub (`origin/main`), (3) Status pipeline CI/CD GitHub Actions & GHCR deployment, dan (4) Kesehatan 24 Core Services Docker live. Folder sensitif (`scripts/`, `keycloak-themes/`, `docs/`, `backups/`, `knowledge-base/`, `.env*`) DILARANG KERAS masuk ke GitHub publik (`ex-cloud/K2NET-FTTHGIS`); jika terlanjur terlacak, hapus dengan `git rm -r --cached <folder>`. Panduan lengkap di [.agents/rules/git-workflow-and-cicd-standard.md](file:///opt/project5/.agents/rules/git-workflow-and-cicd-standard.md) dan [docs/sop_sdlc/plans/SOP-KOLABORASI-MULTI-AGENT.md](file:///opt/project5/docs/sop_sdlc/plans/SOP-KOLABORASI-MULTI-AGENT.md).
- **Staged Booting & Graceful Shutdown Standard**: Seluruh 33 kontainer wajib menggunakan `restart: no` di compose file untuk mencegah server hang/freeze akibat lonjakan serentak di detik ke-0 saat reboot host. Startup dan shutdown diatur oleh Systemd (`ftth-staged-boot.service`) melalui 5 gelombang prioritas (Wave 1 DB/Storage -> Wave 2 Proxy/IAM -> Wave 3 Spring Boot Backend -> Wave 4 Frontend/Gateways -> Wave 5 Observability). Perintah operasional baku:
  - Cek status gelombang: `bash /opt/project5/scripts/staged-startup.sh status` (atau `pnpm services:status`)
  - Stop aman berurutan: `bash /opt/project5/scripts/staged-startup.sh stop` (atau `pnpm services:stop`)
  - Start bertahap: `bash /opt/project5/scripts/staged-startup.sh start` (atau `pnpm services:start`)
  - Restart menyeluruh: `bash /opt/project5/scripts/staged-startup.sh restart` (atau `pnpm services:restart`)

