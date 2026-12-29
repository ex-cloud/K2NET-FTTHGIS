import { getApiAuthToken } from "../../lib/api-client";
import { extractTenantSlug } from "../../lib/keycloak-config";
import type {
  AgentSafeAction,
  AgentTraceStep,
  AiQuotaInfo,
  DocumentSource,
  MentionResourceItem,
} from "@k2net/ui";

export interface TenantKnowledgeConfigDto {
  organization_id: string;
  plan_tier: string;
  auto_index_file_manager: boolean;
  auto_index_compliance: boolean;
  auto_index_topology: boolean;
  auto_index_incidents: boolean;
  enable_live_tools: boolean;
  enable_dlp_redaction: boolean;
  max_indexed_documents: number;
  daily_query_limit: number;
  last_full_sync_at: string | null;
  last_sync_status: string;
  last_sync_error: string | null;
  stats: {
    tenant_docs: number;
    auto_indexed_docs: number;
    tenant_chunks: number;
    global_base_docs: number;
    embedding_pending_docs: number;
  };
  quota: AiQuotaInfo;
}

export interface TenantKnowledgeDocDto {
  id: string;
  tenant_id: string;
  title: string;
  category: string;
  scope: string;
  source_type: string;
  source_ref: string | null;
  required_permission: string | null;
  project_id: string | null;
  project_name: string | null;
  deep_link_url: string | null;
  is_auto_indexed: boolean;
  embedding_pending: boolean;
  status: string;
  chunk_count: number;
  file_size_bytes: number;
  last_synced_at: string | null;
  updated_at: string;
  created_at: string;
}

export interface TenantKnowledgeDocPage {
  content: TenantKnowledgeDocDto[];
  totalElements: number;
  page: number;
  size: number;
  totalPages: number;
}

export interface RetrievalTestResultDto {
  query: string;
  project_id: string | null;
  caller_role: string;
  strict_project_isolation: boolean;
  chunks_matched: DocumentSource[];
  live_tools_triggered: Array<{
    tool: string;
    status: string;
    title?: string;
    required_permission?: string;
    summary_preview?: string;
  }>;
}

export interface AiSessionDto {
  id: string;
  title: string;
  context_scope: string;
  model_used: string;
  message_count?: number;
  created_at: string;
  updated_at: string;
}

export interface AiSessionMessageDto {
  id: string;
  session_id: string;
  role: "user" | "assistant";
  content: string;
  sources: DocumentSource[];
  tokens_used: number;
  latency_ms: number;
  created_at: string;
}

export function buildAiHeaders(includeJson = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJson) {
    headers["Content-Type"] = "application/json";
  }
  const token = getApiAuthToken();
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  const slug = extractTenantSlug();
  if (slug) {
    headers["X-Tenant-ID"] = slug;
    headers["X-Tenant-Slug"] = slug;
  }
  return headers;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ detail: res.statusText }));
    const msg = errBody?.detail || errBody?.message || `HTTP ${res.status}`;
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export async function fetchAiSessions(): Promise<AiSessionDto[]> {
  const res = await fetch("/api/v1/ai/sessions", { headers: buildAiHeaders(false) });
  return parseJsonOrThrow<AiSessionDto[]>(res);
}

export async function fetchAiSessionMessages(sessionId: string): Promise<AiSessionMessageDto[]> {
  const res = await fetch(`/api/v1/ai/sessions/${encodeURIComponent(sessionId)}/messages`, {
    headers: buildAiHeaders(false),
  });
  return parseJsonOrThrow<AiSessionMessageDto[]>(res);
}

