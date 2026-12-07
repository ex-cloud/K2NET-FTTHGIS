# React 19 + Vite 6 + TanStack Router CSR SPA Coding Rules (Split Architecture)

Halaman ini mendefinisikan aturan dan pola wajib untuk pengembangan frontend React 19 + Vite 6 + TanStack Router (CSR SPA) pada kedua portal yang telah dipisah:
1. **System Admin Portal (`apps/studio-admin`, `https://system-gis.kdua.net`)** — Portal Control Plane pengelola sistem utama (`SYSTEM` scope roles: `super_admin`, `account_manager`, `system_auditor`, `system_support`). Rute login khusus: `/auth/console/login` (akses langsung ke `/login` merender `<NotFoundError />` 404 anti-enumeration).
2. **Tenant Portal (`apps/studio-tenant`, `https://<slug>.kdua.net`, termasuk `https://ops.kdua.net`)** — Portal operasional FTTH untuk tenant/organisasi (`TENANT` scope core locked roles: `admin`, `noc`, `technician`, `viewer`, ditambah dynamic global templates `CUST-*` dan custom role lokal tenant). Subdomain yang tidak terdaftar di database merender `<TenantDomainError />` 404 (form login dikunci penuh).

---

## 🛡️ 1. Page Guards & Permission Checks (PBAC UI Standard)

Setiap halaman baru di `apps/studio-admin` maupun `apps/studio-tenant` **wajib** dilindungi oleh Page Guard pembungkus atau `<PermissionGuard>` dari `src/hooks/use-permissions.tsx` sebelum merender komponen apa pun untuk menegakkan PBAC (Permission-Based Access Control).

### A. Rute System Admin (`apps/studio-admin`)
Rute pada admin portal dikonfigurasi secara langsung (tanpa prefix `/system` karena dipetakan langsung oleh subdomain):
* **`/overview` dan `/health`**:
  Gunakan `SystemOverviewWrapper` (`permission="system.observability.view"`).
* **`/gateways/...`**:
  Gunakan `GatewayPageWrapper` (`permission="system.gateway.view"`).
* **`/users` & `/users/roles`**:
  Gunakan `UsersPageWrapper` (`permission="system.users.view"` atau `"system.roles.view"`).
* **`/security/...`**:
  Gunakan `SystemSecurityWrapper` (`permission="system.security.view"`).
* **Navigasi Dinamis Sidebar**: Seluruh item navigasi di `src/config/system-sidebar-navigation.ts` wajib menyertakan properti `permission: "system.<module>.view"`.
* **Proteksi Tombol Aksi**: Seluruh tombol mutasi data (Create/Edit/Delete/Sync/Revoke) wajib dibungkus `<PermissionGuard permission="system.<module>.manage">`.
* **Standardisasi Super Admin**: Pengecekan God-Mode hanya menggunakan `isSuperAdmin` tunggal (bukan varian string `ROLE_SUPER_ADMIN`).

### B. Rute Tenant (`apps/studio-tenant`)
Rute pada tenant portal dipetakan di bawah scope organisasi dan proyek:
* **`/dashboard` dan `/team`**:
  Gunakan `OrganizationPageWrapper`.
* **`/project/[projectId]/core/...`**:
  Gunakan `ProjectPageWrapper` bersama `InfrastructurePageWrapper` / `InventoryPageWrapper` sesuai dengan data yang diakses.
* **`/settings/...`**:
  Gunakan `SettingsPageWrapper`.

---

## 📦 2. Kebijakan Monorepo & Shared UI Component (`@k2net/ui`)

