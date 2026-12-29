"""
K2NET FTTH AI Gateway — Pydantic Request/Response Schemas
"""
from pydantic import BaseModel, Field
from typing import Optional, Literal
from datetime import datetime
import uuid


# ─── Chat Request & Response ─────────────────────────────────────────────────

class ChatHistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., max_length=8000)


class MentionedResource(BaseModel):
    id: str = Field(..., max_length=255)
    type: Literal["project", "odp", "olt", "file", "ticket"]
    label: str = Field(..., max_length=255)
    project_id: Optional[str] = None


class EphemeralAttachment(BaseModel):
    file_name: str = Field(..., max_length=255)
    content_type: str = Field(default="text/plain", max_length=120)
    extracted_text: str = Field(..., max_length=20000)


class ChatStreamRequest(BaseModel):
    session_id: Optional[str] = Field(
        default=None,
        description="ID sesi yang sudah ada. Jika None, buat sesi baru."
    )
    message: str = Field(..., min_length=1, max_length=4000)
    scope: str = Field(
        default="GENERAL",
        description="Konteks query: GENERAL | GIS_MAP | OLT_DIAGNOSTICS | TASK_COPILOT | BILLING"
    )
    project_id: Optional[str] = Field(
        default=None,
        description="ID proyek aktif (Layer 2 atau @project mention) untuk isolasi & Live Tools."
    )
    page_context: Optional[str] = Field(
        default=None,
        max_length=120,
        description="Konteks halaman aktif (mis. /issues/outages, /issues/tickets, /files)."
    )
    slash_command: Optional[str] = Field(
        default=None,
        max_length=40,
        description="Slash command deterministik (outage, odp-full, tickets, billing, sop, briefing)."
    )
    mentioned_resources: list[MentionedResource] = Field(
        default=[],
        max_length=8,
        description="Daftar objek yang ditandai dengan @ di input chat."
    )
    ephemeral_attachments: list[EphemeralAttachment] = Field(
        default=[],
        max_length=3,
        description="Lampiran sesi sementara (sudah melewati DLP redaction, tidak disimpan ke Vector DB)."
    )
    model: str = Field(
        default="",
        description="Override model LLM: gpt-4o | gpt-4o-mini | gemini-1.5-flash | gemini-1.5-pro. Kosong = pakai default."
    )
    history: list[ChatHistoryMessage] = Field(
        default=[],
        description="Riwayat percakapan sebelumnya (max 10 pesan terakhir).",
        max_length=20
    )
    system_prompt: Optional[str] = Field(
        default=None,
        description="Override system prompt (hanya admin)."
    )
    user_scope: str = Field(
        default="PLATFORM_INTERNAL",
        description="Scope pengguna: PLATFORM_INTERNAL | TENANT"
    )
    access_tier: str = Field(
        default="FULL",
        description="Tier otorisasi: FULL | READ_ONLY | ROLE_PRESET | CUSTOM"
    )
    granted_permissions: list[str] = Field(
        default=[],
        description="Daftar ID izin yang diberikan kepada K2 Agent."
    )


class SopGenerateRequest(BaseModel):
    title: str = Field(..., min_length=3, max_length=255, description="Judul SOP / Prosedur Teknis")
    category: str = Field(default="GENERAL", description="Kategori SOP: GIS_MANUAL | TROUBLESHOOTING | NETWORK_CONFIG | INFRASTRUCTURE | PLANS | GENERAL")
    scope: str = Field(default="GLOBAL", description="Scope Otoritas: PLATFORM_INTERNAL | TENANT_INTERNAL | GLOBAL")
    model: str = Field(default="", description="Override model LLM (kosong = pakai default)")


class ChatFeedbackRequest(BaseModel):
    session_id: Optional[str] = None
    message_id: Optional[str] = None
    query_text: Optional[str] = None
    response_text: Optional[str] = None
    feedback_type: Literal["like", "dislike"]
    reason: Optional[str] = None
    model_used: Optional[str] = None


class DocumentSource(BaseModel):
    document_id: str
    title: str
    chunk_index: int
    similarity_score: float
    content_preview: str


# ─── Document Management & Knowledge Base ────────────────────────────────────

# ─── Document Management & Knowledge Base ────────────────────────────────────

KnowledgeScopeType = Literal["PLATFORM_INTERNAL", "TENANT_INTERNAL", "GLOBAL"]
KnowledgeStatusType = Literal["PENDING_REVIEW", "DRAFT", "PROCESSING", "INDEXED", "REJECTED", "FAILED"]


class DocumentUploadResponse(BaseModel):
    id: uuid.UUID
    tenant_id: uuid.UUID
    title: str
    category: str
    scope: str = "GLOBAL"
    status: str
    chunk_count: int
    created_at: datetime


class ManualDocumentCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=255)
    category: str = Field(default="GENERAL")
    scope: KnowledgeScopeType = Field(default="GLOBAL", description="PLATFORM_INTERNAL | TENANT_INTERNAL | GLOBAL")
    content: str = Field(..., min_length=10)
    is_draft: bool = Field(default=False, description="True jika disimpan sebagai DRAFT, False jika PENDING_REVIEW")
    auto_approve: bool = Field(default=False, description="True jika Super Admin ingin langsung publish ke INDEXED")


class DocumentUpdateRequest(BaseModel):
    title: Optional[str] = Field(None, min_length=3, max_length=255)
    category: Optional[str] = None
    scope: Optional[KnowledgeScopeType] = None
    content: Optional[str] = Field(None, min_length=10)
    status: Optional[KnowledgeStatusType] = None
    reindex: bool = Field(default=True, description="Apakah perlu melakukan re-chunking dan re-embedding jika konten berubah")


class DocumentApproveRequest(BaseModel):
    scope: Optional[KnowledgeScopeType] = None
    override_scope: Optional[KnowledgeScopeType] = None


class DocumentRejectRequest(BaseModel):
    reason: Optional[str] = Field(default="Dokumen ditolak oleh Super Admin.")


class DocumentItem(BaseModel):
    id: uuid.UUID
    tenant_id: uuid.UUID
    title: str
    category: str
    scope: str = "GLOBAL"
    file_name: Optional[str] = None
    file_size_bytes: int = 0
    mime_type: Optional[str] = None
    status: str
    chunk_count: int = 0
    raw_content: Optional[str] = None
    error_message: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class DocumentDetailResponse(BaseModel):
    id: uuid.UUID
    tenant_id: uuid.UUID
    title: str
    category: str
    scope: str = "GLOBAL"
    file_name: Optional[str] = None
    file_size_bytes: int = 0
    mime_type: Optional[str] = None
    status: str
    chunk_count: int = 0
    raw_content: Optional[str] = None
    error_message: Optional[str] = None
    created_by: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class DocumentListResponse(BaseModel):
    total: int
    documents: list[DocumentItem]


class AiStatsResponse(BaseModel):
    total_documents: int
    total_chunks: int
    total_size_bytes: int
    llm_provider: str
    embedding_model: str
    chat_model: str
    db_connected: bool


# ─── Chat Session ─────────────────────────────────────────────────────────────

class ChatSessionCreate(BaseModel):
    title: str = Field(default="Percakapan Baru", max_length=255)
    context_scope: str = Field(default="GENERAL")
    model_used: str = Field(default="gpt-4o-mini")


class ChatSessionResponse(BaseModel):
    id: uuid.UUID
    tenant_id: uuid.UUID
    user_id: uuid.UUID
    title: str
    context_scope: str
    model_used: str
    is_archived: bool
    message_count: int = 0
    created_at: datetime
    updated_at: datetime


class ChatMessageResponse(BaseModel):
    id: uuid.UUID
    session_id: uuid.UUID
    role: str
    content: str
    sources: list
    tokens_used: int
    latency_ms: int
    created_at: datetime


# ─── Health ───────────────────────────────────────────────────────────────────

class HealthResponse(BaseModel):
    status: str
    service: str = "ftth-ai-gateway"
    version: str = "1.0.0"
    port: int
    llm_provider: str
    db_connected: bool


class ReadyResponse(BaseModel):
    ready: bool
    checks: dict[str, bool]


# ─── Multi-Provider Hub & Connection Testing ──────────────────────────────────

class ProviderTestRequest(BaseModel):
    provider: Literal["gemini", "openai", "deepseek", "custom", "ollama"]
    api_key: Optional[str] = ""
    base_url: Optional[str] = ""
    model: Optional[str] = ""


class ProviderTestResponse(BaseModel):
    provider: str
    success: bool
    latency_ms: int
    message: str
    tested_at: datetime
    models_available: list[str] = []
    error_detail: Optional[str] = None


class ProviderStatusItem(BaseModel):
    id: str
    name: str
    is_active: bool
    is_fallback: bool
    is_configured: bool
    model: str
    base_url: Optional[str] = None
    last_tested: Optional[datetime] = None
    last_latency_ms: Optional[int] = None
    status: Literal["CONNECTED", "NOT_CONFIGURED", "ERROR", "OFFLINE"]


class ProviderStatusListResponse(BaseModel):
    active_primary: str
    active_fallback: str
    providers: list[ProviderStatusItem]


# ─── Model Catalog & Discovery ───────────────────────────────────────────────

class ModelCatalogItem(BaseModel):
    id: str
    name: str
    description: str
    category: str
    badge: Optional[str] = None
    context_window: Optional[str] = None
    is_default: bool = False


class ProviderModelsResponse(BaseModel):
    provider: str
    models: list[ModelCatalogItem]
    detected_live: bool = False
    source: str = "Google AI Studio API"


class ActiveChatModelsResponse(BaseModel):
    default_model: str
    active_primary: str
    active_fallback: str
    models: list[ModelCatalogItem]
    configured_providers: list[str]


# ─── Gateway Configuration CRUD ──────────────────────────────────────────────

