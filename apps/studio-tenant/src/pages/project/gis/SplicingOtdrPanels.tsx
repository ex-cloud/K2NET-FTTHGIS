import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  Card,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { GitMerge, Loader2, Lock, Radar, Sparkles, Upload } from "lucide-react";
import type { JointClosureRecord } from "../inventory/ClosureModals";

export interface CableOption {
  id: string;
  code: string;
  fiberCount?: number;
  lengthMeters?: number;
}

export interface FiberCoreItem {
  id: string;
  cableId: string;
  cableCode: string;
  coreNumber: number;
  status: string;
  color: string;
  attenuationDb?: number;
}

export interface FiberSpliceItem {
  id: string;
  fromCoreId: string;
  toCoreId: string;
  jointClosureId?: string | null;
  jointClosureCode?: string | null;
  spliceType: string;
  lossDb?: number | null;
  notes?: string;
  fromCoreName?: string;
  toCoreName?: string;
}

export interface OtdrTraceItem {
  id: string;
  cableId: string;
  cableCode?: string;
  traceFilename?: string;
  sorFormatVersion?: string;
  wavelengthNm?: number;
  faultDistanceMeters: number;
  cableLengthMeters?: number;
  totalLossDb?: number | null;
  reflectanceDb?: number | null;
  faultLat?: number | null;
  faultLng?: number | null;
  nearestPoleCode?: string | null;
  nearestClosureCode?: string | null;
  status: string;
  linkedTaskId?: string | null;
}

const TIA_HEX: Record<string, string> = {
  Blue: "#3b82f6",
  Orange: "#f97316",
  Green: "#22c55e",
  Brown: "#78350f",
  Slate: "#64748b",
  White: "#e4e4e7",
  Red: "#ef4444",
  Black: "#18181b",
  Yellow: "#eab308",
  Violet: "#a855f7",
  Rose: "#ec4899",
  Aqua: "#06b6d4",
};

