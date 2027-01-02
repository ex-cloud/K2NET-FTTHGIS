import { afterEach, describe, expect, it, vi } from "vitest";
import {
  emitAvatarUpdatedEvent,
  optimizeAvatarImageFile,
  subscribeAvatarUpdatedEvent,
} from "@k2net/ui";
import {
  clearAllFieldOpsStorage,
  enqueueOutboxMutation,
  getActiveFieldStorageDriverName,
  getOfflinePack,
  registerFieldStorageDriver,
  saveOfflinePack,
  type FieldOfflinePackDto,
  type FieldStorageDriver,
  type OfflinePackRecord,
  type OutboxMutationRecord,
} from "@tenant-field/lib/field-ops";
import {
  getApiAuthToken,
  getApiBaseOrigin,
  setApiAuthToken,
  setApiBaseOrigin,
} from "@tenant-field/lib/api-client";
import {
  applyOtaPatchUpdate,
  computePkceChallengeS256,
  computeSha256Hex,
  evaluateDevicePosture,
  isNativePushClientConfigured,
  isSafeHttpsDownloadUrl,
  loadSavedAccountProfiles,
  parseJwtClaims,
  parseWorkspaceOnboardingInput,
  performFullLocalSecurityWipe,
  removeSavedAccountProfile,
  signInWithCredentials,
  upsertSavedAccountProfile,
  type DevicePostureTelemetry,
  type FieldAppVersionCheckDto,
  type VerifiedWorkspaceContext,
} from "../index";

function baseTelemetry(overrides: Partial<DevicePostureTelemetry> = {}): DevicePostureTelemetry {
  return {
    platform: "ANDROID",
    deviceFingerprint: "k2m-test-fp-12345678",
    deviceName: "Samsung Galaxy A55",
    osVersion: "14",
    osApiLevelOrMajor: 34,
    appVersion: "1.0.0",
    webgl2Supported: true,
    cameraAvailable: true,
    gpsAvailable: true,
    freeStorageMb: 2048,
    screenLockEnabled: true,
    biometricAvailable: true,
    rootedOrJailbroken: false,
    emulatorDetected: false,
    mockLocationAppDetected: false,
    attestationProvider: "PLAY_INTEGRITY",
    ...overrides,
  };
}

