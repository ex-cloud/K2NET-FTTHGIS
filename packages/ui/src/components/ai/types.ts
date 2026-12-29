import * as React from "react";

export type MessageRole = "user" | "assistant" | "ai" | "system";

export interface DocumentSource {
  id?: string;
  document_id?: string;
  title?: string;
  doc_name?: string;
  file_name?: string;
  category?: string;
  scope?: string;
  source_type?: "GLOBAL" | "BASE_KNOWLEDGE" | "FILE_MANAGER" | "COMPLIANCE_DOC" | "TOPOLOGY_SNAPSHOT" | "INCIDENT_MEMORY" | "LIVE_TOOL" | "MANUAL" | string;
  required_permission?: string | null;
  project_id?: string | null;
  deep_link_url?: string | null;
  search_method?: string;
  similarity?: number;
  similarity_score?: number;
  score?: number;
  snippet?: string;
  content_preview?: string;
  url?: string;
  [key: string]: any;
}

export interface AgentTraceStep {
  step: string;
  status: "running" | "done" | "error";
  label: string;
  detail?: string;
}

export interface AgentSafeAction {
  id: string;
  type: "CREATE_TICKET" | "NAVIGATE" | "EXPORT_MARKDOWN" | string;
  title: string;
  description: string;
  confirm_label: string;
  required_permission?: string;
  payload?: Record<string, any>;
}

export interface MentionResourceItem {
  id: string;
  type: "project" | "odp" | "olt" | "file" | "ticket";
  label: string;
  subtitle?: string;
  project_id?: string | null;
}

export interface SlashCommandItem {
  command: string;
  label: string;
  description: string;
  category?: string;
  projectId?: string;
}

export interface EphemeralChatAttachment {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  extractedText: string;
  dlpRedactions: number;
  rawFile?: File;
  savedToVault?: boolean;
}

export interface AiQuotaInfo {
  date_utc: string;
  used_today: number;
  daily_limit: number;
  remaining: number;
  usage_percent: number;
}

export interface ActiveContextBadge {
  id: string;
  label: string;
  kind: "project" | "page";
  removable?: boolean;
  onRemove?: () => void;
}

export interface ChatMessage {
  id: string;
  role?: MessageRole;
  sender?: "user" | "ai" | "assistant";
  text?: string;
  content?: string;
  timestamp?: string;
  isStreaming?: boolean;
  thought?: string;
  isThinking?: boolean;
  thinkingStage?: string;
  traceSteps?: AgentTraceStep[];
  sources?: Array<string | DocumentSource>;
  actions?: AgentSafeAction[];
  followUps?: string[];
  latencyMs?: number;
  cacheHit?: boolean;
  [key: string]: any;
}

export interface StoredChatSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt?: string;
  messageCount?: number;
  messages: ChatMessage[];
  [key: string]: any;
}

export interface QuickIdea {
  id: string;
  title: string;
  prompt: string;
  desc?: string;
  description?: string;
  icon?: string | React.ComponentType<{ className?: string }>;
  tag?: string;
  category?: string;
}

export type DrawerView = "chat" | "history" | "settings" | "permissions" | "onboarding";
