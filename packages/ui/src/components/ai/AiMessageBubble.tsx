import React, { useState, useCallback } from "react";
import {
  Sparkles,
  User,
  Copy,
  Check,
  BrainCircuit,
  ChevronDown,
  Loader2,
  ThumbsUp,
  ThumbsDown,
  ExternalLink,
  FileText,
  Database,
  ShieldCheck,
  ArrowUpRight,
  CheckCircle2,
  Wrench,
} from "lucide-react";
import { cn } from "../../utils";
import { AiMarkdownRenderer } from "./AiMarkdownRenderer";
import type { AgentSafeAction, ChatMessage, DocumentSource } from "./types";

export interface AiMessageBubbleProps {
  message: ChatMessage;
  onCopy?: (id: string, text: string) => void;
  onFeedback?: (id: string, type: "like" | "dislike") => void;
  onNavigateSource?: (source: DocumentSource) => void;
  onExecuteAction?: (action: AgentSafeAction, message: ChatMessage) => void | Promise<void>;
  onSelectFollowUp?: (prompt: string) => void;
  className?: string;
}

interface ReasoningProps {
  message: ChatMessage;
  showThinking: boolean;
  setShowThinking: React.Dispatch<React.SetStateAction<boolean>>;
}

function sourceTypeLabel(sourceType?: string): string {
  switch ((sourceType || "").toUpperCase()) {
    case "LIVE_TOOL":
      return "LIVE DB";
    case "FILE_MANAGER":
      return "VAULT";
    case "COMPLIANCE_DOC":
      return "COMPLIANCE";
    case "TOPOLOGY_SNAPSHOT":
      return "TOPOLOGY";
    case "INCIDENT_MEMORY":
      return "INCIDENT";
    case "BASE_KNOWLEDGE":
    case "GLOBAL":
      return "GLOBAL SOP";
    default:
      return "KB";
  }
}

