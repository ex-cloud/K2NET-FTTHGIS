import React from "react";
import {
  AreaChart, Area, LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Legend,
} from "recharts";
import { Card } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { ChartPoint } from "@/hooks/useDbObservability";

export function CustomTooltip({
  active, payload, label, unit = "",
}: {
  active?: boolean;
  payload?: Array<{ name: string; value: number; color: string }>;
  label?: string;
  unit?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-card border border-border rounded-lg px-3 py-2 shadow-lg text-xs">
      <p className="text-foreground/75 dark:text-muted-foreground mb-1.5 font-mono">{label}</p>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full shrink-0" style={{ background: p.color }} />
          <span className="text-foreground/75 dark:text-muted-foreground">{p.name}:</span>
          <span className="font-semibold text-foreground">{p.value}{unit}</span>
        </div>
      ))}
    </div>
  );
}

export function ChartCard({
  title, children, source,
}: {
  title: string;
  children: React.ReactNode;
  source?: string;
}) {
  return (
    <Card className="p-5 flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {source && (
          <span className="text-[10px] font-mono text-foreground/75 dark:text-muted-foreground/70 bg-muted px-1.5 py-0.5 rounded">
            {source}
          </span>
        )}
      </div>
      {children}
    </Card>
  );
}

export function DatabaseChartsSection({
  charts,
}: {
  charts: {
    connections: ChartPoint[];
    cacheHit: ChartPoint[];
    dbSizes: ChartPoint[];
  };
}) {
  const { t } = useTranslation();

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      {/* 1. PostgreSQL Connection Pool (Real pg_stat_activity) */}
      <ChartCard
        title={t("observability.db_chart_connections_title")}
        source={t("observability.db_chart_connections_source")}
      >
        <ResponsiveContainer width="100%" height={200}>
          <AreaChart data={charts.connections} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="connActive" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.4} />
                <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0.05} />
              </linearGradient>
              <linearGradient id="connIdle" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--chart-2)" stopOpacity={0.35} />
                <stop offset="95%" stopColor="var(--chart-2)" stopOpacity={0.05} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.5} />
            <XAxis dataKey="time" tick={{ fontSize: 9, fill: "var(--muted-foreground)" }} tickLine={false} interval="preserveStartEnd" />
            <YAxis tick={{ fontSize: 9, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} width={32} />
            <Tooltip content={<CustomTooltip />} />
            <Legend wrapperStyle={{ fontSize: 10 }} />
            <Area type="monotone" dataKey="active" name={t("observability.db_series_active")} stackId="1" stroke="var(--chart-1)" fill="url(#connActive)" strokeWidth={1.5} dot={false} />
            <Area type="monotone" dataKey="idle" name={t("observability.db_series_idle")} stackId="1" stroke="var(--chart-2)" fill="url(#connIdle)" strokeWidth={1.5} dot={false} />
            <Area type="monotone" dataKey="idleInTx" name={t("observability.db_series_idle_in_tx")} stackId="1" stroke="var(--chart-3)" fill="transparent" strokeWidth={1.5} strokeDasharray="4 2" dot={false} />
          </AreaChart>
        </ResponsiveContainer>
      </ChartCard>

      {/* 2. PostgreSQL Buffer Cache Hit Rate (Real pg_stat_database) */}
      <ChartCard
        title={t("observability.db_chart_cache_hit_title")}
        source={t("observability.db_chart_cache_hit_source")}
      >
        <ResponsiveContainer width="100%" height={200}>
          <AreaChart data={charts.cacheHit} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="cacheHitGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--chart-2)" stopOpacity={0.4} />
                <stop offset="95%" stopColor="var(--chart-2)" stopOpacity={0.05} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.5} />
            <XAxis dataKey="time" tick={{ fontSize: 9, fill: "var(--muted-foreground)" }} tickLine={false} interval="preserveStartEnd" />
            <YAxis tick={{ fontSize: 9, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} unit="%" domain={[0, 100]} width={40} />
            <Tooltip content={<CustomTooltip unit="%" />} />
            <Area type="monotone" dataKey="cacheHit" name={t("observability.db_series_cache_hit")} stroke="var(--chart-2)" fill="url(#cacheHitGrad)" strokeWidth={1.5} dot={false} />
          </AreaChart>
        </ResponsiveContainer>
      </ChartCard>

      {/* 3. Database & WAL Storage Size (Real pg_database_size) */}
      <ChartCard
        title={t("observability.db_chart_storage_title")}
        source={t("observability.db_chart_storage_source")}
      >
        <ResponsiveContainer width="100%" height={200}>
          <LineChart data={charts.dbSizes} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.5} />
            <XAxis dataKey="time" tick={{ fontSize: 9, fill: "var(--muted-foreground)" }} tickLine={false} interval="preserveStartEnd" />
            <YAxis tick={{ fontSize: 9, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} unit=" MB" width={52} />
            <Tooltip content={<CustomTooltip unit=" MB" />} />
            <Legend wrapperStyle={{ fontSize: 10 }} />
            <Line type="monotone" dataKey="totalMb" name={t("observability.db_series_total_db")} stroke="var(--chart-1)" strokeWidth={1.5} dot={false} />
            <Line type="monotone" dataKey="walMb" name={t("observability.db_series_wal")} stroke="var(--chart-3)" strokeWidth={1.5} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>
    </div>
  );
}
