import { Activity, AlertTriangle, FileText, Layers, Ticket } from "lucide-react";
import { toast } from "sonner";
import type {
  AgentSafeAction,
  AgentTraceStep,
  ChatMessage,
  EphemeralChatAttachment,
  QuickIdea,
  SlashCommandItem,
  StoredChatSession,
} from "@k2net/ui";
import { apiClient, getApiAuthToken } from "../../lib/api-client";
import { extractTenantSlug } from "../../lib/keycloak-config";

const UUID_RE = /\/project\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

export function normalizeTenantDeepLink(rawUrl: string): string {
  const url = (rawUrl || "").trim();
  if (!url) return "/projects";
  if (url.includes("/gis/topology")) {
    return url.replace("/gis/topology", "/infrastructure/topology");
  }
  if (url === "/subscribers/invoices") {
    return "/customer-billing/invoices";
  }
  return url;
}

export function detectRouteContext(): { projectId: string | null; pageLabel: string; pagePath: string } {
  if (typeof window === "undefined") {
    return { projectId: null, pageLabel: "Workspace", pagePath: "/" };
  }
  const path = window.location.pathname;
  const match = UUID_RE.exec(path);
  const projectId = match ? match[1] : null;

  if (path.includes("/issues/outages")) return { projectId, pageLabel: "Outage Radar", pagePath: path };
  if (path.includes("/issues/tickets")) return { projectId, pageLabel: "Trouble Tickets", pagePath: path };
  if (path.includes("/infrastructure/topology") || path.includes("/infrastructure/canvas") || path.includes("/gis/topology")) {
    return { projectId, pageLabel: "GIS Topology", pagePath: path };
  }
  if (path.includes("/inventory/odp")) return { projectId, pageLabel: "ODP Inventory", pagePath: path };
  if (path.includes("/files")) return { projectId, pageLabel: "File Vault", pagePath: path };
  if (path.includes("/subscribers")) return { projectId, pageLabel: "Subscribers & BSS", pagePath: path };
  if (path.includes("/settings/compliance")) return { projectId, pageLabel: "B2B Compliance", pagePath: path };
  return { projectId, pageLabel: projectId ? "Project Workspace" : "Organization Hub", pagePath: path };
}

export function buildQuickIdeasForPage(pagePath: string): QuickIdea[] {
  if (pagePath.includes("/issues/outages")) {
    return [
      {
        id: "idea-outage-1",
        title: "Ringkas Gangguan Aktif",
        desc: "Cek insiden outage aktif & jumlah pelanggan terdampak secara real-time",
        icon: AlertTriangle,
        prompt: "/outage Ringkas semua gangguan massal yang sedang aktif beserta dampaknya",
      },
      {
        id: "idea-outage-2",
        title: "Cek Kapasitas ODP Kritis",
        desc: "Temukan ODP dengan sisa port <= 2 pada proyek aktif",
        icon: Layers,
        prompt: "/odp-full ODP mana yang kapasitas port kosongnya paling kritis saat ini?",
      },
      {
        id: "idea-outage-3",
        title: "SOP Penanganan Fiber Cut",
        desc: "Cari standar SLA pemulihan dan prosedur splicing dari Knowledge Base",
        icon: FileText,
        prompt: "/sop Apa prosedur standar penanganan fiber cut, redaman splicing, dan SLA pemulihan?",
      },
    ];
  }
  if (pagePath.includes("/issues/tickets")) {
    return [
      {
        id: "idea-tkt-1",
        title: "Antrean Tiket NOC Terbuka",
        desc: "Prioritaskan tiket gangguan terbuka berdasarkan urgensi proyek",
        icon: Ticket,
        prompt: "/tickets Ringkas antrean tiket NOC yang masih terbuka dan rekomendasikan prioritasnya",
      },
      {
        id: "idea-tkt-2",
        title: "Shift Handover Briefing",
        desc: "Gabungkan status outage, tiket terbuka, & kapasitas ODP proyek aktif",
        icon: Activity,
        prompt: "/briefing Susun laporan ringkas handover shift NOC untuk area proyek ini",
      },
      {
        id: "idea-tkt-3",
        title: "Diagnosa Redaman Optik & LOS",
        desc: "Analisis redaman GPON Class B+/C+ dan langkah isolasi gangguan ONT",
        icon: Layers,
        prompt: "Bagaimana langkah investigasi jika pelanggan melaporkan lampu LOS merah dan redaman -28 dBm?",
      },
    ];
  }
  return [
    {
      id: "idea-gen-1",
      title: "Status Outage & Tiket NOC Live",
      desc: "Tarik angka real-time gangguan aktif & tiket terbuka sesuai izin PBAC",
      icon: AlertTriangle,
      prompt: "/briefing Berikan ringkasan operasional jaringan aktif, outage, dan tiket terbuka saat ini",
    },
    {
      id: "idea-gen-2",
      title: "Audit Kapasitas Port ODP",
      desc: "Deteksi ODP yang port kosongnya hampir habis di proyek Anda",
      icon: Layers,
      prompt: "/odp-full ODP mana saja yang port kosongnya tinggal sedikit dan perlu ekspansi?",
    },
    {
      id: "idea-gen-3",
      title: "Diagnosa OLT, Redaman & SOP Vault",
      desc: "Cari panduan ITU-T G.984, CLI OLT, maupun SOP internal di File Manager",
      icon: Activity,
      prompt: "/sop Bagaimana standar link budget splitter 1:8 ODC + 1:8 ODP dan batas redaman kritis ONT?",
    },
  ];
}

