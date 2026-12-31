import { describe, it, expect, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  buildFieldScopeKey,
  calculateScaledDimensions,
  clearAllFieldOpsStorage,
  computeHaversineMeters,
  computeNextBackoffMs,
  findLatestOfflinePackForTenant,
  flushFieldOutbox,
  formatPhotoWatermarkLines,
  getOfflinePack,
  getPendingPhoto,
  getSyncMeta,
  listOutboxMutations,
  queueFieldMutation,
  saveOfflinePack,
  type FieldOfflinePackDto,
  type FieldSyncAdapters,
} from "../field-ops";

const samplePack = (slug: string): FieldOfflinePackDto => ({
  organizationId: "11111111-1111-1111-1111-111111111111",
  organizationSlug: slug,
  organizationName: `ISP ${slug.toUpperCase()}`,
  selectedProjectId: "22222222-2222-2222-2222-222222222222",
  generatedAt: "2026-12-29T12:00:00Z",
  geofenceWarningMeters: 250,
  projects: [
    {
      id: "22222222-2222-2222-2222-222222222222",
      name: "Project Bandung Utara",
      code: "BDG-U",
      status: "ACTIVE",
    },
  ],
  tasks: [],
  odps: [],
  onts: [],
});

describe("Field Ops Scoped Storage & Outbox Sync Engine (ADR-0046)", () => {
  beforeEach(async () => {
    await clearAllFieldOpsStorage();
  });

  it("builds strict tenant::actor scope keys and wipes all data on sign-out purge", async () => {
    expect(() => buildFieldScopeKey("", "tech-1")).toThrow();
    expect(() => buildFieldScopeKey("ops", "   ")).toThrow();

    const scopeA = buildFieldScopeKey("ISP-Alpha", "Tech-01");
    const scopeB = buildFieldScopeKey("isp-beta", "tech-01");
    expect(scopeA).toBe("isp-alpha::tech-01");
    expect(scopeB).toBe("isp-beta::tech-01");

    await saveOfflinePack(scopeA, samplePack("isp-alpha"));
    await saveOfflinePack(scopeB, samplePack("isp-beta"));

    expect((await getOfflinePack(scopeA))?.pack.organizationSlug).toBe("isp-alpha");
    expect((await getOfflinePack(scopeB))?.pack.organizationSlug).toBe("isp-beta");

    // Offline cold-reload lookup stays strictly scoped to matching tenantSlug
    const resumedAlpha = await findLatestOfflinePackForTenant("isp-alpha");
    expect(resumedAlpha?.actorId).toBe("tech-01");
    expect(resumedAlpha?.record.pack.organizationSlug).toBe("isp-alpha");
    expect(await findLatestOfflinePackForTenant("isp-unknown")).toBeNull();

    await clearAllFieldOpsStorage();
    expect(await getOfflinePack(scopeA)).toBeNull();
    expect(await getOfflinePack(scopeB)).toBeNull();
    expect(await findLatestOfflinePackForTenant("isp-alpha")).toBeNull();
  });

  it("uploads local photo then syncs batch when online and removes local blob", async () => {
    const scope = buildFieldScopeKey("ops", "tech-uuid-1");
    const fakeBlob = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], {
      type: "image/jpeg",
    });

    const queued = await queueFieldMutation({
      scopeKey: scope,
      mutation: {
        projectId: "22222222-2222-2222-2222-222222222222",
        actionType: "SURVEY_PHOTO",
        latitude: -6.914744,
        longitude: 107.60981,
        surveyCategory: "PHOTO_PIN",
        surveyTitle: "Tiang ODP-01",
      },
      photo: { blob: fakeBlob, fileName: "evidence.jpg", mimeType: "image/jpeg" },
      summaryLabel: "Survey Photo: Tiang ODP-01",
    });

    const uploadPhoto = vi.fn(async () => ({
      photoObjectKey: "tenants/ops/cad-annotations/2222/evidence.jpg",
    }));
    const submitBatch = vi.fn(async (req) => ({
      totalReceived: req.mutations.length,
      appliedCount: 1,
      conflictPreservedCount: 0,
      duplicateCount: 0,
      rejectedCount: 0,
      serverTime: "2026-12-29T12:05:00Z",
      results: [
        {
          clientMutationId: queued.clientMutationId,
          actionType: "SURVEY_PHOTO",
          status: "APPLIED" as const,
          duplicate: false,
          workLogId: "33333333-3333-3333-3333-333333333333",
          targetResourceId: "44444444-4444-4444-4444-444444444444",
          distanceToTargetMeters: 12.4,
          geofenceWarning: false,
          message: "Survey photo pin created",
        },
      ],
    }));

    const offlineAdapters: FieldSyncAdapters = {
      uploadPhoto,
      submitBatch,
      isOnline: () => false,
    };
    expect((await flushFieldOutbox(scope, { adapters: offlineAdapters })).offlineSkipped).toBe(true);
    expect(uploadPhoto).not.toHaveBeenCalled();

    const onlineAdapters: FieldSyncAdapters = {
      uploadPhoto,
      submitBatch,
      isOnline: () => true,
    };
    const result = await flushFieldOutbox(scope, { adapters: onlineAdapters });
    expect(result.applied).toBe(1);
    expect(uploadPhoto).toHaveBeenCalledTimes(1);
    expect(submitBatch.mock.calls[0]?.[0].mutations[0]?.photoObjectKey).toBe(
      "tenants/ops/cad-annotations/2222/evidence.jpg"
    );

    const rows = await listOutboxMutations(scope);
    expect(rows[0]?.syncState).toBe("SYNCED");
    expect(await getPendingPhoto(queued.pendingPhotoId!)).toBeNull();
  });

  it("preserves outbox mutations and flags reauthRequired on 401 session expiration", async () => {
    const scope = buildFieldScopeKey("ops", "tech-uuid-2");
    await queueFieldMutation({
      scopeKey: scope,
      mutation: {
        projectId: "22222222-2222-2222-2222-222222222222",
        actionType: "CHECK_IN",
        latitude: -6.914744,
        longitude: 107.60981,
      },
    });

    const summary = await flushFieldOutbox(scope, {
      adapters: {
        uploadPhoto: vi.fn(),
        submitBatch: vi.fn(async () => {
          throw new Error("HTTP 401 Unauthorized");
        }),
        isOnline: () => true,
      },
    });

    expect(summary.reauthRequired).toBe(true);
    expect((await getSyncMeta(scope)).reauthRequired).toBe(true);
    expect((await listOutboxMutations(scope))[0]?.syncState).toBe("PENDING");
  });

  it("records CONFLICT_PRESERVED transparently when NOC already closed the ticket", async () => {
    const scope = buildFieldScopeKey("ops", "tech-uuid-3");
    const queued = await queueFieldMutation({
      scopeKey: scope,
      mutation: {
        projectId: "22222222-2222-2222-2222-222222222222",
        taskId: "55555555-5555-5555-5555-555555555555",
        actionType: "STATUS_UPDATE",
        targetStatus: "RESOLVED",
        opticalRxDbm: -19.2,
      },
    });

    const summary = await flushFieldOutbox(scope, {
      adapters: {
        uploadPhoto: vi.fn(),
        submitBatch: vi.fn(async () => ({
          totalReceived: 1,
          appliedCount: 0,
          conflictPreservedCount: 1,
          duplicateCount: 0,
          rejectedCount: 0,
          serverTime: "2026-12-29T12:10:00Z",
          results: [
            {
              clientMutationId: queued.clientMutationId,
              actionType: "STATUS_UPDATE",
              status: "CONFLICT_PRESERVED" as const,
              duplicate: false,
              workLogId: "66666666-6666-6666-6666-666666666666",
              targetResourceId: "55555555-5555-5555-5555-555555555555",
              distanceToTargetMeters: null,
              geofenceWarning: false,
              message: "Task already CLOSED by NOC; field log preserved.",
            },
          ],
        })),
        isOnline: () => true,
      },
    });

    expect(summary.conflictPreserved).toBe(1);
    const rows = await listOutboxMutations(scope);
    expect(rows[0]?.syncState).toBe("CONFLICT_PRESERVED");
    expect(rows[0]?.serverMessage).toContain("CLOSED");
  });
});

