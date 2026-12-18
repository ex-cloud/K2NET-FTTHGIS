import * as React from "react";
import type { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { polygonAreaSqm, polygonPerimeterMeters, polylineLengthMeters } from "./cad-geometry";
import type {
  CadCableTier,
  CadDraftCable,
  CadDraftItem,
  CadDraftZone,
  CadTool,
  CadZoneType,
  LiveAssetSelection,
  RedlinePickTarget,
} from "./cad-types";

interface LiveGeometryResponse {
  assetId: string;
  assetType: "CABLE" | "ZONE";
  code: string;
  name?: string;
  fiberCount?: number;
  roadType?: string;
  zoneType?: string;
  fillColor?: string;
  coordinates: [number, number][];
}

function inferCableTier(fiberCount?: number, roadType?: string): CadCableTier {
  const rt = (roadType || "").toUpperCase();
  if (rt.includes("DROP") || (fiberCount != null && fiberCount <= 4)) return "drop";
  if (rt.includes("FEEDER") || (fiberCount != null && fiberCount >= 48)) return "feeder";
  return "distribution";
}

export function useCadLiveAssetCheckout({
  projectId,
  draftRef,
  commitSnapshot,
  setSelectedIds,
  setSelectedTool,
  setRedlineTarget,
  t,
}: {
  projectId: string;
  draftRef: React.MutableRefObject<CadDraftItem[]>;
  commitSnapshot: (next: CadDraftItem[]) => void;
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedTool: React.Dispatch<React.SetStateAction<CadTool>>;
  setRedlineTarget: React.Dispatch<React.SetStateAction<RedlinePickTarget | null>>;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const [selectedLiveAsset, setSelectedLiveAsset] = React.useState<LiveAssetSelection | null>(null);
  const [isCheckingOut, setIsCheckingOut] = React.useState(false);

  const handleStartMoveLive = React.useCallback(
    (asset: LiveAssetSelection) => {
      if (!asset.coordinates) return;
      setSelectedLiveAsset(null);
      setRedlineTarget({ assetId: asset.assetId, assetType: asset.assetType, code: asset.code, oldCoords: asset.coordinates });
      setSelectedTool("redline");
    },
    [setRedlineTarget, setSelectedTool]
  );

  const handleStartSplitLive = React.useCallback(() => {
    setSelectedLiveAsset(null);
    setSelectedTool("split");
  }, [setSelectedTool]);

  const handleCheckoutLiveGeometry = React.useCallback(
    async (asset: LiveAssetSelection) => {
      const existing = draftRef.current.find(
        (i) => (i.kind === "cable" || i.kind === "zone") && i.liveAssetId === asset.assetId
      );
      if (existing) {
        setSelectedLiveAsset(null);
        setSelectedIds([existing.id]);
        toast.info(t("gis.cad_live_already_checked_out", { code: asset.code }));
        return;
      }
      setIsCheckingOut(true);
      try {
        const url = `/api/v1/network/cad/live-geometry?projectId=${encodeURIComponent(projectId)}&assetType=${encodeURIComponent(asset.assetType)}&assetId=${encodeURIComponent(asset.assetId)}`;
        const data = await apiClient<LiveGeometryResponse>(url);
        const coords = (data.coordinates || []).filter((c) => Array.isArray(c) && c.length >= 2);
        if (data.assetType === "CABLE" && coords.length >= 2) {
          const item: CadDraftCable = {
            id: `cad-edit-cable-${Date.now()}`,
            kind: "cable",
            code: data.code || asset.code,
            cableTier: inferCableTier(data.fiberCount, data.roadType),
            fiberCount: data.fiberCount || 24,
            coordinates: coords,
            lengthMeters: polylineLengthMeters(coords),
            liveAssetId: data.assetId,
          };
          commitSnapshot([...draftRef.current, item]);
          setSelectedIds([item.id]);
        } else if (data.assetType === "ZONE" && coords.length >= 3) {
          const item: CadDraftZone = {
            id: `cad-edit-zone-${Date.now()}`,
            kind: "zone",
            code: data.code || asset.code,
            name: data.name || data.code || asset.code,
            zoneType: (data.zoneType as CadZoneType) || "CLUSTER_BOUNDARY",
            fillColor: data.fillColor || "#38bdf8",
            coordinates: coords,
            areaSqm: polygonAreaSqm(coords),
            perimeterM: polygonPerimeterMeters(coords),
            liveAssetId: data.assetId,
          };
          commitSnapshot([...draftRef.current, item]);
          setSelectedIds([item.id]);
        } else {
          toast.error(t("common.error"));
          return;
        }
        setSelectedLiveAsset(null);
        setSelectedTool("select");
        toast.success(t("gis.cad_live_checkout_done", { code: asset.code }));
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : t("common.error"));
      } finally {
        setIsCheckingOut(false);
      }
    },
    [projectId, draftRef, commitSnapshot, setSelectedIds, setSelectedTool, t]
  );

  return {
    selectedLiveAsset,
    setSelectedLiveAsset,
    isCheckingOut,
    handleStartMoveLive,
    handleStartSplitLive,
    handleCheckoutLiveGeometry,
  };
}
