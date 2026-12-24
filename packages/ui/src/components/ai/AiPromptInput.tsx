import React, { useRef, useEffect, useState, useCallback } from "react";
import {
  Send,
  Square,
  Paperclip,
  Mic,
  MicOff,
  X,
  FolderKanban,
  Radio,
  FileText,
  Ticket,
  Terminal,
  Loader2,
  BookmarkPlus,
  ShieldCheck,
  MapPin,
} from "lucide-react";
import { cn } from "../../utils";
import { ActionTooltip } from "../tooltip";
import type {
  ActiveContextBadge,
  AiQuotaInfo,
  EphemeralChatAttachment,
  MentionResourceItem,
  SlashCommandItem,
} from "./types";

interface AiPromptInputProps {
  value: string;
  onChange: (value: string) => void;
  onSend: (text?: string) => void;
  onStop?: () => void;
  isStreaming?: boolean;
  disabled?: boolean;
  placeholder?: string;
  disclaimer?: string;
  className?: string;
  // Agentic UX props (all optional for backwards compatibility)
  activeContextBadges?: ActiveContextBadge[];
  mentions?: MentionResourceItem[];
  onSelectMention?: (item: MentionResourceItem) => void;
  onRemoveMention?: (id: string) => void;
  onSearchMentions?: (query: string) => Promise<MentionResourceItem[]>;
  slashCommands?: SlashCommandItem[];
  onSelectSlashCommand?: (cmd: SlashCommandItem) => void;
  attachments?: EphemeralChatAttachment[];
  onAttachFile?: (file: File) => void | Promise<void>;
  onRemoveAttachment?: (id: string) => void;
  onSaveAttachmentToVault?: (att: EphemeralChatAttachment) => void | Promise<void>;
  isUploadingAttachment?: boolean;
  quota?: AiQuotaInfo | null;
  enableVoiceInput?: boolean;
  voiceLang?: string;
}

type PopoverMode = "mention" | "slash" | null;

function renderMentionIcon(type: MentionResourceItem["type"]) {
  switch (type) {
    case "project":
      return <FolderKanban className="w-3.5 h-3.5 text-muted-foreground shrink-0" />;
    case "odp":
    case "olt":
      return <Radio className="w-3.5 h-3.5 text-muted-foreground shrink-0" />;
    case "file":
      return <FileText className="w-3.5 h-3.5 text-muted-foreground shrink-0" />;
    case "ticket":
      return <Ticket className="w-3.5 h-3.5 text-muted-foreground shrink-0" />;
  }
}