describe("Native Mobile Field Ops — Zero-Trust Gates & Pluggable Storage (Fase 3)", () => {
  afterEach(() => {
    registerFieldStorageDriver(null);
    setApiAuthToken(null);
    setApiBaseOrigin(null);
  });

  it("parses valid QR deep-links, HTTPS URLs, and slugs while rejecting reserved/cleartext/foreign inputs", () => {
    expect(
      parseWorkspaceOnboardingInput("k2netfield://onboard?tenant=ops&host=ops.kdua.net")
    ).toEqual({
      slug: "ops",
      host: "ops.kdua.net",
      origin: "https://ops.kdua.net",
    });

    expect(parseWorkspaceOnboardingInput("https://mitra-bandung.kdua.net/field")).toEqual({
      slug: "mitra-bandung",
      host: "mitra-bandung.kdua.net",
      origin: "https://mitra-bandung.kdua.net",
    });

    expect(parseWorkspaceOnboardingInput("isp-utara")).toEqual({
      slug: "isp-utara",
      host: "isp-utara.kdua.net",
      origin: "https://isp-utara.kdua.net",
    });

    // Reject reserved platform subdomains, cleartext HTTP, and foreign domains
    expect(parseWorkspaceOnboardingInput("system-gis")).toBeNull();
    expect(parseWorkspaceOnboardingInput("auth-gis")).toBeNull();
    expect(parseWorkspaceOnboardingInput("default")).toBeNull();
    expect(parseWorkspaceOnboardingInput("http://ops.kdua.net")).toBeNull();
    expect(parseWorkspaceOnboardingInput("https://ops.evil.example")).toBeNull();
  });

  it("evaluates Device Eligibility & Security Posture strictly against tenant policies", () => {
    // Healthy Android 14 device passes cleanly
    const clean = evaluateDevicePosture(baseTelemetry());
    expect(clean.overall).toBe("PASS");
    expect(clean.blockedReasons).toHaveLength(0);

    // Android API 26 (< minSdk 28) is BLOCKED
    const oldAndroid = evaluateDevicePosture(baseTelemetry({ osApiLevelOrMajor: 26, osVersion: "8.0" }));
    expect(oldAndroid.overall).toBe("BLOCK");
    expect(oldAndroid.blockedReasons.some((r) => r.includes("API 26"))).toBe(true);

    // Disabled OS screen lock is BLOCKED
    const noLock = evaluateDevicePosture(baseTelemetry({ screenLockEnabled: false }));
    expect(noLock.overall).toBe("BLOCK");

    // Mock GPS is strictly BLOCKED under default policy
    const fakeGps = evaluateDevicePosture(baseTelemetry({ mockLocationAppDetected: true }));
    expect(fakeGps.overall).toBe("BLOCK");
    expect(fakeGps.checks.find((c) => c.id === "mock_gps")?.outcome).toBe("BLOCK");

    // Rooted device is WARNED under default WARN_AND_AUDIT, BLOCKED when tenant policy switches to BLOCK
    const rootedDefault = evaluateDevicePosture(baseTelemetry({ rootedOrJailbroken: true }));
    expect(rootedDefault.overall).toBe("WARN");
    const rootedStrict = evaluateDevicePosture(baseTelemetry({ rootedOrJailbroken: true }), {
      rootJailbreakPolicy: "BLOCK",
    });
    expect(rootedStrict.overall).toBe("BLOCK");
  });

  it("computes RFC 7636 S256 PKCE challenge and parses JWT claims safely", async () => {
    // RFC 7636 Appendix B test vector
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const challenge = await computePkceChallengeS256(verifier);
    expect(challenge).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");

    const samplePayload = btoa(JSON.stringify({ sub: "user-123", email: "tech@ops.kdua.net" }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    const claims = parseJwtClaims(`eyJhbGciOiJSUzI1NiJ9.${samplePayload}.sig`);
    expect(claims.sub).toBe("user-123");
    expect(claims.email).toBe("tech@ops.kdua.net");
  });

  it("routes fieldDb operations transparently through an injected native storage driver", async () => {
    const packs = new Map<string, OfflinePackRecord>();
    const outbox = new Map<string, OutboxMutationRecord>();
    const clearSpy = vi.fn(async () => {
      packs.clear();
      outbox.clear();
    });

    const mockSqliteDriver: FieldStorageDriver = {
      driverName: "capacitor-sqlite",
      saveOfflinePack: async (rec) => {
        packs.set(rec.scopeKey, rec);
      },
      getOfflinePack: async (k) => packs.get(k) ?? null,
      listAllOfflinePacks: async () => Array.from(packs.values()),
      putOutboxMutation: async (rec) => {
        outbox.set(rec.clientMutationId, rec);
      },
      listOutboxMutations: async (scope) =>
        Array.from(outbox.values()).filter((r) => r.scopeKey === scope),
      getOutboxMutation: async (id) => outbox.get(id) ?? null,
      deleteOutboxMutation: async (id) => {
        outbox.delete(id);
      },
      savePendingPhoto: async () => {},
      getPendingPhoto: async () => null,
      listPendingPhotos: async () => [],
      deletePendingPhoto: async () => {},
      getSyncMeta: async () => null,
      saveSyncMeta: async () => {},
      purgeScope: async (scope) => {
        packs.delete(scope);
      },
      clearAll: clearSpy,
    };

    registerFieldStorageDriver(mockSqliteDriver);
    expect(getActiveFieldStorageDriverName()).toBe("capacitor-sqlite");

    const dummyPack = {
      organizationName: "K2NET",
      generatedAt: new Date().toISOString(),
      selectedProjectId: null,
      projects: [],
      tasks: [],
      odps: [],
      onts: [],
      warehouseItems: [],
      recentWorkLogs: [],
    } as unknown as FieldOfflinePackDto;

    await saveOfflinePack("ops::user-1", dummyPack);
    const loaded = await getOfflinePack("ops::user-1");
    expect(loaded?.pack.organizationName).toBe("K2NET");

    await enqueueOutboxMutation({
      clientMutationId: "mut-1",
      scopeKey: "ops::user-1",
      syncState: "PENDING",
      createdAt: Date.now(),
      syncedAt: null,
      attemptCount: 0,
      nextRetryAt: null,
      lastError: null,
      serverMessage: null,
      serverWorkLogId: null,
      serverTargetResourceId: null,
      geofenceWarning: false,
      distanceToTargetMeters: null,
      summaryLabel: "GPS Check-In",
      pendingPhotoId: null,
      payload: {
        clientMutationId: "mut-1",
        projectId: "proj-1",
        taskId: "task-1",
        actionType: "CHECK_IN",
        deviceRecordedAt: new Date().toISOString(),
      },
    });
    expect(outbox.size).toBe(1);

    // Full local security wipe must clear API credentials AND invoke driver.clearAll()
    setApiAuthToken("secret-jwt");
    setApiBaseOrigin("https://ops.kdua.net");
    await performFullLocalSecurityWipe({ preserveWorkspace: false });

    expect(getApiAuthToken()).toBeNull();
    expect(getApiBaseOrigin()).toBeNull();
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(await getOfflinePack("ops::user-1")).toBeNull();
  });

  it("clearAllFieldOpsStorage works cleanly even after driver reset", async () => {
    registerFieldStorageDriver(null);
    await expect(clearAllFieldOpsStorage()).resolves.toBeUndefined();
  });

  it("enforces HTTPS download URLs and SHA-256 integrity on OTA patch updates", async () => {
    expect(isSafeHttpsDownloadUrl("https://ops.kdua.net/patches/v1.0.1.json")).toBe(true);
    expect(isSafeHttpsDownloadUrl("http://ops.kdua.net/patches/v1.0.1.json")).toBe(false);
    expect(isSafeHttpsDownloadUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpsDownloadUrl("")).toBe(false);

    const payloadBytes = new TextEncoder().encode("k2net-patch-payload");
    const validSha = await computeSha256Hex(payloadBytes.buffer);
    expect(validSha).toHaveLength(64);

    // Tampered SHA-256 must abort OTA patch update
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() => Promise.resolve(new Response(payloadBytes, { status: 200 })));
    const tamperedInfo: FieldAppVersionCheckDto = {
      appId: "net.kdua.field",
      platform: "ANDROID",
      currentVersion: "1.0.0",
      currentPatch: "1.0.0+0",
      minRequiredVersion: "1.0.0",
      latestVersion: "1.0.0",
      latestPatch: "1.0.0+2",
      releaseChannel: "stable",
      releaseNotes: "Hotfix",
      updateStatus: "PATCH_AVAILABLE",
      forceUpdate: false,
      storeOrApkUrl: null,
      patchBundleUrl: "https://ops.kdua.net/patches/1.0.0-p2.json",
      patchBundleSha256: "0000000000000000000000000000000000000000000000000000000000000000",
      checkedAt: new Date().toISOString(),
    };
    await expect(applyOtaPatchUpdate(tamperedInfo)).rejects.toThrow("PATCH_CHECKSUM_MISMATCH");

    // Valid SHA-256 succeeds and returns appliedPatch
    const validResult = await applyOtaPatchUpdate({
      ...tamperedInfo,
      patchBundleSha256: validSha,
    });
    expect(validResult.appliedPatch).toBe("1.0.0+2");
    expect(validResult.reloadRequired).toBe(true);
    fetchSpy.mockRestore();
  });
});

describe("Native Mobile Push Guard & First-Party Credentials Sign-In", () => {
  it("guards push registration when Firebase is unconfigured and maps credentials sign-in errors", async () => {
    expect(isNativePushClientConfigured()).toBe(false);

    const ws: VerifiedWorkspaceContext = {
      slug: "ops",
      organizationName: "K2NET FTTH GIS",
      workspaceOrigin: "https://ops.kdua.net",
      realmKey: "k2net-tenants",
      planTier: "ENTERPRISE",
      status: "ACTIVE",
    };

    const failSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "invalid_grant", error_description: "Invalid user credentials" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      })
    );
    await expect(signInWithCredentials(ws, "tech@ops.kdua.net", "wrong")).rejects.toThrow("INVALID_CREDENTIALS");

    failSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "invalid_grant", error_description: "Account is not fully set up" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    );
    await expect(signInWithCredentials(ws, "tech@ops.kdua.net", "pass")).rejects.toThrow("MFA_OR_ACTION_REQUIRED");
    failSpy.mockRestore();
  });
});

