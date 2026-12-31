import { afterEach, describe, expect, it, vi } from "vitest";
import { buildOfflinePmtilesStyle } from "@k2net/map";
import {
  normalizeOntBarcodePayload,
  parseBleOpmFrame,
} from "@tenant-field/lib/field-ops";
import {
  computeSha256Hex,
  downloadAndCacheMapBundle,
  formatBundleBytes,
  listCachedMapBundles,
  resolveLocalPmtilesForProject,
  wipeAllCachedMapBundles,
  type FieldOfflineTileBundleDto,
} from "../index";

describe("Native Mobile Field Ops — Fase 4 (Offline PMTiles, Barcode & BLE OPM)", () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    await wipeAllCachedMapBundles();
  });

  it("parses multi-vendor BLE OPM ASCII & binary GATT frames and rejects invalid GPON bounds", () => {
    const ascii1 = parseBleOpmFrame("RX:-19.42dBm 1490nm", "Joinwit JW3208");
    expect(ascii1).toMatchObject({
      opticalRxDbm: -19.42,
      wavelengthNm: 1490,
      measurementSource: "BLE_OPM",
      deviceName: "Joinwit JW3208",
    });

    const asciiOtdr = parseBleOpmFrame("PWR=-21.35;WL=1310", "EXFO Mini-OTDR");
    expect(asciiOtdr).toMatchObject({
      opticalRxDbm: -21.35,
      wavelengthNm: 1310,
      measurementSource: "BLE_OTDR",
      deviceName: "EXFO Mini-OTDR",
    });

    // Binary signed int16 centi-dBm (-1865 => -18.65 dBm)
    const int16Buf = new ArrayBuffer(2);
    new DataView(int16Buf).setInt16(0, -1865, true);
    const binInt16 = parseBleOpmFrame(new Uint8Array(int16Buf), "Grandway FHP");
    expect(binInt16?.opticalRxDbm).toBe(-18.65);

    // Binary IEEE-754 float32 (-22.5 dBm)
    const f32Buf = new ArrayBuffer(4);
    new DataView(f32Buf).setFloat32(0, -22.5, true);
    const binFloat = parseBleOpmFrame(new Uint8Array(f32Buf), "Komshine KPM");
    expect(binFloat?.opticalRxDbm).toBe(-22.5);

    // Out-of-range optical power & garbage frames must return null
    expect(parseBleOpmFrame("RX:-85.0dBm")).toBeNull();
    expect(parseBleOpmFrame("RX:+45.2dBm")).toBeNull();
    expect(parseBleOpmFrame("INVALID_NOISE")).toBeNull();
  });

  it("normalizes Huawei, ZTE, FiberHome & structured QR ONT serial barcode payloads", () => {
    expect(normalizeOntBarcodePayload("SN:HWTC12345678;MAC:AA:BB:CC:DD:EE:FF")).toBe("HWTC12345678");
    expect(normalizeOntBarcodePayload("S/N=ztegc1a2b3c4")).toBe("ZTEGC1A2B3C4");
    expect(normalizeOntBarcodePayload("MODEL-F670 ZTEG99887766")).toBe("ZTEG99887766");
    expect(normalizeOntBarcodePayload("  fhtt88776655 \n")).toBe("FHTT88776655");
  });

  it("enforces SHA-256 checksum on .pmtiles downloads, resolves offline style, and wipes cleanly", async () => {
    const sampleBytes = new TextEncoder().encode("PMTiles-v3-test-archive-payload");
    const validSha = await computeSha256Hex(sampleBytes);

    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(new Response(sampleBytes, { status: 200 }))
    );

    const bundle: FieldOfflineTileBundleDto = {
      id: "bundle-bdg-1",
      projectId: "proj-bdg",
      name: "Bandung Utara Offline",
      pmtilesObjectKey: "tenants/ops/field/maps/bandung.pmtiles",
      bboxGeojson: null,
      sizeBytes: sampleBytes.byteLength,
      minZoom: 10,
      maxZoom: 17,
      bundleVersion: "1.0.0",
      sha256Checksum: "0000000000000000000000000000000000000000000000000000000000000000",
    };

    // Tampered SHA-256 must abort before caching
    await expect(downloadAndCacheMapBundle(bundle)).rejects.toThrow("PMTILES_CHECKSUM_MISMATCH");
    expect(await listCachedMapBundles()).toHaveLength(0);

    // Valid SHA-256 downloads, persists, and resolves offline
    const cached = await downloadAndCacheMapBundle({ ...bundle, sha256Checksum: validSha });
    expect(cached.id).toBe("bundle-bdg-1");
    expect(formatBundleBytes(2_621_440)).toBe("2.5 MB");

    const resolved = await resolveLocalPmtilesForProject("proj-bdg");
    expect(resolved?.pmtilesUrl).toBe("pmtiles://k2net-offline/bundle-bdg-1.pmtiles");

    const style = buildOfflinePmtilesStyle(resolved!.pmtilesUrl, "dark", resolved!.maxZoom);
    expect(style.sources.offline_vector).toMatchObject({
      type: "vector",
      url: "pmtiles://k2net-offline/bundle-bdg-1.pmtiles",
      maxzoom: 17,
    });

    // Security wipe removes cached bundles completely
    await wipeAllCachedMapBundles();
    expect(await listCachedMapBundles()).toHaveLength(0);
    expect(await resolveLocalPmtilesForProject("proj-bdg")).toBeNull();
  });
});