export function AiPromptInput({
  value,
  onChange,
  onSend,
  onStop,
  isStreaming = false,
  disabled = false,
  placeholder = "Type @ to tag a resource, / for commands, or ask any FTTH question...",
  disclaimer = "Chats are protected by PBAC & DLP redaction in accordance with our Privacy Policy.",
  className,
  activeContextBadges = [],
  mentions = [],
  onSelectMention,
  onRemoveMention,
  onSearchMentions,
  slashCommands = [],
  onSelectSlashCommand,
  attachments = [],
  onAttachFile,
  onRemoveAttachment,
  onSaveAttachmentToVault,
  isUploadingAttachment = false,
  quota = null,
  enableVoiceInput = true,
  voiceLang = "id-ID",
}: AiPromptInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);

  const [popoverMode, setPopoverMode] = useState<PopoverMode>(null);
  const [popoverQuery, setPopoverQuery] = useState("");
  const [mentionOptions, setMentionOptions] = useState<MentionResourceItem[]>([]);
  const [loadingMentions, setLoadingMentions] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isListening, setIsListening] = useState(false);

  const speechSupported =
    enableVoiceInput &&
    typeof window !== "undefined" &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = `${Math.max(38, Math.min(textareaRef.current.scrollHeight, 140))}px`;
    }
  }, [value]);

  // Detect @ mention or / slash command trigger from current input text
  useEffect(() => {
    const trimmedStart = value.trimStart();
    if (trimmedStart.startsWith("/") && !trimmedStart.includes(" ") && slashCommands.length > 0) {
      setPopoverMode("slash");
      setPopoverQuery(trimmedStart.slice(1).toLowerCase());
      setActiveIndex(0);
      return;
    }

    const mentionMatch = /(?:^|\s)@([^\s@]{0,40})$/.exec(value);
    if (mentionMatch && onSearchMentions) {
      setPopoverMode("mention");
      setPopoverQuery(mentionMatch[1] || "");
      setActiveIndex(0);
      return;
    }

    setPopoverMode(null);
    setPopoverQuery("");
  }, [value, slashCommands.length, onSearchMentions]);

  // Debounced fetch for @ mentions
  useEffect(() => {
    if (popoverMode !== "mention" || !onSearchMentions) return;
    let cancelled = false;
    setLoadingMentions(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await onSearchMentions(popoverQuery);
        if (!cancelled) {
          setMentionOptions(res || []);
          setActiveIndex(0);
        }
      } catch {
        if (!cancelled) setMentionOptions([]);
      } finally {
        if (!cancelled) setLoadingMentions(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [popoverMode, popoverQuery, onSearchMentions]);

  const filteredSlashCommands = slashCommands.filter((cmd) => {
    if (!popoverQuery) return true;
    const q = popoverQuery.toLowerCase();
    return (
      cmd.command.toLowerCase().includes(q) ||
      cmd.label.toLowerCase().includes(q) ||
      cmd.description.toLowerCase().includes(q)
    );
  });

  const applyMentionSelection = useCallback(
    (item: MentionResourceItem) => {
      const nextVal = value.replace(/(?:^|\s)@[^\s@]{0,40}$/, (match) =>
        match.startsWith(" ") ? " " : ""
      );
      onChange(nextVal);
      onSelectMention?.(item);
      setPopoverMode(null);
      textareaRef.current?.focus();
    },
    [value, onChange, onSelectMention]
  );

  const applySlashSelection = useCallback(
    (cmd: SlashCommandItem) => {
      if (cmd.projectId && onSelectSlashCommand) {
        onChange("");
        onSelectSlashCommand(cmd);
      } else {
        onChange(`${cmd.command} `);
        onSelectSlashCommand?.(cmd);
      }
      setPopoverMode(null);
      textareaRef.current?.focus();
    },
    [onChange, onSelectSlashCommand]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (popoverMode === "slash" && filteredSlashCommands.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % filteredSlashCommands.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) => (prev - 1 + filteredSlashCommands.length) % filteredSlashCommands.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const picked = filteredSlashCommands[activeIndex] || filteredSlashCommands[0];
        if (picked) applySlashSelection(picked);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setPopoverMode(null);
        return;
      }
    }

    if (popoverMode === "mention" && mentionOptions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % mentionOptions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) => (prev - 1 + mentionOptions.length) % mentionOptions.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const picked = mentionOptions[activeIndex] || mentionOptions[0];
        if (picked) applyMentionSelection(picked);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setPopoverMode(null);
        return;
      }
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!isStreaming && (value.trim() || attachments.length > 0)) {
        onSend();
      }
    }
  };

  const handleButtonClick = () => {
    if (isStreaming) {
      onStop?.();
    } else if (value.trim() || attachments.length > 0) {
      onSend();
    }
  };

  const toggleVoice = () => {
    if (!speechSupported) return;
    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsListening(false);
      return;
    }
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const rec = new SpeechRec();
    rec.lang = voiceLang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (evt: any) => {
      const transcript = evt?.results?.[0]?.[0]?.transcript || "";
      if (transcript) {
        onChange(value ? `${value.trimEnd()} ${transcript}` : transcript);
      }
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);
    recognitionRef.current = rec;
    setIsListening(true);
    try {
      rec.start();
    } catch {
      setIsListening(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && onAttachFile) {
      void onAttachFile(file);
    }
    e.target.value = "";
  };

  const hasContextRow =
    activeContextBadges.length > 0 || mentions.length > 0 || attachments.length > 0;

  return (
    <div
      className={cn(
        "relative px-3 pt-2 pb-2.5 border-t border-border/60 bg-background/95 backdrop-blur-md flex-shrink-0 select-none",
        className
      )}
    >
      {/* Floating Autocomplete Popover (@ Mentions / Slash Commands) */}
      {popoverMode && (
        <div className="absolute left-3 right-3 bottom-full mb-2 z-50 rounded-xl border border-border bg-popover text-popover-foreground shadow-lg overflow-hidden animate-in fade-in slide-in-from-bottom-1 duration-150">
          <div className="px-3 py-1.5 border-b border-border/60 bg-muted/40 flex items-center justify-between text-[10px] font-medium text-muted-foreground">
            <span className="flex items-center gap-1.5">
              {popoverMode === "slash" ? (
                <>
                  <Terminal className="w-3 h-3" />
                  <span>Slash Commands &amp; Quick Workflows</span>
                </>
              ) : (
                <>
                  <FolderKanban className="w-3 h-3" />
                  <span>Tag Resource Context (@project, @odp, @olt, @file, @ticket)</span>
                </>
              )}
            </span>
            <span className="font-mono">↑↓ · Enter · Esc</span>
          </div>

          <div className="max-h-56 overflow-y-auto p-1">
            {popoverMode === "slash" ? (
              filteredSlashCommands.length === 0 ? (
                <div className="px-3 py-2 text-xs text-muted-foreground">No matching command.</div>
              ) : (
                filteredSlashCommands.map((cmd, idx) => (
                  <button
                    key={cmd.command}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applySlashSelection(cmd);
                    }}
                    className={cn(
                      "w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 transition-colors cursor-pointer",
                      idx === activeIndex ? "bg-muted text-foreground" : "hover:bg-muted/60 text-foreground/90"
                    )}
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-primary shrink-0">
                        {cmd.command}
                      </span>
                      <span className="text-xs text-muted-foreground truncate">{cmd.description}</span>
                    </div>
                    {cmd.category && (
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-border text-muted-foreground shrink-0">
                        {cmd.category}
                      </span>
                    )}
                  </button>
                ))
              )
            ) : loadingMentions ? (
              <div className="px-3 py-3 flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Searching PBAC-scoped resources...</span>
              </div>
            ) : mentionOptions.length === 0 ? (
              <div className="px-3 py-2 text-xs text-muted-foreground">
                No matching resource in your authorized scope.
              </div>
            ) : (
              mentionOptions.map((item, idx) => (
                <button
                  key={`${item.type}:${item.id}`}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applyMentionSelection(item);
                  }}
                  className={cn(
                    "w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 transition-colors cursor-pointer",
                    idx === activeIndex ? "bg-muted text-foreground" : "hover:bg-muted/60 text-foreground/90"
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {renderMentionIcon(item.type)}
                    <span className="text-xs font-medium truncate">{item.label}</span>
                  </div>
                  <span className="text-[10px] font-mono text-muted-foreground truncate max-w-[160px]">
                    {item.subtitle || item.type.toUpperCase()}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Active Context Bar (Page, Project, @Mentions, & Ephemeral Attachments) */}
      {hasContextRow && (
        <div className="flex flex-wrap items-center gap-1.5 mb-2">
          {activeContextBadges.map((badge) => (
            <span
              key={badge.id}
              className="inline-flex items-center gap-1 h-6 px-2 rounded-md border border-border bg-muted/50 text-[11px] text-foreground/90"
            >
              {badge.kind === "project" ? (
                <FolderKanban className="w-3 h-3 text-muted-foreground" />
              ) : (
                <MapPin className="w-3 h-3 text-muted-foreground" />
              )}
              <span className="truncate max-w-[160px]">{badge.label}</span>
              {badge.removable && badge.onRemove && (
                <button
                  type="button"
                  onClick={badge.onRemove}
                  className="ml-0.5 hover:text-foreground text-muted-foreground cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}

          {mentions.map((m) => (
            <span
              key={`${m.type}:${m.id}`}
              className="inline-flex items-center gap-1 h-6 px-2 rounded-md border border-primary/30 bg-primary/10 text-[11px] font-medium text-foreground"
            >
              {renderMentionIcon(m.type)}
              <span className="truncate max-w-[160px]">@{m.label}</span>
              {onRemoveMention && (
                <button
                  type="button"
                  onClick={() => onRemoveMention(m.id)}
                  className="ml-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}

          {attachments.map((att) => (
            <span
              key={att.id}
              className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md border border-border bg-card text-[11px] text-foreground"
            >
              <Paperclip className="w-3 h-3 text-muted-foreground shrink-0" />
              <span className="truncate max-w-[130px]">{att.fileName}</span>
              {att.dlpRedactions > 0 && (
                <span
                  title={`DLP redacted ${att.dlpRedactions} sensitive token(s)`}
                  className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground font-mono"
                >
                  <ShieldCheck className="w-3 h-3" />
                  {att.dlpRedactions}
                </span>
              )}
              {onSaveAttachmentToVault && !att.savedToVault && (
                <button
                  type="button"
                  onClick={() => void onSaveAttachmentToVault(att)}
                  title="Save & Index to File Manager Vault"
                  className="inline-flex items-center gap-0.5 text-[10px] text-primary hover:underline cursor-pointer"
                >
                  <BookmarkPlus className="w-3 h-3" />
                  <span>Vault</span>
                </button>
              )}
              {onRemoveAttachment && (
                <button
                  type="button"
                  onClick={() => onRemoveAttachment(att.id)}
                  className="text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      <div className="flex items-end gap-2">
        <div className="relative flex-1 flex items-end rounded-2xl border border-border bg-muted/40 focus-within:ring-1 focus-within:ring-primary focus-within:border-primary transition-all">
          {onAttachFile && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.txt,.md,.markdown,.csv,.log"
                onChange={handleFileChange}
                className="hidden"
              />
              <ActionTooltip label="Attach file (PDF/TXT/MD/CSV/LOG ≤ 5MB)" side="top">
                <button
                  type="button"
                  disabled={disabled || isStreaming || isUploadingAttachment}
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 w-8 ml-1 flex items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors cursor-pointer disabled:opacity-40"
                >
                  {isUploadingAttachment ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Paperclip className="w-3.5 h-3.5" />
                  )}
                </button>
              </ActionTooltip>
            </>
          )}

          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={disabled}
            placeholder={placeholder}
            rows={1}
            className={cn(
              "flex-1 w-full resize-none bg-transparent py-2 text-[13px]",
              onAttachFile ? "pl-1.5" : "pl-4",
              speechSupported ? "pr-1.5" : "pr-3",
              "focus:outline-none placeholder:text-muted-foreground text-foreground",
              "min-h-[38px] max-h-36 overflow-y-auto leading-relaxed",
              "disabled:opacity-50 disabled:cursor-not-allowed"
            )}
          />

          {speechSupported && (
            <ActionTooltip label={isListening ? "Stop voice input" : "Voice input"} side="top">
              <button
                type="button"
                disabled={disabled || isStreaming}
                onClick={toggleVoice}
                className={cn(
                  "h-9 w-8 mr-1 flex items-center justify-center rounded-xl transition-colors cursor-pointer disabled:opacity-40",
                  isListening
                    ? "text-destructive bg-destructive/10 animate-pulse"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/70"
                )}
              >
                {isListening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              </button>
            </ActionTooltip>
          )}
        </div>

        <ActionTooltip
          label={isStreaming ? "Stop generation" : "Send message"}
          shortcut="Enter"
          side="top"
        >
          <button
            type="button"
            onClick={handleButtonClick}
            disabled={(!value.trim() && attachments.length === 0 && !isStreaming) || disabled}
            className={cn(
              "h-9 w-9 rounded-full flex items-center justify-center flex-shrink-0 shadow-md transition-all cursor-pointer",
              "disabled:opacity-40 disabled:cursor-not-allowed",
              isStreaming
                ? "bg-destructive hover:bg-destructive/90 text-destructive-foreground"
                : "bg-primary hover:bg-primary/90 text-primary-foreground hover:scale-105"
            )}
          >
            {isStreaming ? (
              <Square className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Send className="w-3.5 h-3.5 -translate-x-px" />
            )}
          </button>
        </ActionTooltip>
      </div>

      {(disclaimer || quota) && (
        <div className="flex items-center justify-between gap-2 pt-1.5 px-1 text-[10px] text-muted-foreground">
          <span className="truncate">{disclaimer}</span>
          {quota && quota.daily_limit < 999999 && (
            <span className="font-mono shrink-0">
              {quota.used_today}/{quota.daily_limit} today
            </span>
          )}
        </div>
      )}
    </div>
  );
}
