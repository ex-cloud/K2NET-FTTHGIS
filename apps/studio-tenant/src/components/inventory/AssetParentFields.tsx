import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../lib/api-client";
import type { InventoryAssetType } from "./AssetDialogs";

export interface AssetParentFormSlice {
  oltId: string;
  ponPortId: string;
  odcId: string;
  odpId: string;
  splitterPortNumber: string;
}

interface ParentOption {
  id: string;
  code: string;
  name?: string;
  oltId?: string;
  portIndex?: string;
  oltCode?: string;
  usedPort?: number;
  totalPort?: number;
}

function extractList(raw: unknown): ParentOption[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw as ParentOption[];
  const obj = raw as { content?: ParentOption[] };
  return Array.isArray(obj.content) ? obj.content : [];
}

export function AssetParentFields<T extends AssetParentFormSlice>({
  type,
  open,
  projectId,
  formData,
  setFormData,
}: {
  type: InventoryAssetType;
  open: boolean;
  projectId?: string;
  formData: T;
  setFormData: React.Dispatch<React.SetStateAction<T>>;
}) {
  const { t } = useTranslation();

  const { data: oltsRaw } = useQuery({
    queryKey: ["parent-olts", projectId],
    enabled: Boolean(open && type === "ODC" && projectId),
    queryFn: () =>
      apiClient(
        `/api/v1/network/olts?size=100${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ""}`
      ),
    staleTime: 30 * 1000,
  });

  const { data: ponPortsRaw } = useQuery({
    queryKey: ["parent-pon-ports", projectId],
    enabled: Boolean(open && type === "ODC" && projectId),
    queryFn: () =>
      apiClient(`/api/v1/network/olts/pon-ports/by-project/${encodeURIComponent(projectId || "")}`),
    staleTime: 30 * 1000,
  });

  const { data: odcsRaw } = useQuery({
    queryKey: ["parent-odcs", projectId],
    enabled: Boolean(open && type === "ODP" && projectId),
    queryFn: () =>
      apiClient(
        `/api/v1/network/odcs?size=100${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ""}`
      ),
    staleTime: 30 * 1000,
  });

  const { data: odpsRaw } = useQuery({
    queryKey: ["parent-odps", projectId],
    enabled: Boolean(open && type === "CUSTOMER" && projectId),
    queryFn: () =>
      apiClient(
        `/api/v1/network/odps?size=100${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ""}`
      ),
    staleTime: 30 * 1000,
  });

  if (type === "ODC") {
    const olts = extractList(oltsRaw);
    const allPonPorts = extractList(ponPortsRaw);
    const ponPorts =
      formData.oltId && formData.oltId !== "NONE"
        ? allPonPorts.filter((p) => !p.oltId || p.oltId === formData.oltId)
        : allPonPorts;
    return (
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">{t("inventory.parent_olt")}</Label>
          <Select
            value={formData.oltId}
            onValueChange={(val) =>
              setFormData((prev) => {
                const currentPort = allPonPorts.find((p) => p.id === prev.ponPortId);
                const keepPort =
                  val === "NONE" || !currentPort || !currentPort.oltId || currentPort.oltId === val;
                return { ...prev, oltId: val, ponPortId: keepPort ? prev.ponPortId : "NONE" };
              })
            }
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="NONE" className="text-xs">{t("inventory.none_unassigned")}</SelectItem>
              {olts.map((o) => (
                <SelectItem key={o.id} value={o.id} className="text-xs font-mono">
                  {o.code}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">{t("inventory.parent_pon_port")}</Label>
          <Select
            value={formData.ponPortId}
            onValueChange={(val) =>
              setFormData((prev) => {
                const picked = allPonPorts.find((p) => p.id === val);
                return {
                  ...prev,
                  ponPortId: val,
                  oltId: picked?.oltId ? picked.oltId : prev.oltId,
                };
              })
            }
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="NONE" className="text-xs">{t("inventory.none_unassigned")}</SelectItem>
              {ponPorts.map((p) => (
                <SelectItem key={p.id} value={p.id} className="text-xs font-mono">
                  {p.oltCode ? `${p.oltCode} ` : ""}{p.portIndex}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    );
  }

  if (type === "ODP") {
    const odcs = extractList(odcsRaw);
    return (
      <div className="space-y-1.5">
        <Label className="text-xs font-medium">{t("inventory.parent_odc_select")}</Label>
        <Select
          value={formData.odcId}
          onValueChange={(val) => setFormData((prev) => ({ ...prev, odcId: val }))}
        >
          <SelectTrigger className="h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="NONE" className="text-xs">{t("inventory.none_unassigned")}</SelectItem>
            {odcs.map((c) => (
              <SelectItem key={c.id} value={c.id} className="text-xs font-mono">
                {c.code}{c.name ? ` — ${c.name}` : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }

  if (type === "CUSTOMER") {
    const odps = extractList(odpsRaw);
    return (
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">{t("inventory.parent_odp_select")}</Label>
          <Select
            value={formData.odpId}
            onValueChange={(val) => setFormData((prev) => ({ ...prev, odpId: val }))}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="NONE" className="text-xs">{t("inventory.none_unassigned")}</SelectItem>
              {odps.map((p) => (
                <SelectItem key={p.id} value={p.id} className="text-xs font-mono">
                  {p.code} ({p.usedPort ?? 0}/{p.totalPort ?? 16})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">{t("inventory.splitter_port_number")}</Label>
          <Input
            type="number"
            min={1}
            max={32}
            placeholder="1..16"
            value={formData.splitterPortNumber}
            onChange={(e) =>
              setFormData((prev) => ({ ...prev, splitterPortNumber: e.target.value }))
            }
            className="h-8 text-xs font-mono"
          />
        </div>
      </div>
    );
  }

  return null;
}
