import * as React from "react";
import { Layers } from "lucide-react";
import { Button } from "@k2net/ui";
import {
  buildOfflinePmtilesStyle,
  getBasemapStyle,
  type BasemapMode,
  type StyleSpecification,
} from "@k2net/map";
import { useTranslation } from "@k2net/i18n";
import type { OfflinePmtilesArchiveEntry } from "../../lib/field-ops";

export type FieldBasemapPreset = "satellite-hybrid" | "satellite" | "streets" | "dark" | "light";

export const BASEMAP_STORAGE_KEY = "k2net_field_ops_basemap";

export function readInitialBasemap(resolvedTheme: string | undefined): FieldBasemapPreset {
  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem(BASEMAP_STORAGE_KEY);
      if (
        saved === "satellite-hybrid" ||
        saved === "satellite" ||
        saved === "streets" ||
        saved === "dark" ||
        saved === "light"
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
  }
  return resolvedTheme === "light" ? "light" : "satellite-hybrid";
}

function buildOfflineEmptyStyle(resolvedTheme: string | undefined): StyleSpecification {
  return {
    version: 8,
    name: "K2NET Offline Grid",
    sources: {},
    layers: [
      {
        id: "offline-bg",
        type: "background",
        paint: {
          "background-color": resolvedTheme === "light" ? "#f4f4f5" : "#18181b",
        },
      },
    ],
  };
}

export function buildFieldBasemapStyle(
  preset: FieldBasemapPreset,
  resolvedTheme: string | undefined,
  isOnline: boolean,
  offlineArchive: OfflinePmtilesArchiveEntry | null
): StyleSpecification {
  const theme: "dark" | "light" = resolvedTheme === "light" ? "light" : "dark";
  if (!isOnline) {
    if (offlineArchive) {
      return buildOfflinePmtilesStyle(offlineArchive.pmtilesUrl, theme, offlineArchive.maxZoom);
    }
    return buildOfflineEmptyStyle(resolvedTheme);
  }
  return getBasemapStyle({ mode: preset as BasemapMode, theme });
}

export function BasemapModeSwitcher({
  value,
  onChange,
}: {
  value: FieldBasemapPreset;
  onChange: (next: FieldBasemapPreset) => void;
}) {
  const { t } = useTranslation();
  const options: ReadonlyArray<
    readonly [
      FieldBasemapPreset,
      | "fieldOps.map_basemap_hybrid"
      | "fieldOps.map_basemap_satellite"
      | "fieldOps.map_basemap_streets"
      | "fieldOps.map_basemap_dark"
      | "fieldOps.map_basemap_light",
    ]
  > = [
    ["satellite-hybrid", "fieldOps.map_basemap_hybrid"],
    ["satellite", "fieldOps.map_basemap_satellite"],
    ["streets", "fieldOps.map_basemap_streets"],
    ["dark", "fieldOps.map_basemap_dark"],
    ["light", "fieldOps.map_basemap_light"],
  ];

  return (
    <div className="absolute top-2.5 left-2.5 z-10 flex flex-wrap items-center gap-1 rounded-md border border-border bg-card/90 backdrop-blur px-1.5 py-1 shadow-sm max-w-[calc(100%-3.5rem)]">
      <Layers className="size-3.5 text-muted-foreground mx-0.5 shrink-0" />
      {options.map(([key, labelKey]) => (
        <Button
          key={key}
          type="button"
          size="xs"
          variant={value === key ? "default" : "ghost"}
          className="h-6 px-2 text-[11px]"
          onClick={() => onChange(key)}
        >
          {t(labelKey)}
        </Button>
      ))}
    </div>
  );
}