* **Larangan Duplikasi Primitif**: Seluruh komponen primitif UI (seperti `Button`, `Input`, `Dialog`, `Skeleton`, `DropdownMenu`) **wajib** diimpor dari paket `@k2net/ui`. Dilarang menyalin komponen UI Shadcn baru secara lokal ke dalam direktori `components/ui/` di masing-masing aplikasi.
* **Standar Shell Layout Terpusat (`@k2net/ui`)**:
  * **Header Sub-Sidebar**: Wajib menggunakan `<SecondarySidebarHeader title="..." onCollapse={...} />` dari `@k2net/ui` (skala baku `h-12 py-2 px-4 border-b border-border/40 min-w-[240px]`). Dilarang keras hardcode padding manual seperti `py-5`, `py-6`, atau `py-8`.
  * **Header Halaman (Breadcrumbs + Actions)**: Wajib menggunakan `<PageHeader breadcrumbs={[...]} actions={...} />` dari `@k2net/ui` untuk konsistensi breadcrumbs dan tombol aksi di seluruh portal.
  * **Tab Halaman Linear**: Gunakan `<PageHeaderTabs tabs={[...]} activeTab={...} onTabChange={...} />`.
  * **Body Konten Halaman**: Gunakan `<PageContentShell maxWidth="7xl">` untuk padding responsif standar (`p-6 md:p-8`).
  * **Kartu Metrik / KPI**: Wajib gunakan `<EnterpriseKpiGrid>` + `<RichKpiCard />` (`ADR-0019`) atau `<Card glowingEffect>`. **DILARANG keras** menggunakan legacy `<MetricCard variant="groove" />` (sudah dihapus permanen dari `@k2net/ui`).
  * **Komponen Halaman Error Terpusat (`@k2net/ui`)**: Seluruh layar status error di `studio-admin` dan `studio-tenant` wajib mengimpor komponen shared dari `@k2net/ui` (dilarang membuat halaman error lokal duplikat):
    * `404 Route Not Found`: `<NotFoundError />`
    * `404 Unregistered Tenant Subdomain`: `<TenantDomainError />`
    * `403 Access Denied / Insufficient Permission`: `<ForbiddenError />`
    * `419 Session Expired / Concurrent Device Login`: `<SessionExpiredError />`
    * `500 / 502 Server or Bad Gateway Error`: `<ServerError />`
    * `503 System Maintenance`: `<MaintenanceMode />`
* **Siklus Modifikasi Komponen**: Jika komponen primitif/layout perlu disesuaikan, modifikasi harus dilakukan langsung di `packages/ui/src/components/...` kemudian diverifikasi dengan `bash packages/ui/scripts/audit-design-system.sh all`.
* **Pemetaan Impor**: Selalu gunakan path `@k2net/ui` alih-alih import path lokal relative (`../../ui`) untuk menjaga integritas bundler Vite/CSR.

---

## 📋 3. Validasi Form & Zod

Semua form input konfigurasi wajib menggunakan **Zod** untuk validasi skema sebelum melakukan mutation atau API calls.
* Gunakan validasi **parsial** jika hanya menyimpan field yang diubah user (`schema.partial()`).
* Kembalikan pesan error berbahasa Indonesia yang jelas melalui `toast.error()` jika validasi gagal.
* Jangan biarkan input kosong atau format tidak valid lolos ke backend.

### Skema Validasi Standard
* **Database URL**:
  ```typescript
  z.string().url("Format URL database tidak valid").startsWith("postgres://", "Database harus berupa URL PostgreSQL (postgres://)")
  ```
* **Redis Address**:
  ```typescript
  z.string().regex(/^[^:]+:\d+$/, "Format Redis Address harus host:port")
  ```
* **Port**:
  ```typescript
  z.coerce.number().int().min(1).max(65535, "Port harus antara 1-65535")
  ```

---

## 🎨 4. Estetika UI & Styling (Dynamic Brand Aware)

Aplikasi studio FTTH GIS menggunakan tema **dynamic brand-aware** bernuansa premium:
* Gunakan background dinamis (`bg-background` dan `bg-card`).
* Gunakan border tipis semi-transparan (`border-border`).
* **Larangan Emerald Hardcoded**: Dilarang keras menuliskan warna secara statis seperti `bg-emerald-500` / `text-emerald-500` untuk aksen brand. Gunakan **`bg-primary`** / **`text-primary`** agar aksen berubah menjadi biru langit secara dinamis saat menggunakan tema **Version 2 (Blue/Sky)**.
* Gunakan warna biru langit/sky (`text-sky-400`) hanya untuk data grafik/line charts non-brand.
* Elemen interaktif harus memiliki micro-animations (hover transitions, pulsing dot indicator `animate-pulse` menggunakan `var(--primary)` untuk status active).
* Gunakan ikon dari `lucide-react`.