class ConfigEntry(BaseModel):
    key: str
    value: str
    censored: str
    section: str


class ConfigResponse(BaseModel):
    status: str = "ok"
    sections: dict[str, list[ConfigEntry]]


class ConfigUpdateRequest(BaseModel):
    updates: dict[str, str]


class ConfigUpdateResponse(BaseModel):
    status: str = "ok"
    message: str
    keys_updated: int


# ─── Knowledge Graph 2D (Obsidian-Style Semantic Graph) ──────────────────────

class GraphNode(BaseModel):
    id: str
    label: str
    title: str
    category: str
    chunk_count: int
    file_size_bytes: int
    vendor: str
    status: str
    degree: int = 0
    group: int = 1
    val: float = 5.0  # Node size for force graph


class GraphLink(BaseModel):
    source: str
    target: str
    similarity: float
    value: float
    relation: str = "semantic_cluster"


class KnowledgeGraphResponse(BaseModel):
    nodes: list[GraphNode]
    links: list[GraphLink]
    stats: dict


# ─── Server Sync & Disk Detection ──────────────────────────────────────────

class UnindexedFileItem(BaseModel):
    path: str
    title: str
    category: str
    size_bytes: int


class ServerSyncStatusResponse(BaseModel):
    total_server_files: int
    indexed_count: int
    unindexed_count: int
    unindexed_files: list[UnindexedFileItem]
    is_synced: bool


class ServerFilePreviewResponse(BaseModel):
    path: str
    title: str
    category: str
    scope: str
    content: str
    size_bytes: int
    line_count: int
    word_count: int
    char_count: int


class ServerFileRejectRequest(BaseModel):
    path: str
    title: Optional[str] = None
    category: Optional[str] = None
    reason: Optional[str] = None


class ServerFileIndexSingleRequest(BaseModel):
    path: str
    title: Optional[str] = None
    category: Optional[str] = None
    scope: Optional[str] = None


# ─── Suggested Prompts & Trending Analytics ──────────────────────────────────

class SuggestedPromptItem(BaseModel):
    id: str
    tenant_id: Optional[str] = None
    title: str
    description: Optional[str] = None
    prompt: str
    icon: str = "Zap"
    category: str = "GENERAL"
    target_role: str = "ALL"
    is_pinned: bool = False
    is_active: bool = True
    is_trending: bool = False
    usage_count: int = 0
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class SuggestedPromptCreateRequest(BaseModel):
    title: str
    description: Optional[str] = None
    prompt: str
    icon: str = "Zap"
    category: str = "GENERAL"
    target_role: str = "ALL"
    is_pinned: bool = False
    is_active: bool = True


class SuggestedPromptUpdateRequest(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    prompt: Optional[str] = None
    icon: Optional[str] = None
    category: Optional[str] = None
    target_role: Optional[str] = None
    is_pinned: Optional[bool] = None
    is_active: Optional[bool] = None


class SuggestedPromptListResponse(BaseModel):
    total: int
    prompts: list[SuggestedPromptItem]


class TrendingTopicItem(BaseModel):
    topic: str
    count: int
    category: str
    sample_query: str
    is_already_prompt: bool = False


class TrendingTopicsResponse(BaseModel):
    total_queries_analyzed: int
    trending: list[TrendingTopicItem]


# ─── Agent Onboarding & Granular Permissions ─────────────────────────────────

class AgentAuthorizationResponse(BaseModel):
    is_authorized: bool
    agent_name: str = "K2 Agent"
    user_scope: str = "PLATFORM_INTERNAL" # PLATFORM_INTERNAL | TENANT
    user_role: str = "SUPER_ADMIN"
    access_tier: str = "FULL" # FULL | READ_ONLY | ROLE_PRESET | CUSTOM
    role_preset: Optional[str] = "SUPER_ADMIN"
    granted_permissions: list[str] = []
    is_active: bool = True
    authorized_at: Optional[datetime] = None


class AgentAuthorizationRequest(BaseModel):
    agent_name: str = "K2 Agent"
    user_scope: str = "PLATFORM_INTERNAL"
    access_tier: str = "FULL" # FULL | READ_ONLY | ROLE_PRESET | CUSTOM
    role_preset: Optional[str] = None
    granted_permissions: list[str] = []


class PermissionItem(BaseModel):
    id: str
    name: str
    scope: str # Read | Write
    description: str


class PermissionDomainGroup(BaseModel):
    id: str
    title: str
    icon: str
    description: str
    target_scope: str # PLATFORM_INTERNAL | TENANT | SHARED
    permissions: list[PermissionItem]


class PermissionCatalogResponse(BaseModel):
    scope: str
    total_permissions: int
    domains: list[PermissionDomainGroup]


class RolePresetItem(BaseModel):
    id: str
    name: str
    badge: str
    icon: str
    description: str
    target_scope: str
    default_permissions: list[str]


class RolePresetsResponse(BaseModel):
    scope: str
    presets: list[RolePresetItem]
