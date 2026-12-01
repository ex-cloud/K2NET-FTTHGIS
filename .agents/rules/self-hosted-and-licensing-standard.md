# Dual-Mode Hybrid Cloud + Self-Hosted & Ed25519 Licensing Standard

> **TINGKAT KEPATUHAN**: **MANDATORY / ALWAYS-ON**  
> **Rujukan Arsitektur**: [`RFC-002`](../../docs/sop_sdlc/rfc/RFC-002-arsitektur-hybrid-cloud-self-hosted-dan-unified-setup-wizard.md) · [`ADR-0034`](../../docs/sop_sdlc/adr/0034-arsitektur-dual-mode-deployment-self-hosted-ed25519-licensing-dan-runtime-config.md) · [`ADR-0035`](../../docs/sop_sdlc/adr/0035-unified-interactive-setup-wizard-bootstrap-ip-mode-dan-self-hosted-acme-ssl.md)  
> **Inisiator**: Antigravity AI — **Agent Editor 2** (`2026-12-01`)

Dokumen ini mendefinisikan guardrails wajib bagi seluruh pengembang dan AI Agent agar setiap fitur baru tetap kompatibel 100% dengan kedua mode deployment K2NET FTTH GIS (**`CLOUD_SAAS`** dan **`SELF_HOSTED`**) dari satu basis kode tunggal.

---

## 1. Aturan Zero-Hardcode Domain & Runtime Config Injection

1. **Dilarang Hardcode `kdua.net` di Kode Bisnis**:
   - Dilarang menulis literal `"kdua.net"`, `"auth-gis.kdua.net"`, atau `"system-gis.kdua.net"` di dalam service Java, Go Gateway, maupun frontend `apps/studio-tenant`.
   - Selalu baca dari konfigurasi terparameterisasi (`app.platform.base-domain`, `keycloak.server-url`, `app.licensing.authority-url`, `window.__K2NET_RUNTIME__`, atau `GET /api/v1/public/bootstrap`).
2. **Larangan Build-Time Env untuk URL/Auth di `studio-tenant`**:
   - Image Docker `frontend-tenant` wajib bersifat **build-once, run-anywhere** (SemVer immutable).
   - Variabel runtime (`apiBaseUrl`, `keycloakRealm`, `deploymentMode`, `turnstileEnabled`) wajib dibaca dari `/runtime-config.js` / `/api/v1/public/bootstrap`, **bukan** dari `import.meta.env.VITE_*` yang tertanam saat build.
3. **Isolasi Host Pusat (Zero Exposure of Control Plane)**:
   - Server Self-Hosted hanya boleh menghubungi subdomain publik terpisah `K2NET_INSTALLER_BASE_URL` (default `https://get.kdua.net`) dan `K2NET_LICENSE_AUTHORITY_URL` (default `https://license.kdua.net`). Dilarang mengarahkan installer/heartbeat ke `system-gis.kdua.net`.

---

## 2. Isolasi Control Plane & Zero-Source-Code pada Mode `SELF_HOSTED`

1. **Larangan Bundling `studio-admin` & `ftth-realm`**:
   - Paket distribusi `deploy/self-hosted/` dilarang menyertakan image `frontend-admin`, konfigurasi realm `ftth-realm`, maupun source code mentah aplikasi.
2. **Hard-Disable Endpoint `SYSTEM` & `PLATFORM`**:
   - Ketika `app.deployment.mode=SELF_HOSTED`, seluruh endpoint `/api/v1/system/**` dan `/api/v1/platform/**` wajib mengembalikan **`404 Not Found`** sebelum dievaluasi controller.
3. **Standarisasi Path Volume Gateway**:
   - Dilarang meng-hardcode path host `/opt/project5/...` atau `/etc/ftth/...` di dalam kode aplikasi Go/Java/Python; gunakan environment variables standar kontainer.

---

## 3. Tata Kelola Lisensi Kriptografi Ed25519 & Kebijakan Offline

1. **Fail-Close Anti-Tampering**:
   - Seluruh hak kuota (`maxOdps`, `maxOlts`, `maxProjects`, `maxCustomers`), modul aktif (`allowedModules`), model lisensi (`SUBSCRIPTION` | `PERPETUAL`), dan `machineFingerprint` pada mode `SELF_HOSTED` wajib diverifikasi secara kriptografis menggunakan **Public Key Ed25519** terhadap `license.sig`.
   - Private Key Ed25519 hanya boleh eksis di Server Pusat Authority dan haram masuk ke repositori Git maupun image kontainer.
2. **Standar Grace Period & Air-Gapped**:
   - Mode `ONLINE`: **7 hari Normal (`ACTIVE`)** + **7 hari Read-Only Grace (`RESTRICTED_READ_ONLY`)** + **Locked (`SUSPENDED`/`REVOKED`)** saat melewati batas atau menerima sinyal Remote Kill-Switch.
   - Mode `OFFLINE_KEY` (Full Air-Gapped): Validasi 100% lokal tanpa panggilan internet keluar, diperbarui manual melalui upload file `license.sig` terverifikasi Ed25519.
3. **Dual-Model Komersial**:
   - `SUBSCRIPTION`: Masa operasional terikat `valid_until`.
   - `PERPETUAL`: Operasional versi terpasang permanen (`valid_until = NULL`), sementara hak upgrade rilis SemVer baru terikat pada `maintenance_until`.

---

## 4. Keamanan Bootstrap IP Lokal & Unified `/setup-wizard`

1. **Proteksi One-Time Setup Token & Dual-Lock**:
   - Instalasi Self-Hosted baru wajib dapat diakses pertama kali melalui IP Lokal (`http://192.168.x.x`), tetapi rute `/api/v1/setup/**` wajib dilindungi **One-Time Setup Token** (SHA-256 hashed, rate-limit `5x/menit`).
   - Segera setelah `POST /api/v1/setup/complete` berhasil, sistem wajib mengunci `instance_setup_completed = true` dan menulis `setup.lock`; semua akses lanjutan ke `/api/v1/setup/**` wajib dibalas **`410 Gone`**.
2. **HSTS & Cookie Adaptif**:
   - `nginx.conf` hanya boleh memancarkan header `Strict-Transport-Security` pada koneksi HTTPS (`$http_x_forwarded_proto = https`) agar akses awal IP LAN HTTP tidak diblokir browser.
   - Setiap layar yang masih beroperasi di HTTP IP Lokal wajib menyorot pengingat aktivasi Custom Domain + HTTPS ACME untuk mengaktifkan **Browser Geolocation (GPS Teknisi)** dan **WebAuthn Passkey FIDO2**.

---

## 5. Protokol Zero-Collision Multi-Agent (`Agent Editor 1, 2, 3, ...`)

- Sebelum membuat migrasi Flyway, RFC, ADR, port baru, atau Plan Aktif baru, setiap AI Agent **WAJIB** mendaftarkan identitasnya (`Agent Editor N` + `Conversation ID`) dan mengecek reservasi aktif di [`docs/sop_sdlc/specs/registry-alokasi-sumber-daya.md`](../../docs/sop_sdlc/specs/registry-alokasi-sumber-daya.md).
- Dilarang keras mengedit berkas yang sedang dipegang oleh lock aktif Agent Editor lain.