---

## 💬 5. Notifikasi & Toast

* Gunakan `sonner` (`toast.success`, `toast.error`, `toast.info`) untuk feedback operasi.
* Jangan gunakan browser `alert()` atau console error mentah tanpa informasi di UI.

---

## 🔒 6. Isolasi Level Akses: System Plane vs Tenant Plane
 
* **System/Admin Portal (`apps/studio-admin`)**:
  * Hanya boleh berinteraksi dengan API global (misal: `/api/v1/system/...`).
  * Wajib memverifikasi izin sistem menggunakan `<PermissionGuard>` atau `canAccess("system.*")` di frontend dan `@PreAuthorize("hasAuthority('system.*')")` di backend.
  * Melewatkan header `X-Tenant-ID` kosong atau bernilai `system` ke API Gateway Kong.
  
* **Tenant Portal (`apps/studio-tenant`)**:
  * Setiap request API **wajib** menyertakan parameter `orgId` / `projectId` yang valid pada rute.
  * Frontend wajib menyematkan header `X-Tenant-ID: <orgId>` pada setiap API call untuk diverifikasi oleh Kong.
  * Backend memproteksi data dengan `@PreAuthorize("@tenantSecurity.hasEffectivePermission('network.*')")`.
  * Segala transaksi database, cache Redis, dan bucket MinIO di microservices Go wajib di-scope menggunakan ID Tenant yang aktif.

---

## 📐 7. Standardisasi PageLayout: Varian Workspace vs Dashboard

Seluruh halaman baru **wajib** menggunakan komponen `<PageLayout>` dari `@k2net/ui` dengan pemilihan `variant` yang ketat berdasarkan keberadaan navigasi sekunder (*Secondary Sidebar*):

### A. Workspace Variant (`<PageLayout variant="workspace">`) — WAJIB UNTUK HALAMAN SUB-MENU
* **Penggunaan Wajib**: Digunakan untuk **seluruh halaman yang memiliki sub-menu / Secondary Sidebar 240px** (`SYSTEM_SIDEBAR_NAVIGATION`), yaitu rute:
  * `/settings/*` (`/settings/general`, `/settings/gis-spatial`, `/settings/branding`, `/settings/security`, `/settings/audit-logs`, `/settings/smtp-mail`)
  * `/users/*` (`/users`, `/users/roles`, `/users/sessions`)
  * `/security/*` (`/security/roles`, `/security/permissions`, `/security/auth`, `/security/sso`, `/security/audit`, `/security/alerts`, `/security/password-policy`, `/security/compliance`)
  * `/gateways/*` (`/gateways/overview`, `/gateways/notification`, `/gateways/payment`, `/gateways/map`, `/gateways/storage`, dll.)
  * `/observability/*` (apabila menggunakan sub-menu navigasi sekunder)
* **Perilaku Scroll**: Menggunakan `overflow-y-auto` pada kontainer konten dalam agar seluruh konten form/tabel yang panjang **dapat di-scroll vertikal 100% lancar** tanpa terpotong (*clipped*).

### B. Dashboard Variant (`<PageLayout variant="dashboard">`) — WAJIB UNTUK HALAMAN MANDIRI
* **Penggunaan Wajib**: Digunakan **hanya untuk halaman mandiri (standalone)** yang TIDAK memiliki sub-menu / Secondary Sidebar, yaitu rute:
  * `/overview`
  * `/organizations`
  * `/health`
* **Perilaku Scroll**: Menggunakan `overflow-y-auto` pada kanvas utama dengan margin terpusat `max-w-[95rem]` (`.page-layout-container`).

