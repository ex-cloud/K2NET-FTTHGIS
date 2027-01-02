import { Preferences } from "@capacitor/preferences";
import { clearAvatarBlobCache } from "@k2net/ui";
import {
  setApiAuthToken,
  setApiBaseOrigin,
  setApiFieldDeviceId,
  setApiTenantSlugOverride,
} from "@tenant-field/lib/api-client";
import { setRuntimeTenantSlugOverride } from "@tenant-field/lib/keycloak-config";
import { clearAllFieldOpsStorage } from "@tenant-field/lib/field-ops";
import type { FieldClientPolicyDto, VerifiedWorkspaceContext } from "./nativeApi";
import { resetDeviceFingerprint } from "./platform";
import { wipeAllCachedMapBundles } from "./pmtilesManager";

const SESSION_KEY = "k2net_mobile_oidc_session_v1";
const WORKSPACE_KEY = "k2net_mobile_workspace_v1";
const POLICY_KEY = "k2net_mobile_policy_v1";
const DEVICE_ID_KEY = "k2net_mobile_registered_device_id_v1";
const SAVED_PROFILES_KEY = "k2net_mobile_saved_profiles_v1";

export interface SavedMobileAccountProfile {
  workspaceSlug: string;
  email: string;
  displayName?: string;
  lastUsedAt: number;
}

export interface StoredOidcSession {
  accessToken: string;
  refreshToken: string | null;
  idToken: string | null;
  expiresAtMs: number;
  userId: string;
  actorLabel: string;
}

interface NativeSecureKeystoreBridge {
  set(key: string, value: string): Promise<void>;
  get(key: string): Promise<string | null>;
  remove(key: string): Promise<void>;
}

function getNativeKeystoreBridge(): NativeSecureKeystoreBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (
    window as unknown as { __K2NET_SECURE_KEYSTORE__?: NativeSecureKeystoreBridge }
  ).__K2NET_SECURE_KEYSTORE__;
  return bridge && typeof bridge.get === "function" ? bridge : null;
}

async function writeSecret(key: string, value: string): Promise<void> {
  const keystore = getNativeKeystoreBridge();
  if (keystore) {
    await keystore.set(key, value);
    return;
  }
  await Preferences.set({ key, value });
}

async function readSecret(key: string): Promise<string | null> {
  const keystore = getNativeKeystoreBridge();
  if (keystore) {
    return keystore.get(key);
  }
  const { value } = await Preferences.get({ key });
  return value ?? null;
}

async function removeSecret(key: string): Promise<void> {
  const keystore = getNativeKeystoreBridge();
  if (keystore) {
    await keystore.remove(key);
    return;
  }
  await Preferences.remove({ key });
}

export async function saveWorkspaceContext(ctx: VerifiedWorkspaceContext): Promise<void> {
  await Preferences.set({ key: WORKSPACE_KEY, value: JSON.stringify(ctx) });
  applyWorkspaceToApiClient(ctx);
}