export async function deleteAiSession(sessionId: string): Promise<void> {
  const res = await fetch(`/api/v1/ai/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
    headers: buildAiHeaders(false),
  });
  await parseJsonOrThrow<void>(res);
}

export async function submitAiFeedback(payload: {
  session_id?: string | null;
  message_id: string;
  feedback_type: "like" | "dislike";
}): Promise<void> {
  await fetch("/api/v1/ai/feedback", {
    method: "POST",
    headers: buildAiHeaders(true),
    body: JSON.stringify(payload),
  });
}

export async function searchAiMentionResources(
  query: string,
  projectId?: string | null
): Promise<MentionResourceItem[]> {
  const qs = new URLSearchParams();
  if (query) qs.set("q", query);
  if (projectId) qs.set("project_id", projectId);
  const res = await fetch(`/api/v1/ai/tenant/resources/search?${qs.toString()}`, {
    headers: buildAiHeaders(false),
  });
  const data = await parseJsonOrThrow<{ items: MentionResourceItem[] }>(res);
  return data.items || [];
}

export async function parseAiEphemeralAttachment(file: File): Promise<{
  file_name: string;
  content_type: string;
  size_bytes: number;
  dlp_redactions: number;
  extracted_text: string;
}> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/v1/ai/tenant/attachments/parse", {
    method: "POST",
    headers: buildAiHeaders(false),
    body: form,
  });
  return parseJsonOrThrow(res);
}

export async function fetchTenantKnowledgeConfig(): Promise<TenantKnowledgeConfigDto> {
  const res = await fetch("/api/v1/ai/tenant/knowledge/config", { headers: buildAiHeaders(false) });
  return parseJsonOrThrow<TenantKnowledgeConfigDto>(res);
}

export async function updateTenantKnowledgeConfig(
  patch: Partial<
    Pick<
      TenantKnowledgeConfigDto,
      | "auto_index_file_manager"
      | "auto_index_compliance"
      | "auto_index_topology"
      | "auto_index_incidents"
      | "enable_live_tools"
      | "enable_dlp_redaction"
    >
  >
): Promise<TenantKnowledgeConfigDto> {
  const res = await fetch("/api/v1/ai/tenant/knowledge/config", {
    method: "PUT",
    headers: buildAiHeaders(true),
    body: JSON.stringify(patch),
  });
  return parseJsonOrThrow<TenantKnowledgeConfigDto>(res);
}

export async function triggerTenantKnowledgeSync(): Promise<{ status: string; stats?: Record<string, number> }> {
  const res = await fetch("/api/v1/ai/tenant/knowledge/sync?immediate=true", {
    method: "POST",
    headers: buildAiHeaders(false),
  });
  return parseJsonOrThrow(res);
}

export async function fetchTenantKnowledgeDocs(params: {
  sourceType?: string;
  projectId?: string;
  search?: string;
  page?: number;
  size?: number;
}): Promise<TenantKnowledgeDocPage> {
  const qs = new URLSearchParams();
  if (params.sourceType && params.sourceType !== "ALL") qs.set("source_type", params.sourceType);
  if (params.projectId && params.projectId !== "ALL") qs.set("project_id", params.projectId);
  if (params.search?.trim()) qs.set("search", params.search.trim());
  qs.set("page", String(params.page ?? 0));
  qs.set("size", String(params.size ?? 20));
  const res = await fetch(`/api/v1/ai/tenant/knowledge/documents?${qs.toString()}`, {
    headers: buildAiHeaders(false),
  });
  return parseJsonOrThrow<TenantKnowledgeDocPage>(res);
}

export async function createTenantManualSop(payload: {
  title: string;
  category: string;
  content: string;
}): Promise<unknown> {
  const res = await fetch("/api/v1/ai/documents/text", {
    method: "POST",
    headers: buildAiHeaders(true),
    body: JSON.stringify({
      title: payload.title,
      category: payload.category,
      scope: "TENANT_INTERNAL",
      content: payload.content,
      auto_approve: true,
    }),
  });
  return parseJsonOrThrow(res);
}

export async function deleteTenantKnowledgeDoc(docId: string): Promise<void> {
  const res = await fetch(`/api/v1/ai/tenant/knowledge/documents/${encodeURIComponent(docId)}`, {
    method: "DELETE",
    headers: buildAiHeaders(false),
  });
  await parseJsonOrThrow(res);
}

export async function testTenantKnowledgeRetrieval(payload: {
  query: string;
  project_id?: string | null;
  limit?: number;
}): Promise<RetrievalTestResultDto> {
  const res = await fetch("/api/v1/ai/tenant/knowledge/test-retrieval", {
    method: "POST",
    headers: buildAiHeaders(true),
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<RetrievalTestResultDto>(res);
}

export interface StreamChatCallbacks {
  onTrace?: (step: AgentTraceStep) => void;
  onStatus?: (stage: string, message: string) => void;
  onSources?: (sources: DocumentSource[]) => void;
  onToken?: (token: string) => void;
  onActions?: (actions: AgentSafeAction[]) => void;
  onFollowUps?: (suggestions: string[]) => void;
  onQuota?: (quota: AiQuotaInfo) => void;
  onUsage?: (latencyMs: number, cacheHit: boolean) => void;
  onError?: (message: string) => void;
}

interface SseRawEvent {
  type?: string;
  stage?: string;
  message?: string;
  sources?: DocumentSource[];
  content?: string;
  actions?: AgentSafeAction[];
  suggestions?: string[];
  quota?: AiQuotaInfo;
  latency_ms?: number;
  cache_hit?: boolean;
  step?: string;
  status?: "running" | "done" | "error";
  label?: string;
  detail?: string;
}

const SSE_HANDLERS: Record<string, (evt: SseRawEvent, cb: StreamChatCallbacks) => void> = {
  trace: (evt, cb) => cb.onTrace?.(evt as AgentTraceStep),
  status: (evt, cb) => cb.onStatus?.(evt.stage ?? "", evt.message ?? ""),
  sources: (evt, cb) => cb.onSources?.(evt.sources ?? []),
  token: (evt, cb) => cb.onToken?.(evt.content ?? ""),
  actions: (evt, cb) => cb.onActions?.(evt.actions ?? []),
  follow_ups: (evt, cb) => cb.onFollowUps?.(evt.suggestions ?? []),
  quota: (evt, cb) => {
    if (evt.quota) cb.onQuota?.(evt.quota);
  },
  usage: (evt, cb) => cb.onUsage?.(evt.latency_ms ?? 0, Boolean(evt.cache_hit)),
  error: (evt, cb) => cb.onError?.(evt.message ?? "AI error"),
};

function dispatchSseEvent(evt: SseRawEvent, callbacks: StreamChatCallbacks): void {
  const handler = evt.type ? SSE_HANDLERS[evt.type] : undefined;
  handler?.(evt, callbacks);
}

function processSseBlock(block: string, callbacks: StreamChatCallbacks): void {
  for (const line of block.split("\n")) {
    if (!line.startsWith("data:")) continue;
    const rawJson = line.slice(5).trim();
    if (!rawJson) continue;
    try {
      dispatchSseEvent(JSON.parse(rawJson), callbacks);
    } catch {
      // ignore malformed SSE chunk
    }
  }
}

export async function streamTenantAiChat(
  body: Record<string, unknown>,
  callbacks: StreamChatCallbacks,
  signal: AbortSignal
): Promise<void> {
  const res = await fetch("/api/v1/ai/chat/stream", {
    method: "POST",
    headers: buildAiHeaders(true),
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ detail: res.statusText }));
    const msg = errBody?.detail || errBody?.message || `HTTP ${res.status}`;
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error("Streaming response body is unavailable.");

  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() || "";
    for (const chunk of chunks) {
      processSseBlock(chunk, callbacks);
    }
  }
}
