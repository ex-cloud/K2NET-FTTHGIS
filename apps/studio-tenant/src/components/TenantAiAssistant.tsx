import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { AiAssistantDrawer, AiAssistantFullscreen, type AgentSafeAction, type ChatMessage, type DocumentSource } from "@k2net/ui";
import { useTenantAiChat } from "./ai/useTenantAiChat";

interface TenantAiAssistantProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function TenantAiAssistant({ open, onOpenChange }: TenantAiAssistantProps) {
  const navigate = useNavigate();
  const [isFullscreen, setIsFullscreen] = React.useState(false);
  const [selectedModel, setSelectedModel] = React.useState("gemini-2.5-flash");

  const {
    canUseAi,
    messages,
    isTyping,
    error,
    greeting,
    quickIdeas,
    sessions,
    activeSessionId,
    activeContextBadges,
    mentions,
    slashCommands,
    attachments,
    isUploadingAttachment,
    quota,
    canSaveVault,
    handleSend,
    handleStop,
    handleCopy,
    handleFeedback,
    handleNewChat,
    handleLoadSession,
    handleDeleteSession,
    handleSearchMentions,
    handleSelectMention,
    handleRemoveMention,
    handleSelectSlashCommand,
    handleAttachFile,
    handleRemoveAttachment,
    handleSaveAttachmentToVault,
    handleExecuteAction,
    handleNavigateSource,
  } = useTenantAiChat(selectedModel);

  React.useEffect(() => {
    if (!canUseAi) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    const handleCustomEvent = () => onOpenChange(true);

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("k2net-toggle-ai-assistant", handleCustomEvent);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("k2net-toggle-ai-assistant", handleCustomEvent);
    };
  }, [canUseAi, open, onOpenChange]);

  if (!canUseAi) return null;

  const navigateAndClose = (url: string) => {
    setIsFullscreen(false);
    onOpenChange(false);
    void navigate({ to: url as never });
  };

  const onNavigateSource = (source: DocumentSource) => {
    handleNavigateSource(source, navigateAndClose);
  };

  const onExecuteAction = (action: AgentSafeAction, msg: ChatMessage) =>
    handleExecuteAction(action, msg, navigateAndClose);

  const availableModels = [
    { value: "gemini-2.5-flash", label: "Gemini 2.5 Flash", badge: "Default" },
    { value: "gemini-2.5-pro", label: "Gemini 2.5 Pro", badge: "Deep Analysis" },
  ];

  const sharedAgenticProps = {
    title: "Ask AI",
    subtitle: "3-Layer Auto-RAG • PBAC & Live Telemetry",
    greeting,
    messages,
    isStreaming: isTyping,
    error,
    sessions,
    activeSessionId,
    quickIdeas,
    activeContextBadges,
    mentions,
    slashCommands,
    attachments,
    isUploadingAttachment,
    quota,
    onSend: handleSend,
    onStop: handleStop,
    onNewChat: handleNewChat,
    onSelectSession: handleLoadSession,
    onDeleteSession: handleDeleteSession,
    onCopyMessage: handleCopy,
    onFeedback: handleFeedback,
    onSearchMentions: handleSearchMentions,
    onSelectMention: handleSelectMention,
    onRemoveMention: handleRemoveMention,
    onSelectSlashCommand: handleSelectSlashCommand,
    onAttachFile: handleAttachFile,
    onRemoveAttachment: handleRemoveAttachment,
    onSaveAttachmentToVault: canSaveVault ? handleSaveAttachmentToVault : undefined,
    onNavigateSource,
    onExecuteAction,
  };

  if (isFullscreen && open) {
    return (
      <AiAssistantFullscreen
        open={open}
        selectedModel={selectedModel}
        onModelChange={setSelectedModel}
        availableModels={availableModels}
        onExitFullscreen={() => setIsFullscreen(false)}
        {...sharedAgenticProps}
      />
    );
  }

  return (
    <AiAssistantDrawer
      open={open}
      onOpenChange={onOpenChange}
      onMaximize={() => setIsFullscreen(true)}
      {...sharedAgenticProps}
    />
  );
}
