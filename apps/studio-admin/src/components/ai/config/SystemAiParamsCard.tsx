import React from "react";
import { Sliders } from "lucide-react";
import { Input, Label } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";

interface SystemAiParamsCardProps {
  config: Record<string, string>;
  setConfig: React.Dispatch<React.SetStateAction<Record<string, string>>>;
}

export function SystemAiParamsCard({ config, setConfig }: SystemAiParamsCardProps) {
  const { t } = useTranslation();

  return (
    <div className="rounded-xl border border-border/80 bg-card text-card-foreground shadow-xs overflow-hidden">
      <div className="p-4 border-b border-border/70 bg-muted/20 flex items-center gap-2">
        <Sliders className="w-4 h-4 text-primary" />
        <h3 className="text-sm font-bold text-foreground">
          {t("ai.params_section_title")}
        </h3>
      </div>

      <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="space-y-1.5">
          <Label htmlFor="maxChunks" className="text-xs font-medium text-foreground">
            {t("ai.max_rag_chunks_label")}
          </Label>
          <Input
            id="maxChunks"
            type="number"
            min={1}
            max={20}
            value={config["RAG_RETRIEVAL_LIMIT"] || "4"}
            onChange={(e) =>
              setConfig({
                ...config,
                RAG_RETRIEVAL_LIMIT: e.target.value,
              })
            }
            className="text-xs h-8 font-mono bg-background border-border"
          />
          <p className="text-[10px] text-muted-foreground">
            {t("ai.max_rag_chunks_desc")}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="minSim" className="text-xs font-medium text-foreground">
            {t("ai.min_similarity_threshold")}
          </Label>
          <Input
            id="minSim"
            type="number"
            step="0.05"
            min={0.1}
            max={0.9}
            value={config["RAG_MIN_SIMILARITY"] || "0.25"}
            onChange={(e) =>
              setConfig({
                ...config,
                RAG_MIN_SIMILARITY: e.target.value,
              })
            }
            className="text-xs h-8 font-mono bg-background border-border"
          />
          <p className="text-[10px] text-muted-foreground">
            {t("ai.min_similarity_desc")}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs font-medium text-foreground">
            {t("ai.auto_fallback_status_label")}
          </Label>
          <div className="flex items-center gap-2 h-8 px-3 rounded-md bg-background border border-border">
            <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
            <span className="text-xs font-semibold text-foreground">
              {t("ai.auto_fallback_active")}
            </span>
          </div>
          <p className="text-[10px] text-muted-foreground">
            {t("ai.auto_fallback_desc")}
          </p>
        </div>
      </div>
    </div>
  );
}
