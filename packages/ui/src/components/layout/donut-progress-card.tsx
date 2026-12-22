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

const RADIUS = 34;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const TONE_CLASSES: Record<DonutProgressTone, { stroke: string; dot: string }> = {
  primary: { stroke: "text-primary", dot: "bg-primary" },
  neutral: { stroke: "text-foreground/70", dot: "bg-foreground/70" },
  destructive: { stroke: "text-destructive", dot: "bg-destructive" },
  muted: { stroke: "text-muted-foreground/35", dot: "bg-muted-foreground/40" },
};

/**
 * DonutProgressCard
 * Reusable interactive multi-segment donut gauge KPI card (Gateway Traffic Share pattern).
 * Uses Monochrome Enterprise semantic tokens with synchronized hover between arcs and legend.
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
        dashArray: len > 0 ? `${Math.max(len - 2.5, 0.5)} ${CIRCUMFERENCE}` : `0 ${CIRCUMFERENCE}`,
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
        "p-4 bg-card border-border flex items-center justify-between gap-3 select-none",
        className
      )}
    >
      {/* Left: Interactive Multi-Segment Donut Ring */}
      <div
        className="relative size-[88px] shrink-0 flex items-center justify-center"
        role="img"
        aria-label={`${title}: ${String(centerValue)}`}
      >
        <svg viewBox="0 0 92 92" className="size-full -rotate-90 transform">
          <circle
            cx="46"
            cy="46"
            r={RADIUS}
            fill="transparent"
            stroke="currentColor"
            strokeWidth="9"
            className="text-muted/30"
          />
          {normalizedSegments.map((seg) => {
            if (seg.count <= 0) return null;
            const isHovered = hoveredId === seg.id;
            const isOtherHovered = Boolean(hoveredId && hoveredId !== seg.id);
            return (
              <circle
                key={seg.id}
                cx="46"
                cy="46"
                r={RADIUS}
                fill="transparent"
                stroke="currentColor"
                strokeWidth={isHovered ? 11.5 : 9}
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
            <span className="text-[9px] font-mono font-medium text-muted-foreground uppercase tracking-wider mt-0.5 max-w-[60px] truncate">
              {activeSeg ? activeSeg.shortLabel || activeSeg.label : centerLabel}
            </span>
          )}
        </div>
      </div>

      {/* Right: Interactive Compact Breakdown Legend */}
      <div className="flex-1 min-w-0 space-y-1">
        <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-muted-foreground truncate pb-0.5">
          {title}
        </div>
        {normalizedSegments.map((seg) => {
          const isHovered = hoveredId === seg.id;
          const isOtherHovered = Boolean(hoveredId && hoveredId !== seg.id);
          return (
            <div
              key={seg.id}
              onMouseEnter={() => setHoveredId(seg.id)}
              onMouseLeave={() => setHoveredId(null)}
              className={cn(
                "flex items-center justify-between gap-2 px-1.5 py-0.5 rounded text-[11px] cursor-pointer transition-all",
                isHovered ? "bg-muted/60" : "hover:bg-muted/40",
                isOtherHovered ? "opacity-45" : "opacity-100"
              )}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className={cn("size-1.5 rounded-full shrink-0", seg.dotClass)} />
                <span className="truncate text-foreground/90">{seg.label}</span>
              </div>
              <span className="font-mono text-[10px] font-semibold text-muted-foreground tabular-nums shrink-0">
                {seg.count}
              </span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
