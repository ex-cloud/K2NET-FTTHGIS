import { useState, useEffect, useCallback } from "react";
import { useRouter } from "@/lib/navigation-compat";
import { Cpu, Database, RefreshCw, Sparkles } from "lucide-react";
import { Badge, Button, ActionTooltip } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import { AiPageWrapper } from "@/components/page-guards/ai-page-wrapper";
import { getGatewayConfigByKey, updateGatewayConfigByKey } from "@/lib/actions/gateways";
import { AiConfigTab } from "@/components/ai/ai-config-tab";

export default function AiConfigPage() {
  const router = useRouter();
  const { t } = useTranslation();

  // Engine Configuration State (canonical uppercase keys matching gateway-ai config)
  const [config, setConfig] = useState<Record<string, string>>({
    DEFAULT_LLM_PROVIDER: "gemini",
    FALLBACK_LLM_PROVIDER: "openai",
    GEMINI_CHAT_MODEL: "gemini-2.5-flash",
    OPENAI_CHAT_MODEL: "gpt-4o-mini",
    OLLAMA_BASE_URL: "http://host.docker.internal:11434/v1",
    OLLAMA_CHAT_MODEL: "llama3.2",
    RAG_RETRIEVAL_LIMIT: "4",
    RAG_MIN_SIMILARITY: "0.25",
  });
  const [configLoading, setConfigLoading] = useState(false);
  const [configSaving, setConfigSaving] = useState(false);

  const loadConfig = useCallback(async () => {
    try {
      setConfigLoading(true);
      const res = await getGatewayConfigByKey("ai");
      const flatConfig: Record<string, string> = {};
      if (res && res.sections) {
        Object.values(res.sections).forEach((entries) => {
          entries.forEach((entry) => {
            const rawVal = entry.value || "";
            flatConfig[entry.key] =
              entry.key === "GEMINI_CHAT_MODEL" ? rawVal.replace(/^models\//, "") : rawVal;
          });
        });
      }
      if (Object.keys(flatConfig).length > 0) {
        setConfig((prev) => ({ ...prev, ...flatConfig }));
      }
    } catch (err) {
      console.error("Gagal memuat konfigurasi AI:", err);
    } finally {
      setConfigLoading(false);
    }
  }, []);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setConfigSaving(true);
      await updateGatewayConfigByKey("ai", config);
      toast.success(t("ai.config_saved_success"));
    } catch (err) {
      console.error("Gagal menyimpan konfigurasi AI:", err);
      toast.error(t("ai.config_save_failed"));
    } finally {
      setConfigSaving(false);
    }
  };

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  return (
    <AiPageWrapper>
      <div className="flex-1 w-full bg-background overflow-y-auto custom-scrollbar p-6 space-y-6">
        
        {/* Top Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border pb-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0 shadow-xs">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl md:text-2xl font-bold tracking-tight text-foreground">
                  {t("ai.config_title")}
                </h1>
                <Badge variant="outline" className="text-[10px] font-mono px-2 py-0.5 border-primary/30 text-primary bg-primary/10">
                  {t("ai.model_router")}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t("ai.config_subtitle")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ActionTooltip label={t("ai.suggested_prompts_btn")}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => router.push("/ai/prompts")}
                className="text-xs gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {t("ai.suggested_prompts_btn")}
              </Button>
            </ActionTooltip>
            <ActionTooltip label={t("ai.knowledge_catalog_btn")} shortcut="Esc">
              <Button
                variant="outline"
                size="sm"
                onClick={() => router.push("/ai")}
                className="text-xs gap-1.5 cursor-pointer"
              >
                <Database className="w-3.5 h-3.5" />
                {t("ai.knowledge_catalog_btn")}
              </Button>
            </ActionTooltip>
            <ActionTooltip label={t("ai.reload_config_tooltip")} shortcut="R">
              <Button
                variant="outline"
                size="sm"
                onClick={loadConfig}
                className="text-xs gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {t("ai.reload_config_btn")}
              </Button>
            </ActionTooltip>
          </div>
        </div>

        {/* Multi-Provider Hub Component with Live Token Test */}
        <AiConfigTab
          config={config}
          setConfig={setConfig}
          configLoading={configLoading}
          configSaving={configSaving}
          onSaveConfig={handleSaveConfig}
        />

      </div>
    </AiPageWrapper>
  );
}
