import * as React from "react";
import { cn } from "../../utils";
import { Card } from "../card";

export type DonutProgressTone = "primary" | "neutral" | "destructive" | "muted";

export interface DonutProgressSegment {
  id: string;
  label: string;
  shortLabel?: string;
  count: number;
  percentage?: number;
  tone: DonutProgressTone;
}

export interface DonutProgressCardProps {
  title: string;
  centerValue: React.ReactNode;
  centerLabel?: React.ReactNode;
  segments: DonutProgressSegment[];
  glowingEffect?: boolean;
  className?: string;
}

const RADIUS = 32;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const TONE_CLASSES: Record<
  DonutProgressTone,
  { stroke: string; dot: string; badge: string }
> = {
  primary: {
    stroke: "text-primary",
    dot: "bg-primary",
    badge: "bg-primary/10 text-primary border-primary/25",
  },
  neutral: {
    stroke: "text-foreground/75",
    dot: "bg-foreground/75",
    badge: "bg-muted/70 text-foreground border-border/70",
  },
  destructive: {
    stroke: "text-destructive",
    dot: "bg-destructive",
    badge: "bg-destructive/10 text-destructive border-destructive/25",
  },
  muted: {
    stroke: "text-muted-foreground/35",
    dot: "bg-muted-foreground/45",
    badge: "bg-muted/40 text-muted-foreground border-border/50",
  },
};

/**
 * DonutProgressCard
 * Reusable interactive multi-segment donut gauge KPI card (Gateway Traffic Share pattern).
 * Features subtle ambient focal glow, recessed border-groove dividers, synchronized arc/legend hover,
 * and responsive horizontal balance matching sibling RichKpiCard / SummaryCard heights.
 */
export function DonutProgressCard({
  title,
  centerValue,
  centerLabel,
  segments,
  glowingEffect = true,
  className,
}: DonutProgressCardProps) {
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);

  const totalCount = React.useMemo(
    () => segments.reduce((sum, seg) => sum + Math.max(0, seg.count), 0),
    [segments]
  );

  const normalizedSegments = React.useMemo(() => {
    const denom = Math.max(totalCount, 1);
    let acc = 0;
    return segments.map((seg) => {
      const safeCount = Math.max(0, seg.count);
      const ratio = totalCount > 0 ? safeCount / denom : 0;
      const pct = seg.percentage ?? Math.round(ratio * 100);
      const len = ratio * CIRCUMFERENCE;
      const offset = acc * CIRCUMFERENCE;
      acc += ratio;
      const toneStyle = TONE_CLASSES[seg.tone];
      return {
        ...seg,
        count: safeCount,
        percentage: pct,
        strokeClass: toneStyle.stroke,
        dotClass: toneStyle.dot,
        badgeClass: toneStyle.badge,
        dashArray:
          len > 0 ? `${Math.max(len - 2.5, 0.5)} ${CIRCUMFERENCE}` : `0 ${CIRCUMFERENCE}`,
        dashOffset: -offset,
      };
    });
  }, [segments, totalCount]);

  const activeSeg = hoveredId
    ? normalizedSegments.find((s) => s.id === hoveredId) ?? null
    : null;

  return (
    <Card
      glowingEffect={glowingEffect}
      className={cn(
        "relative overflow-hidden p-4 bg-gradient-to-br from-primary/[0.06] via-card to-card border-primary/20 hover:border-primary/40 select-none transition-all",
        className
      )}
    >
      {/* Subtle ambient light silhouette behind the donut gauge for visual focus */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 -left-10 size-32 rounded-full bg-primary/15 blur-2xl opacity-70"
      />

      {/* Top Header Strip with Groove Divider */}
      <div className="relative flex items-center justify-between gap-2 pb-2 border-groove-b">
        <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-foreground/80 dark:text-muted-foreground truncate">
          {title}
        </span>
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-muted/60 text-foreground border border-border/60 shrink-0 tabular-nums">
          <span className="size-1.5 rounded-full bg-primary animate-pulse" />
          {centerValue}
        </span>
      </div>

      {/* Responsive Horizontal Body: Donut Left + Groove Divider + Interactive Legend Right */}
      <div className="relative pt-2.5 flex-1 flex flex-col @[235px]/card:flex-row items-center gap-3 min-w-0">
        <div
          className="relative size-[82px] shrink-0 flex items-center justify-center"
          role="img"
          aria-label={`${title}: ${String(centerValue)}`}
        >
          <svg viewBox="0 0 88 88" className="size-full -rotate-90 transform">
            <circle
              cx="44"
              cy="44"
              r={RADIUS}
              fill="transparent"
              stroke="currentColor"
              strokeWidth="8.5"
              className="text-muted/30"
            />
            {normalizedSegments.map((seg) => {
              if (seg.count <= 0) return null;
              const isHovered = hoveredId === seg.id;
              const isOtherHovered = Boolean(hoveredId && hoveredId !== seg.id);
              return (
                <circle
                  key={seg.id}
                  cx="44"
                  cy="44"
                  r={RADIUS}
                  fill="transparent"
                  stroke="currentColor"
                  strokeWidth={isHovered ? 11 : 8.5}
                  strokeDasharray={seg.dashArray}
                  strokeDashoffset={seg.dashOffset}
                  strokeLinecap="round"
                  className={cn(
                    seg.strokeClass,
                    "cursor-pointer transition-all duration-300",
                    isOtherHovered ? "opacity-35" : "opacity-100"
                  )}
                  onMouseEnter={() => setHoveredId(seg.id)}
                  onMouseLeave={() => setHoveredId(null)}
                />
              );
            })}
          </svg>

          <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
            <span className="text-base font-bold font-mono tracking-tight text-foreground tabular-nums leading-none">
              {activeSeg ? `${activeSeg.percentage}%` : centerValue}
            </span>
            {(activeSeg?.shortLabel || centerLabel) && (
              <span className="text-[9px] font-mono font-medium text-muted-foreground uppercase tracking-wider mt-0.5 max-w-[54px] truncate">
                {activeSeg ? activeSeg.shortLabel || activeSeg.label : centerLabel}
              </span>
            )}
          </div>
        </div>

        <div className="w-full @[235px]/card:w-auto flex-1 min-w-0 space-y-0.5 @[235px]/card:border-groove-l @[235px]/card:pl-2.5">
          {normalizedSegments.map((seg) => {
            const isHovered = hoveredId === seg.id;
            const isOtherHovered = Boolean(hoveredId && hoveredId !== seg.id);
            return (
              <div
                key={seg.id}
                onMouseEnter={() => setHoveredId(seg.id)}
                onMouseLeave={() => setHoveredId(null)}
                className={cn(
                  "flex items-center justify-between gap-1.5 px-1.5 py-0.5 rounded text-[11px] cursor-pointer transition-all",
                  isHovered ? "bg-muted/60" : "hover:bg-muted/40",
                  isOtherHovered ? "opacity-45" : "opacity-100"
                )}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={cn("size-1.5 rounded-full shrink-0", seg.dotClass)} />
                  <span className="truncate text-foreground/90">{seg.label}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                    {seg.count}
                  </span>
                  <span
                    className={cn(
                      "inline-flex items-center justify-center min-w-[30px] px-1 py-0 rounded text-[9px] font-mono font-semibold border tabular-nums",
                      seg.badgeClass
                    )}
                  >
                    {seg.percentage}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
}