describe("Field Ops Photo Compression, Watermark & Service Worker Security", () => {
  it("computes photo scaling, watermark lines, Haversine distance, and backoff accurately", () => {
    expect(calculateScaledDimensions(4000, 3000, 1600)).toEqual({
      width: 1600,
      height: 1200,
    });
    expect(calculateScaledDimensions(1024, 768, 1600)).toEqual({
      width: 1024,
      height: 768,
    });

    const lines = formatPhotoWatermarkLines({
      organizationName: "PT Fiber Nusantara",
      latitude: -6.914744,
      longitude: 107.60981,
      accuracyMeters: 12.4,
      workOrderRef: "WO-19817207",
      label: "ODP-ZN-001",
      recordedAt: new Date("2026-12-29T12:00:00Z"),
    });
    expect(lines[0]).toContain("PT FIBER NUSANTARA");
    expect(lines[0]).not.toContain("K2NET");
    expect(lines[0]).toContain("WO WO-19817207");
    expect(lines[0]).toContain("ODP-ZN-001");
    expect(lines[1]).toContain("-6.914744, 107.609810 (±12m)");

    expect(computeHaversineMeters(-6.914744, 107.60981, -6.914744, 107.60981)).toBe(0);
    const dist = computeHaversineMeters(-6.914744, 107.60981, -6.917744, 107.60981);
    expect(dist).toBeGreaterThan(300);
    expect(dist).toBeLessThan(360);

    expect(computeNextBackoffMs(1)).toBe(5_000);
    expect(computeNextBackoffMs(2)).toBe(10_000);
    expect(computeNextBackoffMs(10)).toBe(300_000);
  });

  it("enforces zero API/SSO/no-store caching invariants in public/sw.js", () => {
    const swPath = path.resolve(__dirname, "../../../public/sw.js");
    const swSource = fs.readFileSync(swPath, "utf8");
    expect(swSource).toContain('"/api/"');
    expect(swSource).toContain('"/webhooks/"');
    expect(swSource).toContain('"/silent-check-sso.html"');
    expect(swSource).toContain("no-store");
    expect(swSource).toContain("Authorization");
  });
});