### C. Kebijakan Komponen TracingBeam (Anti-Inkonsistensi Layout)
* **Dilarang Gunakan pada Form Standar**: Komponen `TracingBeam` **dilarang keras** dipasang pada halaman form standar (termasuk seluruh rute `/settings/*`).
* **Penggunaan Terbatas**: `TracingBeam` hanya digunakan khusus untuk halaman dokumentasi bertingkat panjang, log audit timeline, atau wizard pendaftaran multi-step agar estetika antarmuka tetap bersih dan konsisten dengan rute workspace lainnya.

---

## 📊 8. Standardisasi Global Log Explorer & Audit Grouping

Setiap kali melakukan pembaruan atau penambahan visualisasi pada Global Log Explorer (`apps/studio-admin/src/app/(dashboard)/logs/page.tsx`):
* **Klasifikasi Log (`LOG_GROUPS`)**: Seluruh tipe log baru wajib dikelompokkan secara visual menggunakan model `LOG_GROUPS` yang membaginya menjadi 4 kategori:
  - `CORE`: Infrastruktur utama, otentikasi (Keycloak), routing API (Kong). Warna: Violet (`text-violet-400`).
  - `OPERATIONS`: Alur proses bisnis (pembayaran, scheduler, storage, user management). Warna: Sky (`text-sky-400`).
  - `NETWORK`: Perangkat keras jaringan dan pemetaan (OLT, ONT provisioning, poller). Warna: Emerald (`text-emerald-400`).
  - `MESSAGING`: Komunikasi eksternal (WhatsApp, SMS, Email). Warna: Amber (`text-amber-400`).
* **Multi-Tenancy Isolation**:
  - Halaman log wajib menyediakan input filter `tenantSlug` (hanya aktif untuk Super Admin). Filter ini secara default kosong (menampilkan seluruh tenant) dan dapat difilter secara spesifik per tenant.
  - Untuk non-Super Admin, filter `tenantSlug` diset otomatis ke tenant pengguna dan input filter disembunyikan.
* **Informasi Tambahan Detail Drawer**:
  - Detail drawer log wajib menampilkan parameter `tenantSlug`, `serviceSource` (container asal), dan `logGroup` secara rapi dan terformat.


---

## 📚 Aturan Lanjutan Frontend (Seksi 9–17)