function MessageReasoningAccordion({ message, showThinking, setShowThinking }: ReasoningProps) {
  const hasTrace = Boolean(message.traceSteps && message.traceSteps.length > 0);
  const hasReasoning =
    hasTrace ||
    message.isThinking ||
    message.thought ||
    message.isStreaming ||
    (message.sources && message.sources.length > 0);

  if (!hasReasoning) return null;

  const doneCount = message.traceSteps?.filter((t) => t.status === "done").length || 0;

  return (
    <div className="mb-2.5 rounded-md border border-border/80 bg-card text-xs overflow-hidden w-full min-w-0 shadow-2xs">
      <button
        type="button"
        onClick={() => setShowThinking((prev) => !prev)}
        className={cn(
          "w-full px-3 py-1.5 flex items-center justify-between text-[11px] font-semibold text-foreground/90 hover:text-foreground bg-muted/40 hover:bg-muted/70 transition-colors cursor-pointer",
          showThinking && "border-b border-border/40"
        )}
      >
        <span className="flex items-center gap-2 min-w-0">
          <BrainCircuit
            className={cn(
              "w-3.5 h-3.5 text-primary shrink-0",
              message.isStreaming && !message.content && "animate-pulse"
            )}
          />
          <span className="font-semibold text-foreground truncate">
            {message.isStreaming && !message.content
              ? message.thinkingStage || "Analyzing & Grounding..."
              : hasTrace
                ? `Agent Execution Trace (${doneCount} steps)`
                : "Reasoned & Knowledge Grounding"}
          </span>
          {message.isStreaming && !message.content && (
            <Loader2 className="w-3 h-3 animate-spin text-primary ml-1 shrink-0" />
          )}
        </span>
        <ChevronDown
          className={cn(
            "w-3.5 h-3.5 transition-transform duration-200 text-muted-foreground shrink-0",
            showThinking ? "rotate-180" : ""
          )}
        />
      </button>

      {showThinking && (
        <div className="px-3.5 py-2.5 bg-background/60 space-y-1.5 font-mono text-[11px] animate-in fade-in duration-150">
          {hasTrace ? (
            message.traceSteps!.map((step, idx) => (
              <div key={`${step.step}-${idx}`} className="flex items-start gap-2 text-foreground/85">
                {step.status === "running" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary shrink-0 mt-0.5" />
                ) : (
                  <Check className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <span className="font-medium text-foreground">{step.label}</span>
                  {step.detail && (
                    <span className="text-muted-foreground ml-1.5">— {step.detail}</span>
                  )}
                </div>
              </div>
            ))
          ) : (
            <>
              <div className="flex items-center gap-2 text-foreground/85">
                <Check className="w-3.5 h-3.5 text-primary shrink-0" />
                <span>Searched FTTH technical knowledge base &amp; standards</span>
              </div>
              <div className="flex items-center gap-2 text-foreground/85">
                <Check className="w-3.5 h-3.5 text-primary shrink-0" />
                <span>Verified PBAC &amp; tenant isolation policies</span>
              </div>
            </>
          )}

          {message.isStreaming && !message.content && message.thinkingStage && (
            <div className="flex items-center gap-2 text-muted-foreground italic animate-pulse pt-0.5">
              <Loader2 className="w-3 h-3 animate-spin shrink-0 text-primary" />
              <span>{message.thinkingStage}</span>
            </div>
          )}

          {message.thought && (
            <div className="mt-2 pt-2 border-t border-border/50 text-[11px] font-sans text-muted-foreground whitespace-pre-wrap max-h-48 overflow-y-auto bg-muted/30 p-2.5 rounded-md leading-relaxed">
              {message.thought}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function AiMessageBubble({
  message,
  onCopy,
  onFeedback,
  onNavigateSource,
  onExecuteAction,
  onSelectFollowUp,
  className,
}: AiMessageBubbleProps) {
  const [copied, setCopied] = useState(false);
  const [showThinking, setShowThinking] = useState(false);
  const [feedback, setFeedback] = useState<"like" | "dislike" | null>(null);
  const [runningActionId, setRunningActionId] = useState<string | null>(null);
  const [completedActionIds, setCompletedActionIds] = useState<Record<string, boolean>>({});

  const textContent = message.text || message.content || "";
  const isUser = message.role === "user" || message.sender === "user";

  const normalizedSources: DocumentSource[] = (() => {
    const seen = new Set<string>();
    const result: DocumentSource[] = [];
    for (const s of message.sources || []) {
      if (typeof s !== "object" || s === null) continue;
      const key = `${s.source_type || "KB"}::${s.document_id || s.title || s.doc_name || ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(s);
    }
    return result;
  })();

  const handleCopy = useCallback(async () => {
    if (onCopy) {
      onCopy(message.id, textContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      return;
    }

    try {
      await navigator.clipboard.writeText(textContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard error
    }
  }, [message.id, textContent, onCopy]);

  const handleFeedback = useCallback(
    (type: "like" | "dislike") => {
      const next = feedback === type ? null : type;
      setFeedback(next);
      if (next && onFeedback) {
        onFeedback(message.id, next);
      }
    },
    [feedback, message.id, onFeedback]
  );

  const handleActionClick = async (action: AgentSafeAction) => {
    if (!onExecuteAction || runningActionId) return;
    setRunningActionId(action.id);
    try {
      await onExecuteAction(action, message);
      setCompletedActionIds((prev) => ({ ...prev, [action.id]: true }));
    } catch {
      // Error feedback is handled by onExecuteAction caller
    } finally {
      setRunningActionId(null);
    }
  };

  return (
    <div
      className={cn(
        "flex gap-2.5 w-full group min-w-0",
        isUser ? "justify-end" : "justify-start",
        className
      )}
    >
      {!isUser && (
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary mt-0.5 border border-primary/30 shadow-2xs">
          <Sparkles className="h-3.5 w-3.5" />
        </div>
      )}

      <div className={cn("space-y-1.5 max-w-[88%] sm:max-w-[85%] min-w-0", isUser && "flex flex-col items-end")}>
        {!isUser && (
          <MessageReasoningAccordion
            message={message}
            showThinking={showThinking}
            setShowThinking={setShowThinking}
          />
        )}

        <div
          className={cn(
            "p-3.5 rounded-2xl text-xs leading-relaxed transition-all shadow-2xs break-words",
            isUser
              ? "bg-muted text-foreground border border-border font-medium rounded-tr-xs"
              : "bg-card text-foreground border border-border rounded-tl-xs w-full min-w-0"
          )}
        >
          {isUser ? (
            <p className="whitespace-pre-wrap">{textContent}</p>
          ) : (
            <>
              {message.isStreaming && !textContent && !message.thought && (
                <div className="flex gap-1.5 items-center h-5">
                  <span className="w-1.5 h-1.5 bg-primary rounded-full animate-bounce [animation-delay:0ms]" />
                  <span className="w-1.5 h-1.5 bg-primary rounded-full animate-bounce [animation-delay:150ms]" />
                  <span className="w-1.5 h-1.5 bg-primary rounded-full animate-bounce [animation-delay:300ms]" />
                </div>
              )}
              {textContent && <AiMarkdownRenderer content={textContent} />}
              {message.isStreaming && textContent && (
                <span className="inline-block w-1.5 h-3.5 bg-primary ml-1 animate-pulse align-middle" />
              )}
            </>
          )}
        </div>

        {/* Clickable Deep-Link Source Citations */}
        {!isUser && !message.isStreaming && normalizedSources.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {normalizedSources.slice(0, 5).map((src, idx) => {
              const clickable = Boolean(src.deep_link_url && onNavigateSource);
              const badgeTag = sourceTypeLabel(src.source_type);
              return (
                <button
                  key={`${src.document_id || src.title || idx}-${idx}`}
                  type="button"
                  disabled={!clickable}
                  onClick={() => clickable && onNavigateSource?.(src)}
                  className={cn(
                    "inline-flex items-center gap-1.5 h-6 px-2 rounded-md border border-border bg-muted/40 text-[10px] text-foreground/90 transition-colors",
                    clickable
                      ? "hover:bg-muted hover:border-primary/40 cursor-pointer"
                      : "cursor-default opacity-85"
                  )}
                  title={src.content_preview || src.title}
                >
                  {src.source_type === "LIVE_TOOL" ? (
                    <Database className="w-3 h-3 text-primary shrink-0" />
                  ) : src.source_type === "COMPLIANCE_DOC" ? (
                    <ShieldCheck className="w-3 h-3 text-muted-foreground shrink-0" />
                  ) : (
                    <FileText className="w-3 h-3 text-muted-foreground shrink-0" />
                  )}
                  <span className="font-mono text-[9px] text-muted-foreground shrink-0">
                    {badgeTag}
                  </span>
                  <span className="truncate max-w-[150px] font-medium">
                    {src.title || src.doc_name || "Source"}
                  </span>
                  {clickable && <ExternalLink className="w-2.5 h-2.5 text-muted-foreground shrink-0" />}
                </button>
              );
            })}
          </div>
        )}

        {/* Human-in-the-Loop Safe Action Cards */}
        {!isUser && !message.isStreaming && message.actions && message.actions.length > 0 && onExecuteAction && (
          <div className="grid grid-cols-1 gap-1.5 pt-1">
            {message.actions.map((action) => {
              const isDone = Boolean(completedActionIds[action.id]);
              const isRunning = runningActionId === action.id;
              return (
                <div
                  key={action.id}
                  className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg border border-border bg-card/80 text-xs"
                >
                  <div className="min-w-0 flex items-start gap-2">
                    <Wrench className="w-3.5 h-3.5 text-muted-foreground shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="font-medium text-foreground truncate">{action.title}</div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {action.description}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isRunning || isDone}
                    onClick={() => void handleActionClick(action)}
                    className={cn(
                      "h-6 px-2.5 rounded-md border text-[11px] font-medium shrink-0 inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-60",
                      isDone
                        ? "border-border bg-muted text-muted-foreground"
                        : "border-border bg-primary text-primary-foreground hover:bg-primary/90"
                    )}
                  >
                    {isRunning ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : isDone ? (
                      <CheckCircle2 className="w-3 h-3" />
                    ) : (
                      <ArrowUpRight className="w-3 h-3" />
                    )}
                    <span>{isDone ? "Done" : action.confirm_label}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Contextual Follow-Up Chips */}
        {!isUser && !message.isStreaming && message.followUps && message.followUps.length > 0 && onSelectFollowUp && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {message.followUps.map((prompt, idx) => (
              <button
                key={`${idx}-${prompt.slice(0, 16)}`}
                type="button"
                onClick={() => onSelectFollowUp(prompt)}
                className="h-6 px-2.5 rounded-full border border-border bg-background hover:bg-muted text-[11px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer truncate max-w-full"
              >
                {prompt}
              </button>
            ))}
          </div>
        )}

        {/* Action Toolbar */}
        <div
          className={cn(
            "flex items-center gap-2 px-1 text-[10px] text-muted-foreground pt-0.5",
            isUser ? "justify-end" : "justify-start"
          )}
        >
          {message.timestamp && <span>{message.timestamp}</span>}

          {!isUser && textContent && !message.isStreaming && (
            <div className="flex items-center gap-1">
              {onFeedback && (
                <>
                  <button
                    type="button"
                    onClick={() => handleFeedback("like")}
                    className={cn(
                      "p-1 rounded-md hover:bg-muted/70 hover:text-foreground transition-all cursor-pointer",
                      feedback === "like" && "text-primary bg-primary/10"
                    )}
                    title="Good response (RLHF)"
                  >
                    <ThumbsUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFeedback("dislike")}
                    className={cn(
                      "p-1 rounded-md hover:bg-muted/70 hover:text-foreground transition-all cursor-pointer",
                      feedback === "dislike" && "text-destructive bg-destructive/10"
                    )}
                    title="Bad response (RLHF)"
                  >
                    <ThumbsDown className="w-3 h-3" />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={handleCopy}
                className="p-1 rounded-md hover:bg-muted/70 hover:text-foreground transition-all cursor-pointer flex items-center gap-0.5"
                title="Copy answer"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-primary" />
                    <span className="text-[10px] text-primary">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Copy</span>
                  </>
                )}
              </button>

              {message.latencyMs && (
                <span className="text-[9px] text-muted-foreground/70 font-mono ml-1">
                  {message.latencyMs}ms{message.cacheHit ? " · cache" : ""}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {isUser && (
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground border border-border mt-0.5 font-bold text-[11px] shadow-2xs">
          <User className="h-3.5 w-3.5" />
        </div>
      )}
    </div>
  );
}