export async function loadWorkspaceContext(): Promise<VerifiedWorkspaceContext | null> {
  try {
    const { value } = await Preferences.get({ key: WORKSPACE_KEY });
    if (!value) return null;
    const parsed = JSON.parse(value) as VerifiedWorkspaceContext;
    if (!parsed.slug || !parsed.workspaceOrigin) return null;
    applyWorkspaceToApiClient(parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function applyWorkspaceToApiClient(ctx: VerifiedWorkspaceContext | null): void {
  if (!ctx) {
    setApiBaseOrigin(null);
    setApiTenantSlugOverride(null);
    setRuntimeTenantSlugOverride(null);
    return;
  }
  setApiBaseOrigin(ctx.workspaceOrigin);
  setApiTenantSlugOverride(ctx.slug);
  setRuntimeTenantSlugOverride(ctx.slug);
}

export async function saveClientPolicyCache(policy: FieldClientPolicyDto): Promise<void> {
  await Preferences.set({ key: POLICY_KEY, value: JSON.stringify(policy) });
}

export async function loadClientPolicyCache(): Promise<FieldClientPolicyDto | null> {
  try {
    const { value } = await Preferences.get({ key: POLICY_KEY });
    return value ? (JSON.parse(value) as FieldClientPolicyDto) : null;
  } catch {
    return null;
  }
}

export async function saveOidcSession(session: StoredOidcSession): Promise<void> {
  await writeSecret(SESSION_KEY, JSON.stringify(session));
  setApiAuthToken(session.accessToken);
}

export async function loadOidcSession(): Promise<StoredOidcSession | null> {
  try {
    const raw = await readSecret(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredOidcSession;
    if (!parsed.accessToken || !parsed.userId) return null;
    setApiAuthToken(parsed.accessToken);
    return parsed;
  } catch {
    return null;
  }
}

export async function saveRegisteredDeviceId(deviceId: string): Promise<void> {
  await Preferences.set({ key: DEVICE_ID_KEY, value: deviceId });
  setApiFieldDeviceId(deviceId);
}

export async function loadRegisteredDeviceId(): Promise<string | null> {
  try {
    const { value } = await Preferences.get({ key: DEVICE_ID_KEY });
    if (value) {
      setApiFieldDeviceId(value);
      return value;
    }
    return null;
  } catch {
    return null;
  }
}

export async function loadSavedAccountProfiles(
  workspaceSlug?: string
): Promise<SavedMobileAccountProfile[]> {
  try {
    const { value } = await Preferences.get({ key: SAVED_PROFILES_KEY });
    if (!value) return [];
    const parsed = JSON.parse(value) as SavedMobileAccountProfile[];
    if (!Array.isArray(parsed)) return [];
    const normalizedSlug = workspaceSlug?.trim().toLowerCase();
    return parsed
      .filter((p) => p && typeof p.email === "string" && p.email.trim().length > 0)
      .filter((p) => !normalizedSlug || p.workspaceSlug === normalizedSlug)
      .sort((a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0))
      .slice(0, 5);
  } catch {
    return [];
  }
}

export async function upsertSavedAccountProfile(
  profile: Omit<SavedMobileAccountProfile, "lastUsedAt">
): Promise<void> {
  const email = profile.email.trim().toLowerCase();
  const slug = profile.workspaceSlug.trim().toLowerCase();
  if (!email || !slug) return;
  const existing = await loadSavedAccountProfiles();
  const filtered = existing.filter(
    (item) => !(item.workspaceSlug === slug && item.email.toLowerCase() === email)
  );
  const next: SavedMobileAccountProfile[] = [
    {
      workspaceSlug: slug,
      email,
      displayName: profile.displayName?.trim() || undefined,
      lastUsedAt: Date.now(),
    },
    ...filtered,
  ].slice(0, 5);
  await Preferences.set({ key: SAVED_PROFILES_KEY, value: JSON.stringify(next) });
}

export async function removeSavedAccountProfile(
  workspaceSlug: string,
  email: string
): Promise<void> {
  const targetEmail = email.trim().toLowerCase();
  const targetSlug = workspaceSlug.trim().toLowerCase();
  const existing = await loadSavedAccountProfiles();
  const next = existing.filter(
    (item) => !(item.workspaceSlug === targetSlug && item.email.toLowerCase() === targetEmail)
  );
  await Preferences.set({ key: SAVED_PROFILES_KEY, value: JSON.stringify(next) });
}

/**
 * OWASP MASVS-STORAGE-2 Full Local Security Wipe:
 * Clears OIDC Keystore/Keychain tokens, device registration, cached policies,
 * Native SQLite / IndexedDB offline packs, outbox mutations, and pending photos.
 * Triggered on Sign Out, Workspace Switch, and Remote Admin Device Revocation.
 */
export async function performFullLocalSecurityWipe(options?: {
  preserveWorkspace?: boolean;
  wipeSavedProfiles?: boolean;
}): Promise<void> {
  clearAvatarBlobCache();
  setApiAuthToken(null);
  setApiFieldDeviceId(null);

  await Promise.allSettled([
    removeSecret(SESSION_KEY),
    Preferences.remove({ key: DEVICE_ID_KEY }),
    Preferences.remove({ key: POLICY_KEY }),
    ...(options?.preserveWorkspace
      ? []
      : [Preferences.remove({ key: WORKSPACE_KEY }), resetDeviceFingerprint()]),
    ...(options?.wipeSavedProfiles ? [Preferences.remove({ key: SAVED_PROFILES_KEY })] : []),
    clearAllFieldOpsStorage(),
    wipeAllCachedMapBundles(),
  ]);

  if (!options?.preserveWorkspace) {
    applyWorkspaceToApiClient(null);
  }
}
