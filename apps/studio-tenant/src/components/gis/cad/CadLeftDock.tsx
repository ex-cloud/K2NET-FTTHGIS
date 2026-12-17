import * as React from "react";
import {
  MousePointer2,
  SquareDashedMousePointer,
  Hand,
  Network,
  Building2,
  Milestone,
  GitMerge,
  Layers,
  Radio,
  Home,
  Pentagon,
  Square,
  Circle,
  Move,
  Scissors,
  Ruler,
  StickyNote,
  SquareDashed,
  ChevronRight,
} from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import type { CadTool } from "./cad-types";

interface DockToolOption {
  id: CadTool;
  label: string;
  shortcut?: string;
  icon: React.ReactNode;
}

interface DockGroup {
  key: string;
  label: string;
  options: DockToolOption[];
}

export function CadLeftDock({
  selectedTool,
  onSelectTool,
  readOnly = false,
}: {
  selectedTool: CadTool;
  onSelectTool: (tool: CadTool) => void;
  readOnly?: boolean;
}) {
  const { t } = useTranslation();
  const [openGroup, setOpenGroup] = React.useState<string | null>(null);
  const dockRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setOpenGroup(null);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, []);

  const groups: DockGroup[] = [
    {
      key: "select",
      label: t("gis.cad_dock_select"),
      options: [
        { id: "select", label: t("gis.cad_tool_select"), shortcut: "V", icon: <MousePointer2 className="size-4" /> },
        { id: "box_select", label: t("gis.cad_tool_box_select"), shortcut: "B", icon: <SquareDashedMousePointer className="size-4" /> },
        { id: "pan", label: t("gis.cad_tool_pan"), shortcut: "H", icon: <Hand className="size-4" /> },
      ],
    },
    {
      key: "cable",
      label: t("gis.cad_dock_cable"),
      options: [
        { id: "distribution", label: t("gis.cad_tool_distribution"), shortcut: "L", icon: <Network className="size-4" /> },
        { id: "feeder", label: t("gis.cad_tool_feeder"), shortcut: "F", icon: <Network className="size-4" /> },
        { id: "drop", label: t("gis.cad_tool_drop"), shortcut: "D", icon: <Network className="size-4" /> },
      ],
    },
    {
      key: "node",
      label: t("gis.cad_dock_node"),
      options: [
        { id: "pole", label: t("gis.cad_tool_pole"), shortcut: "P", icon: <Milestone className="size-4" /> },
        { id: "odp", label: t("gis.cad_tool_odp"), shortcut: "O", icon: <Radio className="size-4" /> },
        { id: "odc", label: t("gis.cad_tool_odc"), shortcut: "C", icon: <Layers className="size-4" /> },
        { id: "closure", label: t("gis.cad_tool_closure"), shortcut: "J", icon: <GitMerge className="size-4" /> },
        { id: "homepass", label: t("gis.cad_tool_homepass"), shortcut: "N", icon: <Home className="size-4" /> },
        { id: "pop", label: t("gis.cad_tool_pop"), shortcut: "K", icon: <Building2 className="size-4" /> },
      ],
    },
    {
      key: "shape",
      label: t("gis.cad_dock_shape"),
      options: [
        { id: "polygon", label: t("gis.cad_tool_polygon"), shortcut: "G", icon: <Pentagon className="size-4" /> },
        { id: "rectangle", label: t("gis.cad_tool_rectangle"), shortcut: "R", icon: <Square className="size-4" /> },
        { id: "circle", label: t("gis.cad_tool_circle"), shortcut: "Q", icon: <Circle className="size-4" /> },
      ],
    },
    {
      key: "modify",
      label: t("gis.cad_dock_modify"),
      options: [
        { id: "redline", label: t("gis.cad_tool_redline"), shortcut: "E", icon: <Move className="size-4" /> },
        { id: "split", label: t("gis.cad_tool_split"), shortcut: "X", icon: <Scissors className="size-4" /> },
      ],
    },
    {
      key: "measure",
      label: t("gis.cad_dock_measure"),
      options: [
        { id: "measure", label: t("gis.cad_tool_measure"), shortcut: "M", icon: <Ruler className="size-4" /> },
        { id: "measure_area", label: t("gis.cad_tool_measure_area"), shortcut: "Y", icon: <SquareDashed className="size-4" /> },
      ],
    },
    {
      key: "annotate",
      label: t("gis.cad_dock_annotate"),
      options: [
        { id: "annotation", label: t("gis.cad_tool_annotation"), shortcut: "A", icon: <StickyNote className="size-4" /> },
      ],
    },
  ];

  return (
    <div
      ref={dockRef}
      className="w-12 shrink-0 border-r border-border bg-card flex flex-col items-center py-2 gap-1.5 z-20"
    >
      {groups.map((group) => {
        const activeOpt = group.options.find((o) => o.id === selectedTool) || group.options[0];
        const isGroupActive = group.options.some((o) => o.id === selectedTool);
        const hasMultiple = group.options.length > 1;
        const isOpen = openGroup === group.key;
        const isDisabled = readOnly && group.key !== "select";

        return (
          <div key={group.key} className="relative">
            <button
              type="button"
              disabled={isDisabled}
              title={openGroup || isDisabled ? undefined : `${group.label}: ${activeOpt.label}${activeOpt.shortcut ? ` (${activeOpt.shortcut})` : ""}`}
              onClick={() => {
                if (readOnly) {
                  onSelectTool("pan");
                  setOpenGroup(null);
                  return;
                }
                if (hasMultiple) {
                  if (!isGroupActive) onSelectTool(activeOpt.id);
                  setOpenGroup(isOpen ? null : group.key);
                } else {
                  onSelectTool(activeOpt.id);
                  setOpenGroup(null);
                }
              }}
              className={`relative h-9 w-9 rounded-md flex items-center justify-center transition-colors border ${
                isDisabled
                  ? "opacity-40 cursor-not-allowed bg-background text-muted-foreground border-border"
                  : isGroupActive
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-muted-foreground border-border hover:bg-muted hover:text-foreground"
              }`}
            >
              {activeOpt.icon}
              {hasMultiple && (
                <ChevronRight className="size-2.5 absolute bottom-0.5 right-0.5 opacity-70" />
              )}
            </button>

            {hasMultiple && isOpen && !readOnly && (
              <div className="absolute left-full top-0 ml-2 w-48 rounded-lg border border-border bg-card p-1.5 shadow-md space-y-0.5 z-30">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {group.label}
                </div>
                {group.options.map((opt) => {
                  const isSel = opt.id === selectedTool;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onSelectTool(opt.id);
                        setOpenGroup(null);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-xs font-medium transition-colors ${
                        isSel
                          ? "bg-muted text-foreground"
                          : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span className="[&>svg]:size-3.5 shrink-0">{opt.icon}</span>
                        <span className="truncate">{opt.label}</span>
                      </span>
                      {opt.shortcut && (
                        <kbd className="text-[10px] font-mono px-1 py-0.5 rounded bg-background border border-border text-muted-foreground">
                          {opt.shortcut}
                        </kbd>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
