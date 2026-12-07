import * as React from "react";

/**
 * Canonical view modes supported across K2NET FTTH GIS collection surfaces (ADR-0037).
 */
export type EnterpriseViewMode =
  | "table"
  | "card"
  | "grid"
  | "list"
  | "kanban"
  | "timeline";

export interface UseViewModeOptions<T extends EnterpriseViewMode> {
  /** Stable namespaced storage key, e.g. "k2net.view.admin.permissions" */
  storageKey: string;
  /** Default mode when no valid persisted/URL mode exists */
  defaultMode: T;
  /** Strict allow-list of valid modes for this page */
  allowedModes: readonly T[];
  /** Optional query param name to read initial preference from (e.g. "view") */
  queryParam?: string;
}

function isAllowedMode<T extends EnterpriseViewMode>(
  value: string | null | undefined,
  allowedModes: readonly T[]
): value is T {
  return Boolean(value && (allowedModes as readonly string[]).includes(value));
}

/**
 * Persists a page's active collection view mode in localStorage with strict allow-list
 * validation (stores only UI layout enum, never PII or secrets).
 */
export function useViewMode<T extends EnterpriseViewMode>({
  storageKey,
  defaultMode,
  allowedModes,
  queryParam,
}: UseViewModeOptions<T>): [T, (nextMode: T) => void] {
  const [viewMode, setViewModeState] = React.useState<T>(() => {
    if (typeof window === "undefined") {
      return defaultMode;
    }

    if (queryParam) {
      try {
        const params = new URLSearchParams(window.location.search);
        const urlMode = params.get(queryParam);
        if (isAllowedMode(urlMode, allowedModes)) {
          return urlMode;
        }
      } catch {
        // Ignore malformed URL search params
      }
    }

    try {
      const saved = window.localStorage.getItem(storageKey);
      if (isAllowedMode(saved, allowedModes)) {
        return saved;
      }
    } catch {
      // Ignore storage access failures (private browsing / restricted iframes)
    }

    return defaultMode;
  });

  const setViewMode = React.useCallback(
    (nextMode: T) => {
      if (!isAllowedMode(nextMode, allowedModes)) {
        return;
      }
      setViewModeState(nextMode);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(storageKey, nextMode);
        } catch {
          // Non-fatal if storage quota/policy blocks writes
        }
      }
    },
    [allowedModes, storageKey]
  );

  return [viewMode, setViewMode];
}
