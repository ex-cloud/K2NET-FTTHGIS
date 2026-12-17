import { fetchSudoStatus, requestSudoElevation, type SudoStatusResponse } from "@k2net/auth/client";
import { apiClient, getApiAuthToken } from "./api-client";

export interface CadSudoPolicy {
  sudoStrictNoGrace: boolean;
  sudoRequireCadLock: boolean;
}

export type EffectiveSudoState = "optional" | "active" | "prompt";

const DEFAULT_CAD_SUDO_POLICY: CadSudoPolicy = {
  sudoStrictNoGrace: false,
  sudoRequireCadLock: true,
};

export async function fetchCadSudoPolicy(): Promise<CadSudoPolicy> {
  try {
    const res = await apiClient<Partial<CadSudoPolicy>>("/api/v1/network/cad/sudo-policy");
    return {
      sudoStrictNoGrace: Boolean(res?.sudoStrictNoGrace),
      sudoRequireCadLock: res?.sudoRequireCadLock ?? true,
    };
  } catch {
    return DEFAULT_CAD_SUDO_POLICY;
  }
}

export function resolveEffectiveSudoState(
  status: SudoStatusResponse | null,
  policy: CadSudoPolicy
): EffectiveSudoState {
  if (!policy.sudoRequireCadLock) return "optional";
  if (!status) return "prompt";
  const elevated = policy.sudoStrictNoGrace ? Boolean(status.sudoActive) : Boolean(status.elevated);
  return elevated ? "active" : "prompt";
}

/**
 * Proactively verifies Sudo Mode elevation before calling a `@RequireSudoMode` endpoint
 * so the identity prompt opens cleanly without triggering a redundant HTTP 403 console error.
 * Returns `false` if the user cancels the prompt.
 */
export async function ensureSudoElevation(
  action: string,
  opts?: { strictNoGrace?: boolean; required?: boolean }
): Promise<boolean> {
  if (opts?.required === false) return true;
  const token = getApiAuthToken();
  const status = await fetchSudoStatus(token).catch(() => null);
  if (!status) return true;
  const elevated = opts?.strictNoGrace ? Boolean(status.sudoActive) : Boolean(status.elevated);
  if (elevated) return true;
  return requestSudoElevation({ action, isBreakGlass: status.isBreakGlass });
}
