import * as React from "react";
import { toast } from "sonner";
import type { useTranslation } from "@k2net/i18n";
import { getItemAnchorCoord, isPointInPolygon, shiftDraftItem } from "./cad-geometry";
import { autoDeduplicateDraftCodes, buildBulkRenumberedItems } from "./cad-studio-helpers";
import { syncAttachedCableEndpoints } from "./cad-transform";
import {
  isCadDraftNode,
  isValidLogicalParent,
  type CadDraftItem,
  type CadDraftNode,
  type CadDraftZone,
  type CadValidationResult,
} from "./cad-types";

export function useCadBulkHandlers({
  draftRef,
  selectedIds,
  setSelectedIds,
  commitSnapshot,
  t,
}: {
  draftRef: React.MutableRefObject<CadDraftItem[]>;
  selectedIds: string[];
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>;
  commitSnapshot: (next: CadDraftItem[]) => void;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const handleToggleSelect = React.useCallback(
    (id: string) => {
      setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    },
    [setSelectedIds]
  );

  const handleBulkDelete = React.useCallback(() => {
    if (selectedIds.length === 0) return;
    const selSet = new Set(selectedIds);
    const next = draftRef.current.filter((i) => !selSet.has(i.id));
    commitSnapshot(next);
    setSelectedIds([]);
    toast.success(t("gis.cad_bulk_deleted", { count: selSet.size }));
  }, [draftRef, selectedIds, setSelectedIds, commitSnapshot, t]);

  const handleBulkSetOwnership = React.useCallback(
    (ownership: CadDraftNode["ownershipType"]) => {
      const selSet = new Set(selectedIds);
      let count = 0;
      const next = draftRef.current.map((item) => {
        if (selSet.has(item.id) && item.kind === "pole") {
          count += 1;
          return { ...item, ownershipType: ownership };
        }
        return item;
      });
      if (count > 0) {
        commitSnapshot(next);
        toast.success(t("gis.cad_bulk_updated", { count }));
      }
    },
    [draftRef, selectedIds, commitSnapshot, t]
  );

  const handleBulkSetCores = React.useCallback(
    (cores: number) => {
      const selSet = new Set(selectedIds);
      let count = 0;
      const next = draftRef.current.map((item) => {
        if (selSet.has(item.id) && item.kind === "cable") {
          count += 1;
          return { ...item, fiberCount: cores };
        }
        return item;
      });
      if (count > 0) {
        commitSnapshot(next);
        toast.success(t("gis.cad_bulk_updated", { count }));
      }
    },
    [draftRef, selectedIds, commitSnapshot, t]
  );

  const handleBulkAssignParent = React.useCallback(
    (parentId: string, parentCode: string) => {
      const parentItem = draftRef.current.find((i) => i.id === parentId);
      const selSet = new Set(selectedIds);
      let count = 0;
      const next = draftRef.current.map((item) => {
        if (selSet.has(item.id) && isCadDraftNode(item) && (!parentItem || isValidLogicalParent(item.kind, parentItem.kind))) {
          count += 1;
          return { ...item, parentRefId: parentId, parentRefCode: parentCode };
        }
        return item;
      });
      if (count > 0) {
        commitSnapshot(next);
        toast.success(t("gis.cad_bulk_updated", { count }));
      }
    },
    [draftRef, selectedIds, commitSnapshot, t]
  );

  const handleBulkRenumber = React.useCallback(
    (prefix: string) => {
      if (!prefix.trim() || selectedIds.length === 0) return;
      const next = buildBulkRenumberedItems(draftRef.current, selectedIds, prefix);
      commitSnapshot(next);
      toast.success(t("gis.cad_bulk_renumbered", { count: selectedIds.length, prefix: prefix.trim().toUpperCase() }));
    },
    [draftRef, selectedIds, commitSnapshot, t]
  );

  const handleBulkNudge = React.useCallback(
    (dLng: number, dLat: number) => {
      if (selectedIds.length === 0) return;
      const selSet = new Set(selectedIds);
      const shifted = draftRef.current.map((item) => (selSet.has(item.id) ? shiftDraftItem(item, dLng, dLat) : item));
      commitSnapshot(syncAttachedCableEndpoints(shifted, selSet));
      toast.success(t("gis.cad_bulk_moved", { count: selSet.size }));
    },
    [draftRef, selectedIds, commitSnapshot, t]
  );

  const handleSelectInsideZone = React.useCallback(
    (zone: CadDraftZone) => {
      const matched = draftRef.current
        .filter((item) => item.id !== zone.id && isPointInPolygon(getItemAnchorCoord(item), zone.coordinates))
        .map((item) => item.id);
      setSelectedIds(matched);
      toast.info(t("gis.cad_bulk_selected", { count: matched.length }));
    },
    [draftRef, setSelectedIds, t]
  );

  const handleAutoDeduplicate = React.useCallback(
    (validation?: CadValidationResult) => {
      if (!validation || validation.issues.length === 0) return;
      const { next, fixedCount } = autoDeduplicateDraftCodes(draftRef.current, validation.issues);
      if (fixedCount > 0) {
        commitSnapshot(next);
        toast.success(t("gis.cad_validate_fixed", { count: fixedCount }));
      }
    },
    [draftRef, commitSnapshot, t]
  );

  return {
    handleToggleSelect,
    handleBulkDelete,
    handleBulkSetOwnership,
    handleBulkSetCores,
    handleBulkAssignParent,
    handleBulkRenumber,
    handleBulkNudge,
    handleSelectInsideZone,
    handleAutoDeduplicate,
  };
}
