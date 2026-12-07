import React from "react";
import {
  TrendingUp,
  Flame,
  Activity,
  CheckCircle2,
  ArrowUpRight,
  Loader2,
} from "lucide-react";
import { Badge } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { TrendingTopicItem } from "@/lib/actions/gateways";

interface TrendingTopicsSectionProps {
  trending: TrendingTopicItem[];
  trendingLoading: boolean;
  onConvertTrendingToPrompt: (topic: TrendingTopicItem) => void;
}

export function TrendingTopicsSection({
  trending,
  trendingLoading,
  onConvertTrendingToPrompt,
}: TrendingTopicsSectionProps) {
  const { t } = useTranslation();

  return (
    <div className="border-b border-border/60 bg-card/40 overflow-hidden">
      <div className="px-4 md:px-6 py-3 border-b border-border/60 bg-muted/20 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-md bg-muted border border-border text-foreground flex items-center justify-center shrink-0">
            <TrendingUp className="size-3.5" />
          </div>
          <div>
            <h3 className="text-xs font-bold text-foreground">
              {t("ai.prompts_trending_title")}
            </h3>
            <p className="text-[11px] text-muted-foreground">
              {t("ai.prompts_trending_subtitle")}
            </p>
          </div>
        </div>
        <Badge
          variant="outline"
          className="text-[10px] font-mono border-border text-muted-foreground gap-1 shrink-0"
        >
          <Flame className="size-3" /> {t("ai.prompts_trending_live_badge")}
        </Badge>
      </div>

      <div className="p-4 md:px-6 grid grid-cols-1 md:grid-cols-3 gap-3">
        {trendingLoading ? (
          <div className="col-span-3 py-4 text-center text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin mx-auto mb-1 text-primary" />
            {t("ai.prompts_trending_loading")}
          </div>
        ) : trending.length === 0 ? (
          <div className="col-span-3 py-5 text-center space-y-1">
            <Activity className="size-5 text-muted-foreground/40 mx-auto" />
            <p className="text-xs font-semibold text-foreground">
              {t("ai.prompts_trending_empty_title")}
            </p>
            <p className="text-[11px] text-muted-foreground max-w-md mx-auto">
              {t("ai.prompts_trending_empty_desc")}
            </p>
          </div>
        ) : (
          trending.map((topic, i) => (
            <div
              key={i}
              className="p-3 rounded-lg bg-background border border-border hover:border-primary/40 transition-colors flex flex-col justify-between space-y-2"
            >
              <div>
                <div className="flex items-center justify-between gap-1 mb-1">
                  <Badge
                    variant="outline"
                    className="text-[9px] font-mono px-1 py-0 border-border text-muted-foreground"
                  >
                    #{i + 1}
                  </Badge>
                  <span className="text-[10px] font-bold text-foreground flex items-center gap-1 font-mono">
                    <Flame className="size-2.5 text-primary" />{" "}
                    {t("ai.prompts_trending_asked_count", {
                      count: topic.count,
                    })}
                  </span>
                </div>
                <h4 className="text-xs font-semibold text-foreground line-clamp-1">
                  {topic.topic}
                </h4>
                <p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5 italic">
                  &ldquo;{topic.sample_query}&rdquo;
                </p>
              </div>

              <div className="pt-2 border-t border-border/60 flex items-center justify-between">
                <Badge
                  variant="outline"
                  className="text-[9px] px-1.5 py-0 border-border text-muted-foreground"
                >
                  {topic.category}
                </Badge>

                {topic.is_already_prompt ? (
                  <span className="text-[10px] text-primary flex items-center gap-1 font-medium">
                    <CheckCircle2 className="size-3" />{" "}
                    {t("ai.prompts_trending_exists")}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onConvertTrendingToPrompt(topic)}
                    className="text-[11px] text-primary hover:underline flex items-center gap-1 font-semibold cursor-pointer"
                  >
                    <span>{t("ai.prompts_trending_convert_btn")}</span>
                    <ArrowUpRight className="size-3" />
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
