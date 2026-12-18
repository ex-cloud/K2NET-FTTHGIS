import * as React from "react";
import type { FeatureCollection } from "geojson";
import type { maplibregl } from "@k2net/map";
import type { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { convertGeoJsonToDraftItems } from "./cad-import-parser";
import { exportCadPdfMapSheet, type PdfPaperSize } from "./cad-pdf-export";
import {
  buildAutoDropCables,
  duplicateDraftItems,
  offsetCableItem,
  reverseCableItem,
  rotateDraftItems,
  scaleDraftItems,
  type LiveOdpCandidate,
} from "./cad-transform";
import type { CadDraftItem, CadWorkspaceRecord, OpticalBudgetSummary } from "./cad-types";
import type { ReferenceOverlayEntry } from "./CadImportOverlayModal";

interface RawOdpDto {
  id: string;
  code: string;
  latitude?: number | null;
  longitude?: number | null;
  totalPort?: number | null;
  totalPorts?: number | null;
  usedPort?: number | null;
  usedPorts?: number | null;
}

export function useCadWaveBHandlers({
  projectId,
  workspace,
  mapRef,
  draftRef,
  selectedIds,
  setSelectedIds,
  commitSnapshot,
  odpRadiusM,
  byKind,
  totalMeters,
  totalCost,
  opticalBudget,
  t,
  formatCurrency,
}: {
  projectId: string;
  workspace?: CadWorkspaceRecord;
  mapRef: React.MutableRefObject<maplibregl.Map | null>;
  draftRef: React.MutableRefObject<CadDraftItem[]>;
  selectedIds: string[];
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>;
  commitSnapshot: (next: CadDraftItem[]) => void;
  odpRadiusM: number;
  byKind: Record<string, number>;
  totalMeters: number;
  totalCost: number;
  opticalBudget: OpticalBudgetSummary;
  t: ReturnType<typeof useTranslation>["t"];
  formatCurrency: (v: number) => string;
}) {
  const [importModalOpen, setImportModalOpen] = React.useState(false);
  const [exportModalOpen, setExportModalOpen] = React.useState(false);
  const [overlays, setOverlays] = React.useState<ReferenceOverlayEntry[]>([]);
  const clipboardRef = React.useRef<CadDraftItem[]>([]);

  const handleCopy = React.useCallback(() => {
    if (selectedIds.length === 0) return;
    const sel = new Set(selectedIds);
    clipboardRef.current = draftRef.current.filter((i) => sel.has(i.id));
    toast.success(t("gis.cad_copied_count", { count: clipboardRef.current.length }));
  }, [selectedIds, draftRef, t]);

  const handlePaste = React.useCallback(() => {
    if (clipboardRef.current.length === 0) return;
    const existingCodes = new Set(draftRef.current.map((i) => i.code));
    const clones = duplicateDraftItems(clipboardRef.current, 10, existingCodes);
    commitSnapshot([...draftRef.current, ...clones]);
    setSelectedIds(clones.map((c) => c.id));
    toast.success(t("gis.cad_pasted_count", { count: clones.length }));
  }, [draftRef, commitSnapshot, setSelectedIds, t]);

  const handleDuplicate = React.useCallback(() => {
    if (selectedIds.length === 0) return;
    const sel = new Set(selectedIds);
    const chosen = draftRef.current.filter((i) => sel.has(i.id));
    const existingCodes = new Set(draftRef.current.map((i) => i.code));
    const clones = duplicateDraftItems(chosen, 8, existingCodes);
    commitSnapshot([...draftRef.current, ...clones]);
    setSelectedIds(clones.map((c) => c.id));
    toast.success(t("gis.cad_pasted_count", { count: clones.length }));
  }, [selectedIds, draftRef, commitSnapshot, setSelectedIds, t]);

  const handleReverseCable = React.useCallback(
    (cableId: string) => {
      commitSnapshot(
        draftRef.current.map((i) => (i.id === cableId && i.kind === "cable" ? reverseCableItem(i) : i))
      );
      toast.success(t("gis.cad_cable_reversed"));
    },
    [draftRef, commitSnapshot, t]
  );

  const handleOffsetCable = React.useCallback(
    (cableId: string, meters: number) => {
      commitSnapshot(
        draftRef.current.map((i) => (i.id === cableId && i.kind === "cable" ? offsetCableItem(i, meters) : i))
      );
      toast.success(t("gis.cad_cable_offset_done", { meters }));
    },
    [draftRef, commitSnapshot, t]
  );

  const handleRotate = React.useCallback(
    (angleDeg: number) => {
      if (selectedIds.length === 0) return;
      commitSnapshot(rotateDraftItems(draftRef.current, new Set(selectedIds), angleDeg));
    },
    [selectedIds, draftRef, commitSnapshot]
  );

  const handleScale = React.useCallback(
    (factor: number) => {
      if (selectedIds.length === 0) return;
      commitSnapshot(scaleDraftItems(draftRef.current, new Set(selectedIds), factor));
    },
    [selectedIds, draftRef, commitSnapshot]
  );

  const handleAutoDrop = React.useCallback(async () => {
    try {
      const raw = await apiClient<RawOdpDto[] | { content?: RawOdpDto[] }>(
        `/api/v1/network/odps?projectId=${encodeURIComponent(projectId)}&size=500`
      ).catch(() => []);
      const list = Array.isArray(raw) ? raw : raw?.content || [];
      const liveOdps: LiveOdpCandidate[] = list
        .filter((o) => typeof o.longitude === "number" && typeof o.latitude === "number")
        .map((o) => {
          const total = o.totalPort ?? o.totalPorts ?? 8;
          const used = o.usedPort ?? o.usedPorts ?? 0;
          return { id: o.id, code: o.code, lng: o.longitude as number, lat: o.latitude as number, freePorts: Math.max(0, total - used) };
        });
      const res = buildAutoDropCables({
        draftItems: draftRef.current,
        selectedIds,
        liveOdps,
        maxDistanceM: odpRadiusM || 150,
      });
      if (res.createdCount === 0) {
        if (res.alreadyConnectedCount > 0 && res.alreadyConnectedCount === res.skippedCount) {
          toast.info(t("gis.cad_autodrop_already_connected", { count: res.alreadyConnectedCount }));
        } else {
          toast.info(t("gis.cad_autodrop_none"));
        }
        return;
      }
      commitSnapshot(res.nextItems);
      toast.success(t("gis.cad_autodrop_done", { created: res.createdCount, skipped: res.skippedCount }));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t("common.error"));
    }
  }, [projectId, draftRef, selectedIds, odpRadiusM, commitSnapshot, t]);

  const handleImportIntoDraft = React.useCallback(
    (fc: FeatureCollection) => {
      const { items, skippedCap } = convertGeoJsonToDraftItems(fc, draftRef.current.length);
      if (items.length === 0) {
        toast.info(t("gis.cad_import_empty"));
        return;
      }
      commitSnapshot([...draftRef.current, ...items]);
      setSelectedIds(items.map((i) => i.id));
      toast.success(
        skippedCap > 0
          ? t("gis.cad_import_done_capped", { count: items.length, skipped: skippedCap })
          : t("gis.cad_import_done", { count: items.length })
      );
    },
    [draftRef, commitSnapshot, setSelectedIds, t]
  );

  const handleExportPdf = React.useCallback(
    (paperSize: PdfPaperSize, sheetTitle: string) => {
      const res = exportCadPdfMapSheet({
        map: mapRef.current,
        paperSize,
        workspace,
        sheetTitle,
        byKind,
        totalMeters,
        totalCost,
        opticalBudget,
        formatCurrency,
      });
      toast.success(res.usedFallback ? t("gis.cad_export_pdf_fallback") : t("gis.cad_export_pdf_done"));
    },
    [mapRef, workspace, byKind, totalMeters, totalCost, opticalBudget, formatCurrency, t]
  );

  const combinedOverlayGeoJson = React.useMemo<FeatureCollection>(
    () => ({
      type: "FeatureCollection",
      features: overlays.filter((o) => o.visible).flatMap((o) => o.data.features),
    }),
    [overlays]
  );

  return {
    importModalOpen,
    setImportModalOpen,
    exportModalOpen,
    setExportModalOpen,
    overlays,
    combinedOverlayGeoJson,
    addOverlay: (entry: ReferenceOverlayEntry) => setOverlays((prev) => [...prev, entry]),
    removeOverlay: (id: string) => setOverlays((prev) => prev.filter((o) => o.id !== id)),
    handleCopy,
    handlePaste,
    handleDuplicate,
    handleReverseCable,
    handleOffsetCable,
    handleRotate,
    handleScale,
    handleAutoDrop,
    handleImportIntoDraft,
    handleExportPdf,
  };
}