Untuk standar lanjutan pengembangan frontend, silakan merujuk ke dokumentasi terpisah di **[.agents/skills/ui-component-and-i18n/references/frontend-advanced.md](file:///opt/project5/.agents/skills/ui-component-and-i18n/references/frontend-advanced.md)** dan panduan tabel di **[.agents/skills/ui-component-and-i18n/references/datatable-standard.md](file:///opt/project5/.agents/skills/ui-component-and-i18n/references/datatable-standard.md)**:
- **Seksi 9**: Standardisasi Modul Task Management & Linear App Mental Model
- **Seksi 10**: Standar Desain Responsif Multi-Perangkat (Mobile, Tablet, Desktop, Ultra-Wide)
- **Seksi 11**: Standar Wajib Tooltip Global (`<ActionTooltip />` Linear-Style Pattern)
- **Seksi 12**: Standar Wajib Right-Click Context Menu Global (`<UniversalContextMenu />`)
- **Seksi 13**: Standar Wajib KPI Cards & Efek Glow Interaktif (`GlowingEffect`)
- **Seksi 14**: Arsitektur Visualisasi 3D (`Three.js`) & Pemisahan Animasi DOM (`Framer Motion`)
- **Seksi 15**: Standar Baku Internasionalisasi & Anti-Hardcoded Strings (`@k2net/i18n`)
- **Seksi 16**: Standar Anatomi Ukuran Kontrol UI & Skala Densitas Baku (`size="sm"`, `size="xs"`, dsb.)
- **Seksi 17**: Standar Wajib Universal Enterprise DataTable Berbasis TanStack Table v8 (`@k2net/ui` / ADR-0020)

---

## 📊 17. Standar Wajib Universal Enterprise DataTable Berbasis TanStack Table v8 (`@k2net/ui` / ADR-0020)

Seluruh pembuatan dan pembaruan tabel data di `apps/studio-admin`, `apps/studio-tenant`, dan paket komponen `@k2net/ui` **WAJIB** menggunakan komponen headless terpusat `<DataTable<T>>` dari `@k2net/ui`.

### A. Larangan Keras (Non-Negotiables P0)
1. **Dilarang Menulis Tag `<table>` Native**: Dilarang keras menuliskan tag `<table>`, `<thead>`, `<tbody>`, `<tr>`, `<th>`, `<td>` manual dengan looping `.map()` langsung di level halaman/view.
2. **Dilarang Duplikasi Logika Headless**: Seluruh kemampuan sorting, paginasi, filter visibilitas kolom, selection baris, dan penanganan status kosong (empty state) wajib didelegasikan ke `<DataTable<T>>`.
3. **Standar Ukuran Tombol Baris**: Seluruh tombol aksi dalam baris tabel data padat (*Data Table Row Actions*) WAJIB menggunakan `size="xs"` (`h-6 px-2 text-[11px]`, ikon `size-3`) atau `size="icon-xs"` (`h-6 w-6`). Dilarang menggunakan tombol bulky `size="sm"` atau `size="default"` di dalam baris tabel.

### B. Pola Pemanggilan Baku (Copy-Pasteable Boilerplate)
```typescript
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";

export interface ItemData {
  id: string;
  name: string;
  status: "ACTIVE" | "MAINTENANCE" | "DISABLED";
  updatedAt: string;
}

export function ItemDirectoryTable({
  items,
  isLoading,
  onInspect,
}: {
  items: ItemData[];
  isLoading?: boolean;
  onInspect: (item: ItemData) => void;
}) {
  const { t } = useTranslation();

  const columns: ColumnDef<ItemData>[] = [
    {
      accessorKey: "name",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("common.name")} />
      ),
      cell: ({ row }) => (
        <span className="font-medium text-foreground">{row.original.name}</span>
      ),
    },
    {
      accessorKey: "status",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("common.status")} />
      ),
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      id: "actions",
      header: () => <div className="text-right">{t("common.actions")}</div>,
      cell: ({ row }) => (
        <div className="flex justify-end gap-1">
          <Button
            size="xs"
            variant="ghost"
            onClick={(e) => {
              e.stopPropagation();
              onInspect(row.original);
            }}
          >
            {t("common.inspect")}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <DataTable
      columns={columns}
      data={items}
      isLoading={isLoading}
      density="compact"
      onRowClick={(item) => onInspect(item)}
      emptyState={{
        title: t("items.emptyTitle"),
        description: t("items.emptyDesc"),
      }}
    />
  );
}
```

### C. Fitur Headless Bawaan `<DataTable<T>>`
* **Density Mode**: Mendukung prop `density="compact"` (tabel padat enterprise, padding `py-2 px-3`) dan `density="comfortable"` (padding `py-3.5 px-4`).
* **Automated Shimmer Skeleton**: Saat `isLoading={true}`, otomatis merender skeleton baris shimmer sesuai jumlah kolom dan density tanpa perlu menulis boilerplate manual.
* **Declarative Empty State**: Menerima objek `emptyState={{ title, description, action }}` terpusat.
* **Zero Hardcoded Colors**: Menggunakan token semantik monokrom (`bg-card`, `border-border/80`, `text-foreground`, `text-muted-foreground`).
* **Audit Otomatis**: Kepatuhan diverifikasi melalui `pnpm audit:tables` (`scripts/audit-tables.sh`).

---

## 🧩 18. Standar Enterprise Command Center Shell, Toolbar, Multi-View Switcher & Hukum Anti-Duplikasi (`ADR-0019` + `ADR-0037`)

Seluruh halaman koleksi, direktori, dan tabel bisnis (Kategori A & B) di `apps/studio-admin` dan `apps/studio-tenant` **WAJIB** menggunakan komposisi 3-lapisan resmi dari `@k2net/ui` tanpa duplikasi komponen:

### A. Hukum Anti-Duplikasi Komponen Shared (Non-Negotiable P0)
1. **WAJIB Periksa Katalog `@k2net/ui` Terlebih Dahulu**: Sebelum membuat komponen layout, shell, toolbar, switcher, atau hook UI baru di `packages/ui`, `apps/studio-admin`, atau `apps/studio-tenant`, wajib memeriksa `packages/ui/src/index.ts`.
2. **DILARANG Membuat Komponen Duplikat dengan Nama Berbeda**:
   * **DILARANG** membuat `<CollectionShell />`, `<DirectoryShell />`, atau wrapper `border bg-card/10 rounded-xl` inline manual — wajib gunakan **`<EnterpriseCommandCenterShell />`** (dengan `compactView`) atau **`<EnterpriseDataShell />`** (`ADR-0019`).
   * **WAJIB `<EnterpriseKpiGrid />` + `<RichKpiCard />` untuk Seluruh KPI Strip**: Seluruh strip KPI di dalam `<EnterpriseCommandCenterShell />` maupun halaman dashboard WAJIB memakai `<EnterpriseKpiGrid>` + `<RichKpiCard />` (`ADR-0019`). Komponen legacy `<MetricCard variant="groove" />` telah **dihapus permanen** dari `@k2net/ui` dan diblokir otomatis oleh `pnpm audit:shell`.
   * **DILARANG** membuat `<CollectionToolbar />` atau filter bar ad-hoc (`h-8`) terpisah — wajib gunakan **`<EnterpriseToolbar />`** (`h-7` / `size="sm"`, ikon `size-3.5`).
   * **DILARANG** menulis tombol segmented switcher manual yang rawan ikon terbalik — wajib gunakan **`<ViewModeSwitcher />`** (ikon terkunci: `table`→`Table2`, `card`/`grid`→`LayoutGrid`, `list`→`List`, `kanban`→`Kanban`, `timeline`→`GanttChart`) dan hook **`useViewMode()`**.
3. **Batas `<PageLayout>` vs `<EnterpriseCommandCenterShell>`**:
   * Gunakan **`<EnterpriseCommandCenterShell>`** untuk halaman koleksi dengan KPI Cards + Toolbar + DataTable/CardGrid agar Header & KPI Cards tetap diam di atas (*fixed/collapsible*) dan tidak ikut tergulung bersama tabel.
   * Pertahankan **`<PageLayout>`** hanya untuk halaman Kategori C (Exempt): Form Settings, Dashboard Analitik, Etalase Pricing/Marketplace, dan Detail Page.

### B. Integritas Data Real, Anti-Hardcode Logic & Anti-Dead-Code
1. **Zero Hardcoded Business Logic**: Setiap angka KPI, status layanan, badge, filter, dan aksi mutasi wajib bersumber dari data API live (Spring Boot / Go / Python Gateways) dan evaluasi PBAC (`canAccess`). Dilarang keras memalsukan logika bisnis dengan teks statis.
2. **Zero Hardcoded Strings**: Seluruh label, placeholder, tooltip, dan pesan read-only di toolbar wajib menggunakan `useTranslation()` (`@k2net/i18n`, paritas 100% EN/ID).
3. **Zero Dead / Unmounted Routes**: Setiap file `page.tsx` di `apps/studio-admin/src/app/(dashboard)/` yang dialihkan via `<Navigate>` di `router.tsx` wajib dicatat di ledger [`docs/sop_sdlc/ui-ux/06-enterprise-toolbar-and-multi-view-standard.md`](../../docs/sop_sdlc/ui-ux/06-enterprise-toolbar-and-multi-view-standard.md) dan dihapus bersih setelah diverifikasi 0 referensi.
4. **Audit Otomatis**: Kepatuhan diverifikasi otomatis via `pnpm audit:shell` (`scripts/audit-ui-shell-and-toolbar.sh`).