describe("Saved Account Profiles & Remote-Wipe Isolation (Fase 5.5)", () => {
  it("remembers non-sensitive account profiles per workspace across normal logout and clears them on remote wipe", async () => {
    await performFullLocalSecurityWipe({ preserveWorkspace: false, wipeSavedProfiles: true });
    expect(await loadSavedAccountProfiles("ops")).toHaveLength(0);

    await upsertSavedAccountProfile({
      email: "tech@ops.kdua.net",
      displayName: "Budi Teknisi",
      workspaceSlug: "ops",
    });
    await upsertSavedAccountProfile({
      email: "other@mitra.kdua.net",
      displayName: "Siti Mitra",
      workspaceSlug: "mitra",
    });

    // Normal logout preserves remembered email/displayName (zero passwords/tokens stored)
    await performFullLocalSecurityWipe({ preserveWorkspace: true });
    const opsProfiles = await loadSavedAccountProfiles("ops");
    expect(opsProfiles).toHaveLength(1);
    expect(opsProfiles[0]?.email).toBe("tech@ops.kdua.net");

    // Removing a profile deletes only that workspace+email entry
    await removeSavedAccountProfile("ops", "tech@ops.kdua.net");
    expect(await loadSavedAccountProfiles("ops")).toHaveLength(0);
    expect(await loadSavedAccountProfiles("mitra")).toHaveLength(1);

    // Emergency remote revoke wipe removes ALL saved profiles too
    await performFullLocalSecurityWipe({ preserveWorkspace: false, wipeSavedProfiles: true });
    expect(await loadSavedAccountProfiles("mitra")).toHaveLength(0);
  });

  it("rejects unsafe SVG/non-raster avatar files and broadcasts avatar updates cleanly", async () => {
    const svgFile = new File(["<svg><script>alert(1)</script></svg>"], "evil.svg", {
      type: "image/svg+xml",
    });
    await expect(optimizeAvatarImageFile(svgFile)).rejects.toThrow("INVALID_AVATAR_TYPE");

    const received: Array<string | null> = [];
    const unsub = subscribeAvatarUpdatedEvent((url) => received.push(url));
    emitAvatarUpdatedEvent("/api/v1/users/u1/avatar?v=1&obj=ops/abc.webp");
    emitAvatarUpdatedEvent(null);
    unsub();
    expect(received).toEqual(["/api/v1/users/u1/avatar?v=1&obj=ops/abc.webp", null]);
  });
});
