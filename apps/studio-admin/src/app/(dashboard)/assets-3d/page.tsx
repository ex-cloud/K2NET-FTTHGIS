import React, { useState, useEffect, useMemo, useCallback } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DataTable,
  DataTableColumnHeader,
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  EnterpriseToolbar,
  RichKpiCard,
  PebbleBotSvg,
  LinearIsometricShowcase,
  ISOMETRIC_FIGURES_LIST,
  useViewMode,
  type IsometricFigureMeta,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  Bot,
  Box,
  Check,
  LogIn,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { useUIStore, type LoginHeroFigureId } from "@/store/ui-store";
import { useSystemSettings } from "@/hooks/useSystemSettings";

export default function Assets3DPage() {
  const { t } = useTranslation();
  const activeLoginHeroId =
    useUIStore((state) => state.activeLoginHeroId) || "fig-07";
  const setActiveLoginHeroId = useUIStore(
    (state) => state.setActiveLoginHeroId
  );

  const { settings, updateSettings } = useSystemSettings();
  const [previewKey, setPreviewKey] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTag, setSelectedTag] = useState("ALL");
  const [compactView, setCompactView] = useState(false);

  const [viewMode, setViewMode] = useViewMode({
    storageKey: "k2net_view_assets_3d",
    defaultMode: "grid",
    allowedModes: ["grid", "table"] as const,
  });

  // Sync with live PostgreSQL system_settings (GET /api/v1/system/settings)
  useEffect(() => {
    const remoteHeroId = settings.find(
      (s) => s.key === "active_login_hero_id"
    )?.value;
    if (
      remoteHeroId &&
      remoteHeroId !== activeLoginHeroId &&
      ISOMETRIC_FIGURES_LIST.some((fig) => fig.id === remoteHeroId)
    ) {
      setActiveLoginHeroId(remoteHeroId as LoginHeroFigureId);
    }
  }, [settings, activeLoginHeroId, setActiveLoginHeroId]);

  const handleSetLoginHero = useCallback(
    async (id: string, title: string) => {
      const heroId = id as LoginHeroFigureId;
      setActiveLoginHeroId(heroId);

      try {
        localStorage.setItem("k2net_active_login_hero", heroId);
        localStorage.setItem("k2net_login_hero_variant", heroId);
        localStorage.setItem("k2net_login_3d_variant", heroId);
        const stored = localStorage.getItem("ftth-ui-settings");
        const obj = stored ? JSON.parse(stored) : { state: {} };
        obj.state = { ...obj.state, activeLoginHeroId: heroId };
        localStorage.setItem("ftth-ui-settings", JSON.stringify(obj));
      } catch {
        // Ignored: LocalStorage might be disabled or full
      }

      try {
        const hostname = window.location.hostname;
        const isKduaNet = hostname.endsWith("kdua.net");
        if (isKduaNet) {
          document.cookie = `k2net_global_login_hero=${heroId}; domain=.kdua.net; path=/; max-age=31536000; SameSite=Lax`;
        }
        document.cookie = `k2net_global_login_hero=${heroId}; path=/; max-age=31536000; SameSite=Lax`;
      } catch {
        // Ignored: Cookies might be restricted
      }

      // Persist to PostgreSQL via live Spring Boot SystemSettingController
      try {
        await updateSettings({ active_login_hero_id: heroId });
      } catch {
        // Best-effort fallback if user has read-only system.settings permission
      }

      window.dispatchEvent(new Event("storage"));

      toast.success(t("ai.assets3d_toast_updated", { title }), {
        description: t("ai.assets3d_toast_updated_desc"),
      });
    },
    [setActiveLoginHeroId, updateSettings, t]
  );

  const tags = useMemo(
    () => Array.from(new Set(ISOMETRIC_FIGURES_LIST.map((item) => item.tag))),
    []
  );

  const filteredFigures = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ISOMETRIC_FIGURES_LIST.filter((item) => {
      if (selectedTag !== "ALL" && item.tag !== selectedTag) return false;
      if (!q) return true;
      return (
        item.fig.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        item.tag.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.desc.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, selectedTag]);

  const columns = useMemo<ColumnDef<IsometricFigureMeta>[]>(
    () => [
      {
        accessorKey: "fig",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("ai.assets3d_col_figure")}
          />
        ),
        cell: ({ row }) => (
          <div className="flex flex-col">
            <span className="text-xs font-mono font-bold text-foreground">
              {row.original.fig}
            </span>
            <code className="text-[10px] font-mono text-muted-foreground">
              {row.original.id}
            </code>
          </div>
        ),
      },
      {
        accessorKey: "tag",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("ai.assets3d_col_tag")}
          />
        ),
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className="text-[10px] font-mono border-border text-muted-foreground"
          >
            {row.original.tag}
          </Badge>
        ),
      },
      {
        accessorKey: "title",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("ai.assets3d_col_title")}
          />
        ),
        cell: ({ row }) => (
          <div className="max-w-md">
            <div className="text-xs font-semibold text-foreground">
              {row.original.title}
            </div>
            <p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5">
              {row.original.desc}
            </p>
          </div>
        ),
      },
      {
        id: "status",
        header: () => <span>{t("ai.assets3d_col_status")}</span>,
        cell: ({ row }) => {
          const isActive = activeLoginHeroId === row.original.id;
          return isActive ? (
            <Badge
              variant="outline"
              className="text-[10px] font-mono border-primary/40 bg-primary/10 text-primary gap-1"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
              {t("ai.assets3d_status_active")}
            </Badge>
          ) : (
            <Badge
              variant="outline"
              className="text-[10px] font-mono border-border text-muted-foreground"
            >
              {t("ai.assets3d_status_available")}
            </Badge>
          );
        },
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        cell: ({ row }) => {
          const item = row.original;
          const isActive = activeLoginHeroId === item.id;
          return (
            <div className="flex justify-end">
              <Button
                size="xs"
                variant={isActive ? "secondary" : "outline"}
                disabled={isActive}
                onClick={() => handleSetLoginHero(item.id, item.title)}
                className="h-6 px-2 text-[11px] gap-1 cursor-pointer"
              >
                {isActive
                  ? t("ai.assets3d_status_active")
                  : t("ai.assets3d_btn_set_hero")}
              </Button>
            </div>
          );
        },
      },
    ],
    [activeLoginHeroId, handleSetLoginHero, t]
  );

  const hasActiveFilters = Boolean(
    searchQuery.trim() || selectedTag !== "ALL"
  );

  return (
    <EnterpriseCommandCenterShell
      icon={<Box className="h-5 w-5" />}
      title={t("ai.assets3d_title")}
      description={t("ai.assets3d_subtitle")}
      compactView={compactView}
      metaChips={[
        {
          label: t("ai.assets3d_kpi_figures"),
          count: ISOMETRIC_FIGURES_LIST.length,
        },
        {
          label: t("ai.assets3d_kpi_active_hero"),
          count: activeLoginHeroId.toUpperCase(),
        },
        {
          label: t("ai.assets3d_mascot_title"),
          count: t("ai.assets3d_mascot_active"),
          variant: "muted",
        },
      ]}
      kpiGrid={
        <EnterpriseKpiGrid columns={3}>
          <RichKpiCard
            title={t("ai.assets3d_kpi_figures")}
            icon={<Box className="size-3.5" />}
            value={ISOMETRIC_FIGURES_LIST.length}
            subValue="FIG 0.1–0.7"
            description={t("ai.assets3d_kpi_figures_sub")}
          />
          <RichKpiCard
            title={t("ai.assets3d_kpi_active_hero")}
            icon={<LogIn className="size-3.5" />}
            value={activeLoginHeroId.toUpperCase()}
            subValue={t("common.active")}
            description={t("ai.assets3d_kpi_active_hero_sub")}
          />
          <RichKpiCard
            title={t("ai.assets3d_kpi_mascot")}
            icon={<Bot className="size-3.5" />}
            value="Pebble Bot"
            subValue={t("ai.assets3d_mascot_active")}
            description={t("ai.assets3d_kpi_mascot_sub")}
          />
        </EnterpriseKpiGrid>
      }
      toolbar={
        <EnterpriseToolbar
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={t("ai.assets3d_search_placeholder")}
          clearSearchLabel={t("common.clear_search")}
          hasActiveFilters={hasActiveFilters}
          onResetFilters={() => {
            setSearchQuery("");
            setSelectedTag("ALL");
          }}
          resetLabel={t("common.reset")}
          compactView={compactView}
          onToggleCompactView={() => setCompactView((v) => !v)}
          compactViewLabel={
            compactView
              ? t("common.show_kpi_strip")
              : t("common.hide_kpi_strip")
          }
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          viewModes={["grid", "table"] as const}
          viewModeLabels={{
            grid: t("common.view_mode_grid"),
            table: t("common.view_mode_table"),
          }}
          filters={
            <select
              value={selectedTag}
              onChange={(e) => setSelectedTag(e.target.value)}
              className="h-7 rounded-md border border-border/80 bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-medium cursor-pointer"
            >
              <option value="ALL">{t("ai.assets3d_filter_all_tags")}</option>
              {tags.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          }
          secondaryActions={
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPreviewKey((k) => k + 1)}
              className="h-7 px-2.5 text-xs font-medium gap-1.5 cursor-pointer"
            >
              <RotateCcw className="size-3.5 text-muted-foreground" />
              {t("ai.assets3d_reset_viewport")}
            </Button>
          }
        />
      }
    >
      <div className="space-y-6">
        {/* Companion Mascot Showcase */}
        <div className="px-4 md:px-6 pt-4 md:pt-6">
          <Card className="border-border bg-card overflow-hidden">
            <CardHeader className="border-b border-border/60 pb-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-1">
                  <Badge
                    variant="secondary"
                    className="text-[10px] font-mono uppercase tracking-wider text-primary border border-primary/30 bg-primary/5"
                  >
                    {t("ai.assets3d_mascot_badge")}
                  </Badge>
                  <CardTitle className="text-base font-bold tracking-tight text-foreground flex items-center gap-2">
                    <Bot className="size-4 text-primary" />
                    <span>{t("ai.assets3d_mascot_title")}</span>
                  </CardTitle>
                  <CardDescription className="text-xs text-muted-foreground">
                    {t("ai.assets3d_mascot_desc")}
                  </CardDescription>
                </div>
                <Badge
                  variant="outline"
                  className="border-primary/40 bg-primary/10 text-primary gap-1.5 px-2.5 py-0.5 font-mono text-[10px] w-fit"
                >
                  <Sparkles className="size-3" />
                  <span>{t("ai.assets3d_mascot_active")}</span>
                </Badge>
              </div>
            </CardHeader>

            <CardContent className="p-4 md:p-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-center">
                <div className="relative h-[180px] flex items-center justify-center rounded-xl bg-muted/40 border border-border/60 overflow-hidden">
                  <PebbleBotSvg
                    key={`peb-showcase-${previewKey}`}
                    size="md"
                    interactive={true}
                  />
                </div>

                <div className="md:col-span-2 space-y-2.5">
                  <h4 className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                    {t("ai.assets3d_mascot_caps")}
                  </h4>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-foreground/85">
                    <li className="flex items-start gap-2">
                      <Check className="size-3.5 text-primary shrink-0 mt-0.5" />
                      <span>{t("ai.assets3d_cap_gaze")}</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="size-3.5 text-primary shrink-0 mt-0.5" />
                      <span>{t("ai.assets3d_cap_ears")}</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="size-3.5 text-primary shrink-0 mt-0.5" />
                      <span>{t("ai.assets3d_cap_bounce")}</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="size-3.5 text-primary shrink-0 mt-0.5" />
                      <span>{t("ai.assets3d_cap_ceramic")}</span>
                    </li>
                  </ul>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Isometric Figures Gallery (Grid or Table) */}
        {viewMode === "table" ? (
          <div className="border-t border-border/60">
            <DataTable
              columns={columns}
              data={filteredFigures}
              density="compact"
              showPagination
              pageSize={10}
              containerClassName="border-0 rounded-none shadow-none bg-transparent"
              emptyState={{
                icon: <Box className="size-8 text-muted-foreground/50" />,
                title: t("common.no_results"),
              }}
            />
          </div>
        ) : (
          <div className="px-4 md:px-6 pb-6">
            {filteredFigures.length === 0 ? (
              <div className="py-12 text-center flex flex-col items-center justify-center gap-2">
                <Box className="size-8 text-muted-foreground/50" />
                <p className="text-sm font-semibold text-foreground">
                  {t("common.no_results")}
                </p>
              </div>
            ) : (
              <LinearIsometricShowcase
                items={filteredFigures}
                activeHeroId={activeLoginHeroId}
                onSetLoginHero={handleSetLoginHero}
                activeLabel={t("ai.assets3d_status_active")}
                setHeroLabel={t("ai.assets3d_btn_set_hero")}
              />
            )}
          </div>
        )}
      </div>
    </EnterpriseCommandCenterShell>
  );
}
