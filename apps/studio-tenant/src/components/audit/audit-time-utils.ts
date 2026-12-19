export interface ResolvedTimeRangeBounds {
  from?: Date;
  to?: Date;
  isHistorical: boolean;
}

const DEFAULT_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Resolves relative presets (15m, 30m, 1h, 3h, 12h, 24h, 7d, 14d, 30d, 60d, 90d,
 * or custom durations like 45m, 2h, 2w) into fresh live sliding windows (endDate omitted)
 * or explicit historical bounds (custom:<fromIso>_<toIso>).
 */
export function resolveTimeRangeBounds(rawTimeRange?: string): ResolvedTimeRangeBounds {
  const val = (rawTimeRange || "24h").trim();
  const now = Date.now();

  if (val.startsWith("custom:")) {
    const parts = val.substring(7).split("_");
    if (parts.length === 2) {
      const from = new Date(parts[0]);
      const to = new Date(parts[1]);
      if (!Number.isNaN(from.getTime()) && !Number.isNaN(to.getTime()) && to > from) {
        return { from, to, isHistorical: true };
      }
    }
  }

  const durationMatch = /^(\d+)\s*([mhdw])$/i.exec(val);
  if (durationMatch) {
    const amount = Number.parseInt(durationMatch[1], 10);
    const unit = durationMatch[2].toLowerCase();
    let ms = DEFAULT_WINDOW_MS;
    if (unit === "m") ms = amount * 60 * 1000;
    else if (unit === "h") ms = amount * 60 * 60 * 1000;
    else if (unit === "d") ms = amount * 24 * 60 * 60 * 1000;
    else if (unit === "w") ms = amount * 7 * 24 * 60 * 60 * 1000;

    return {
      from: new Date(now - Math.max(ms, 60 * 1000)),
      to: undefined, // Open upper bound so Live Tail always includes brand-new events
      isHistorical: ms > DEFAULT_WINDOW_MS,
    };
  }

  return {
    from: new Date(now - DEFAULT_WINDOW_MS),
    to: undefined,
    isHistorical: false,
  };
}
