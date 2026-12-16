import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { maplibregl } from "@k2net/map";
import type * as React from "react";
import { toast } from "sonner";
import type { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import { clearLocalDraftBackup, polylineLengthMeters } from "./cad-geometry";
import { refreshMvtSourceTiles } from "./cad-map-layers";
import { buildCommitRequestPayload } from "./cad-studio-helpers";
import type {
  CadDraftItem,
  CadWorkspaceRecord,
  PendingRedlineMove,
  PendingSplitCable,
  RedlinePickTarget,
} from "./cad-types";

export function useCadWorkspaceMutations({
  projectId,
  workspaceId,
  draftItems,
  metrics,
  mapRef,
  setDraftItems,
  setUndoStack,
  setRedoStack,
  setActiveLine,
  setSelectedId,
  setCommitModalOpen,
  setRedlineTarget,
  setPendingRedline,
  setPendingSplit,
  t,
}: {
  projectId: string;
  workspaceId: string;
  draftItems: CadDraftItem[];
  metrics: { nodesCount: number; cablesCount: number; totalMeters: number; totalCost: number };
  mapRef: React.MutableRefObject<maplibregl.Map | null>;
  setDraftItems: React.Dispatch<React.SetStateAction<CadDraftItem[]>>;
  setUndoStack: React.Dispatch<React.SetStateAction<CadDraftItem[][]>>;
  setRedoStack: React.Dispatch<React.SetStateAction<CadDraftItem[][]>>;
  setActiveLine: React.Dispatch<React.SetStateAction<[number, number][]>>;
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  setCommitModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setRedlineTarget: React.Dispatch<React.SetStateAction<RedlinePickTarget | null>>;
  setPendingRedline: React.Dispatch<React.SetStateAction<PendingRedlineMove | null>>;
  setPendingSplit: React.Dispatch<React.SetStateAction<PendingSplitCable | null>>;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const queryClient = useQueryClient();

  const snapRouteMutation = useMutation({
    mutationFn: ({ cableId, coordinates }: { cableId: string; coordinates: [number, number][] }) =>
      apiClient<{ snapped: boolean; provider: string; coordinates: [number, number][]; distanceMeters: number; warning?: string | null }>(
        "/api/v1/network/cad/snap-route",
        { method: "POST", body: JSON.stringify({ projectId, coordinates, profile: "driving" }) }
      ).then((res) => ({ cableId, res })),
    onSuccess: ({ cableId, res }) => {
      if (res.coordinates && res.coordinates.length >= 2) {
        const cleanCoords: [number, number][] = res.coordinates.map((c) => [Number(c[0].toFixed(6)), Number(c[1].toFixed(6))]);
        const len = polylineLengthMeters(cleanCoords);
        setDraftItems((prev) =>
          prev.map((item) => (item.id === cableId && item.kind === "cable" ? { ...item, coordinates: cleanCoords, lengthMeters: len } : item))
        );
        if (res.snapped) {
          toast.success(t("gis.cad_snap_route_done", { meters: len.toFixed(1), provider: res.provider }));
        } else {
          toast.info(t("gis.cad_snap_route_fallback", { meters: len.toFixed(1) }));
        }
      }
    },
    onError: () => {
      toast.info(t("gis.cad_snap_route_fallback", { meters: "—" }));
    },
  });

  const saveDraftMutation = useMutation({
    mutationFn: () =>
      apiClient<CadWorkspaceRecord>(`/api/v1/network/cad/workspaces/${workspaceId}/draft`, {
        method: "PUT",
        body: JSON.stringify({
          draftJson: JSON.stringify(draftItems),
          plannedNodesCount: metrics.nodesCount,
          plannedCablesCount: metrics.cablesCount,
          plannedLengthMeters: metrics.totalMeters,
          estimatedBoqIdr: metrics.totalCost,
        }),
      }),
    onSuccess: () => {
      toast.success(t("gis.cad_ws_toast_draft_saved", { nodes: metrics.nodesCount, cables: metrics.cablesCount }));
      void queryClient.invalidateQueries({ queryKey: ["cad-workspaces", projectId] });
      void queryClient.invalidateQueries({ queryKey: ["cad-workspaces-summary", projectId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const commitMutation = useMutation({
    mutationFn: () =>
      apiClient<{ committedCount: number; workspace: CadWorkspaceRecord }>(`/api/v1/network/cad/workspaces/${workspaceId}/commit`, {
        method: "POST",
        body: JSON.stringify(buildCommitRequestPayload(draftItems)),
      }),
    onSuccess: (res) => {
      toast.success(t("gis.cad_commit_success", { count: res.committedCount }));
      setCommitModalOpen(false);
      setDraftItems([]);
      setUndoStack([]);
      setRedoStack([]);
      setActiveLine([]);
      setSelectedId(null);
      void clearLocalDraftBackup(workspaceId);
      refreshMvtSourceTiles(mapRef.current, projectId);
      void queryClient.invalidateQueries({ queryKey: ["cad-workspace-detail", workspaceId] });
      void queryClient.invalidateQueries({ queryKey: ["cad-workspaces", projectId] });
      void queryClient.invalidateQueries({ queryKey: ["cad-workspaces-summary", projectId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const redlineMutation = useMutation({
    mutationFn: (req: PendingRedlineMove) =>
      apiClient<{ code: string }>("/api/v1/network/cad/geometry", {
        method: "PUT",
        body: JSON.stringify({
          projectId,
          assetType: req.target.assetType,
          assetId: req.target.assetId,
          lng: req.newCoords[0],
          lat: req.newCoords[1],
        }),
      }),
    onSuccess: (res) => {
      toast.success(t("gis.cad_redline_success", { code: res.code }));
      setPendingRedline(null);
      setRedlineTarget(null);
      refreshMvtSourceTiles(mapRef.current, projectId);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const splitCableMutation = useMutation({
    mutationFn: ({ req, closureCode, closureType }: { req: PendingSplitCable; closureCode: string; closureType: string }) =>
      apiClient<{
        originalCableCode: string;
        segmentAMeters: number;
        newCableCode: string;
        segmentBMeters: number;
        closureCode: string;
      }>("/api/v1/network/cad/split-cable", {
        method: "POST",
        body: JSON.stringify({
          projectId,
          cableId: req.cableId,
          splitLng: req.splitCoords[0],
          splitLat: req.splitCoords[1],
          closureCode,
          closureType,
        }),
      }),
    onSuccess: (res) => {
      toast.success(
        t("gis.cad_split_success", {
          original: res.originalCableCode,
          segA: res.segmentAMeters.toFixed(1),
          next: res.newCableCode,
          segB: res.segmentBMeters.toFixed(1),
          closure: res.closureCode,
        })
      );
      setPendingSplit(null);
      refreshMvtSourceTiles(mapRef.current, projectId);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return {
    snapRouteMutation,
    saveDraftMutation,
    commitMutation,
    redlineMutation,
    splitCableMutation,
  };
}