export function buildSlashCommands(
  canViewBilling: boolean,
  projects: Array<{ id: string; name: string }>
): SlashCommandItem[] {
  const base: SlashCommandItem[] = [
    { command: "/outage", label: "Active Outages", description: "Ringkas gangguan massal aktif & dampaknya", category: "LIVE DB" },
    { command: "/odp-full", label: "Critical ODP Capacity", description: "Cari ODP dengan sisa port <= 2", category: "LIVE DB" },
    { command: "/tickets", label: "Open NOC Tickets", description: "Ringkas antrean tiket gangguan terbuka", category: "LIVE DB" },
    { command: "/sop", label: "Search SOP & Vault", description: "Cari prosedur teknis di Vault & Global KB", category: "RAG" },
    { command: "/briefing", label: "Shift Handover", description: "Laporan lengkap outage, tiket, & ODP", category: "WORKFLOW" },
  ];
  if (canViewBilling) {
    base.splice(3, 0, {
      command: "/billing",
      label: "Billing & Arrears",
      description: "Ringkas tunggakan & invoice pelanggan aktif",
      category: "LIVE DB",
    });
  }
  for (const p of projects.slice(0, 8)) {
    const slugCmd = `/${p.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
    base.push({
      command: slugCmd,
      label: p.name,
      description: `Fokuskan konteks AI ke proyek ${p.name}`,
      category: "PROJECT",
      projectId: p.id,
    });
  }
  return base;
}

export function upsertTraceStep(steps: AgentTraceStep[], nextStep: AgentTraceStep): AgentTraceStep[] {
  const idx = steps.findIndex((s) => s.step === nextStep.step);
  if (idx >= 0) {
    const copy = [...steps];
    copy[idx] = nextStep;
    return copy;
  }
  return [...steps, nextStep];
}

export function upsertSessionInList(
  prev: StoredChatSession[],
  sessionId: string,
  title: string
): StoredChatSession[] {
  const now = new Date().toISOString();
  if (prev.some((s) => s.id === sessionId)) {
    return prev.map((s) =>
      s.id === sessionId
        ? { ...s, updatedAt: now, messageCount: (s.messageCount ?? 0) + 2 }
        : s
    );
  }
  return [
    { id: sessionId, title: title.slice(0, 48), createdAt: now, updatedAt: now, messageCount: 2, messages: [] },
    ...prev,
  ];
}

export async function uploadAttachmentToVault(
  att: EphemeralChatAttachment,
  effectiveProjectId: string | null
): Promise<void> {
  if (!att.rawFile) throw new Error("Berkas tidak tersedia.");
  const form = new FormData();
  form.append("file", att.rawFile);
  form.append("folder", "documents/technical");
  form.append("displayName", att.fileName);
  if (effectiveProjectId) form.append("projectId", effectiveProjectId);

  const token = getApiAuthToken();
  const slug = extractTenantSlug();
  const headers: Record<string, string> = {};
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (slug) headers["X-Tenant-ID"] = slug;

  const res = await fetch("/api/v1/files/upload", { method: "POST", headers, body: form });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

export function buildChatStreamBody(params: {
  sessionId: string;
  userText: string;
  projectId: string | null;
  pagePath: string;
  selectedModel: string;
  messages: ChatMessage[];
  mentions: Array<{ id: string; type: string; label: string; project_id?: string | null }>;
  attachments: EphemeralChatAttachment[];
}): Record<string, unknown> {
  return {
    session_id: params.sessionId,
    message: params.userText,
    scope: "GENERAL",
    project_id: params.projectId,
    page_context: params.pagePath,
    model: params.selectedModel,
    history: params.messages.slice(-8).map((m) => ({
      role: m.role === "user" || m.sender === "user" ? "user" : "assistant",
      content: (m.content || m.text || "").slice(0, 4000),
    })),
    mentioned_resources: params.mentions.map((m) => ({
      id: m.id,
      type: m.type,
      label: m.label,
      project_id: m.project_id ?? null,
    })),
    ephemeral_attachments: params.attachments.map((a) => ({
      file_name: a.fileName,
      content_type: a.contentType,
      extracted_text: a.extractedText,
    })),
  };
}

export function mapSessionMessagesToUi(
  rows: Array<{ id: string; role: "user" | "assistant"; content: string; sources?: unknown[]; latency_ms?: number; created_at: string }>
): ChatMessage[] {
  return rows.map((r) => ({
    id: r.id,
    role: r.role,
    sender: r.role === "user" ? "user" : "assistant",
    text: r.content,
    content: r.content,
    sources: (r.sources || []) as ChatMessage["sources"],
    latencyMs: r.latency_ms || undefined,
    timestamp: new Date(r.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
  }));
}

const VALID_TASK_PRIORITIES = new Set(["URGENT", "HIGH", "NORMAL", "LOW"]);

function normalizeTaskPriority(raw: unknown): "URGENT" | "HIGH" | "NORMAL" | "LOW" {
  const upper = String(raw ?? "NORMAL").toUpperCase();
  return (VALID_TASK_PRIORITIES.has(upper) ? upper : "NORMAL") as "URGENT" | "HIGH" | "NORMAL" | "LOW";
}

async function createAiNocTicket(
  action: AgentSafeAction,
  msg: ChatMessage,
  effectiveProjectId: string | null
): Promise<void> {
  const projectId = String(action.payload?.projectId || effectiveProjectId || "");
  if (!projectId) {
    toast.error("Pilih konteks proyek terlebih dahulu (gunakan @project).");
    throw new Error("Missing projectId");
  }
  try {
    await apiClient("/api/v1/tasks", {
      method: "POST",
      body: JSON.stringify({
        title: String(action.payload?.title || "[AI Copilot] Tindak Lanjut Jaringan"),
        description: (msg.content || msg.text || "").slice(0, 2000),
        type: "TICKET",
        priority: normalizeTaskPriority(action.payload?.priority),
        scope: "TENANT_INTERNAL",
        projectId,
        ticketSource: "MANUAL",
      }),
    });
    toast.success("Trouble Ticket NOC berhasil dibuat & disinkronkan ke proyek aktif.");
  } catch (err) {
    toast.error(err instanceof Error ? err.message : "Gagal membuat Trouble Ticket NOC.");
    throw err;
  }
}

export async function executeAgentSafeAction(
  action: AgentSafeAction,
  msg: ChatMessage,
  effectiveProjectId: string | null,
  onNavigate?: (url: string) => void
): Promise<void> {
  if (action.type === "NAVIGATE" && action.payload?.url) {
    onNavigate?.(normalizeTenantDeepLink(String(action.payload.url)));
    return;
  }
  if (action.type === "EXPORT_MARKDOWN") {
    const md = `# K2NET AI Diagnostic Brief\n\n${msg.content || msg.text || ""}\n`;
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = String(action.payload?.filename || "k2-ai-brief.md");
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Ringkasan diagnostik berhasil diunduh (.md).");
    return;
  }
  if (action.type === "CREATE_TICKET") {
    await createAiNocTicket(action, msg, effectiveProjectId);
  }
}