export function SplicingComposerCard({
  closures,
  cables,
  selectedClosureId,
  onSelectClosure,
  sourceCableId,
  onSelectSourceCable,
  targetCableId,
  onSelectTargetCable,
  sourceCores,
  targetCores,
  canManage,
  isGenerating,
  isSplicing,
  onGenerateCores,
  onCreateSplice,
}: {
  closures: JointClosureRecord[];
  cables: CableOption[];
  selectedClosureId: string;
  onSelectClosure: (id: string) => void;
  sourceCableId: string;
  onSelectSourceCable: (id: string) => void;
  targetCableId: string;
  onSelectTargetCable: (id: string) => void;
  sourceCores: FiberCoreItem[];
  targetCores: FiberCoreItem[];
  canManage: boolean;
  isGenerating: boolean;
  isSplicing: boolean;
  onGenerateCores: (cableIds: string[]) => void;
  onCreateSplice: (payload: {
    fromCoreId: string;
    toCoreId: string;
    jointClosureId?: string;
    spliceType: string;
    lossDb: number;
  }) => void;
}) {
  const { t } = useTranslation();
  const [fromCoreId, setFromCoreId] = React.useState("");
  const [toCoreId, setToCoreId] = React.useState("");
  const [spliceType, setSpliceType] = React.useState("FUSION");
  const [lossDb, setLossDb] = React.useState("0.05");

  const availableSource = React.useMemo(
    () => sourceCores.filter((c) => c.status === "AVAILABLE"),
    [sourceCores]
  );
  const availableTarget = React.useMemo(
    () => targetCores.filter((c) => c.status === "AVAILABLE"),
    [targetCores]
  );

  return (
    <Card className="p-4 border-border/60 bg-card space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="space-y-1">
          <Label className="text-xs">{t("gis.splicing_select_closure")}</Label>
          <Select value={selectedClosureId} onValueChange={onSelectClosure}>
            <SelectTrigger className="h-8 text-xs font-mono">
              <SelectValue placeholder={t("gis.splicing_select_closure")} />
            </SelectTrigger>
            <SelectContent>
              {closures.map((jc) => (
                <SelectItem key={jc.id} value={jc.id} className="text-xs font-mono">
                  {jc.code} — {jc.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Label className="text-xs">{t("gis.splicing_source_cable")}</Label>
            {canManage && sourceCableId && sourceCores.length === 0 && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={isGenerating}
                onClick={() => {
                  const missing: string[] = [sourceCableId];
                  if (targetCableId && targetCores.length === 0) missing.push(targetCableId);
                  onGenerateCores(missing);
                }}
                className="h-5 px-2 text-[10px] gap-1"
              >
                <Sparkles className="size-2.5" />
                {t("gis.splicing_generate_cores")}
              </Button>
            )}
          </div>
          <Select value={sourceCableId} onValueChange={(v) => { setFromCoreId(""); onSelectSourceCable(v); }}>
            <SelectTrigger className="h-8 text-xs font-mono">
              <SelectValue placeholder={t("gis.splicing_source_cable")} />
            </SelectTrigger>
            <SelectContent>
              {cables.map((c) => (
                <SelectItem key={c.id} value={c.id} className="text-xs font-mono">
                  {c.code} ({c.fiberCount || 24}c)
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Label className="text-xs">{t("gis.splicing_target_cable")}</Label>
            {canManage && targetCableId && targetCores.length === 0 && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={isGenerating}
                onClick={() => {
                  const missing: string[] = [targetCableId];
                  if (sourceCableId && sourceCores.length === 0) missing.push(sourceCableId);
                  onGenerateCores(missing);
                }}
                className="h-5 px-2 text-[10px] gap-1"
              >
                <Sparkles className="size-2.5" />
                {t("gis.splicing_generate_cores")}
              </Button>
            )}
          </div>
          <Select value={targetCableId} onValueChange={(v) => { setToCoreId(""); onSelectTargetCable(v); }}>
            <SelectTrigger className="h-8 text-xs font-mono">
              <SelectValue placeholder={t("gis.splicing_target_cable")} />
            </SelectTrigger>
            <SelectContent>
              {cables.map((c) => (
                <SelectItem key={c.id} value={c.id} className="text-xs font-mono">
                  {c.code} ({c.fiberCount || 24}c)
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
        <div className="space-y-1">
          <Label className="text-xs">{t("gis.splicing_source_core")}</Label>
          <Select value={fromCoreId} onValueChange={setFromCoreId}>
            <SelectTrigger className="h-8 text-xs font-mono">
              <SelectValue placeholder="Core #" />
            </SelectTrigger>
            <SelectContent>
              {availableSource.map((core) => (
                <SelectItem key={core.id} value={core.id} className="text-xs font-mono">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full border border-border" style={{ backgroundColor: TIA_HEX[core.color] || "#71717a" }} />
                    #{core.coreNumber} {core.color}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label className="text-xs">{t("gis.splicing_target_core")}</Label>
          <Select value={toCoreId} onValueChange={setToCoreId}>
            <SelectTrigger className="h-8 text-xs font-mono">
              <SelectValue placeholder="Core #" />
            </SelectTrigger>
            <SelectContent>
              {availableTarget.map((core) => (
                <SelectItem key={core.id} value={core.id} className="text-xs font-mono">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full border border-border" style={{ backgroundColor: TIA_HEX[core.color] || "#71717a" }} />
                    #{core.coreNumber} {core.color}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label className="text-xs">{t("gis.splicing_type")}</Label>
          <Select value={spliceType} onValueChange={setSpliceType}>
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="FUSION" className="text-xs">FUSION</SelectItem>
              <SelectItem value="MECHANICAL" className="text-xs">MECHANICAL</SelectItem>
              <SelectItem value="CONNECTOR" className="text-xs">CONNECTOR</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label className="text-xs">{t("gis.splicing_loss_db")}</Label>
          <Input
            type="number"
            step="0.01"
            min="0"
            value={lossDb}
            onChange={(e) => setLossDb(e.target.value)}
            className="h-8 text-xs font-mono"
          />
        </div>

        <Button
          type="button"
          size="sm"
          disabled={!canManage || isSplicing || !fromCoreId || !toCoreId}
          onClick={() => {
            onCreateSplice({
              fromCoreId,
              toCoreId,
              jointClosureId: selectedClosureId || undefined,
              spliceType,
              lossDb: Number.parseFloat(lossDb) || 0.05,
            });
            setFromCoreId("");
            setToCoreId("");
          }}
          className="h-8 px-3 text-xs font-medium gap-1.5"
        >
          {isSplicing ? <Loader2 className="size-3.5 animate-spin" /> : <GitMerge className="size-3.5" />}
          {t("gis.splicing_create_btn")}
        </Button>
      </div>
    </Card>
  );
}

export function OtdrAnalyzerCard({
  cables,
  unlocked,
  canAnalyze,
  isAnalyzing,
  onAnalyze,
}: {
  cables: CableOption[];
  unlocked: boolean;
  canAnalyze: boolean;
  isAnalyzing: boolean;
  onAnalyze: (form: FormData) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [cableId, setCableId] = React.useState("");
  const [distanceMeters, setDistanceMeters] = React.useState("");
  const [wavelengthNm, setWavelengthNm] = React.useState("1550");
  const [file, setFile] = React.useState<File | null>(null);

  if (!unlocked) {
    return (
      <Card className="p-6 border-border/60 bg-card flex flex-col items-center text-center gap-3">
        <Lock className="size-7 text-muted-foreground" />
        <p className="text-xs text-muted-foreground max-w-md">{t("gis.otdr_upgrade_required")}</p>
        <Button
          size="sm"
          onClick={() => void navigate({ to: "/billing/marketplace" })}
          className="h-7 px-2.5 text-xs font-medium"
        >
          {t("nav.billing_marketplace")}
        </Button>
      </Card>
    );
  }

  const handleRun = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cableId || (!file && !distanceMeters)) return;
    const fd = new FormData();
    fd.append("cableId", cableId);
    if (distanceMeters) fd.append("faultDistanceMeters", distanceMeters);
    if (wavelengthNm) fd.append("wavelengthNm", wavelengthNm);
    if (file) fd.append("file", file);
    onAnalyze(fd);
  };

  return (
    <Card className="p-4 border-border/60 bg-card">
      <form onSubmit={handleRun} className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
        <div className="space-y-1">
          <Label className="text-xs">{t("gis.otdr_cable_select")}</Label>
          <Select value={cableId} onValueChange={setCableId}>
            <SelectTrigger className="h-8 text-xs font-mono">
              <SelectValue placeholder={t("gis.otdr_cable_select")} />
            </SelectTrigger>
            <SelectContent>
              {cables.map((c) => (
                <SelectItem key={c.id} value={c.id} className="text-xs font-mono">
                  {c.code} ({Math.round(c.lengthMeters || 0)}m)
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label className="text-xs">{t("gis.otdr_distance_m")}</Label>
          <Input
            type="number"
            step="0.1"
            min="1"
            placeholder="e.g. 420"
            value={distanceMeters}
            onChange={(e) => setDistanceMeters(e.target.value)}
            className="h-8 text-xs font-mono"
          />
        </div>

        <div className="space-y-1">
          <Label className="text-xs">{t("gis.otdr_wavelength_nm")}</Label>
          <Select value={wavelengthNm} onValueChange={setWavelengthNm}>
            <SelectTrigger className="h-8 text-xs font-mono">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1310" className="text-xs font-mono">1310 nm</SelectItem>
              <SelectItem value="1550" className="text-xs font-mono">1550 nm</SelectItem>
              <SelectItem value="1625" className="text-xs font-mono">1625 nm (Live)</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label className="text-xs">{t("gis.otdr_sor_file")}</Label>
          <label className="h-8 px-2.5 rounded-md border border-input bg-background flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer truncate">
            <Upload className="size-3.5 shrink-0" />
            <span className="truncate">{file ? file.name : ".sor (Telcordia)"}</span>
            <input
              type="file"
              accept=".sor,.SOR"
              className="hidden"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </label>
        </div>

        <Button
          type="submit"
          size="sm"
          disabled={!canAnalyze || isAnalyzing || !cableId || (!file && !distanceMeters)}
          className="h-8 px-3 text-xs font-medium gap-1.5"
        >
          {isAnalyzing ? <Loader2 className="size-3.5 animate-spin" /> : <Radar className="size-3.5" />}
          {t("gis.otdr_run_btn")}
        </Button>
      </form>
      <div className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
        <Badge variant="outline" className="text-[10px] font-mono">SR-4731 + ST_LineInterpolatePoint</Badge>
        <span>{t("gis.otdr_upload_sor")}</span>
      </div>
    </Card>
  );
}
