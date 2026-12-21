import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import type {
  AiDesignRunDetail,
  AiDesignRunSummary,
  DesignerContextResponse,
  OpenInCadDraftResponse,
  RunAiPlanRequest,
} from "./ai-planner-types";

export function useAiFtthDesigner(projectId: string, enabled: boolean) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [plannerModalOpen, setPlannerModalOpen] = React.useState(false);
  const [selectedRunDetail, setSelectedRunDetail] = React.useState<AiDesignRunDetail | null>(null);

  const { data: context } = useQuery<DesignerContextResponse>({
    queryKey: ["ai-ftth-designer-context", projectId],
    queryFn: () =>
      apiClient<DesignerContextResponse>(
        `/api/v1/network/ai-designer/projects/${encodeURIComponent(projectId)}/context`
      ),
    enabled: Boolean(projectId) && enabled,
    staleTime: 30 * 1000,
  });

  const {
    data: runs = [],
    isLoading: isLoadingRuns,
    refetch: refetchRuns,
  } = useQuery<AiDesignRunSummary[]>({
    queryKey: ["ai-ftth-designer-runs", projectId],
    queryFn: () =>
      apiClient<AiDesignRunSummary[]>(
        `/api/v1/network/ai-designer/projects/${encodeURIComponent(projectId)}/runs`
      ),
    enabled: Boolean(projectId) && enabled,
    staleTime: 15 * 1000,
  });

  const invalidateRuns = React.useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["ai-ftth-designer-runs", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["cad-workspaces-summary", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["cad-workspaces", projectId] });
  }, [projectId, queryClient]);

  const runMutation = useMutation({
    mutationFn: (payload: RunAiPlanRequest) =>
      apiClient<AiDesignRunDetail>(
        `/api/v1/network/ai-designer/projects/${encodeURIComponent(projectId)}/runs`,
        { method: "POST", body: JSON.stringify(payload) }
      ),
    onSuccess: (detail) => {
      toast.success(t("gis.ai_planner_toast_generated"));
      setSelectedRunDetail(detail);
      invalidateRuns();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openCadMutation = useMutation({
    mutationFn: (runId: string) =>
      apiClient<OpenInCadDraftResponse>(
        `/api/v1/network/ai-designer/runs/${encodeURIComponent(runId)}/open-cad-draft`,
        { method: "POST", body: JSON.stringify({}) }
      ),
    onSuccess: (resp) => {
      toast.success(t("gis.ai_planner_toast_opened_cad", { code: resp.workspaceCode }));
      setPlannerModalOpen(false);
      invalidateRuns();
      void navigate({
        to: "/project/$projectId/infrastructure/canvas/$workspaceId",
        params: { projectId, workspaceId: resp.workspaceId },
      });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (runId: string) =>
      apiClient<void>(`/api/v1/network/ai-designer/runs/${encodeURIComponent(runId)}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      toast.success(t("gis.ai_planner_toast_deleted"));
      invalidateRuns();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const inspectRun = React.useCallback(async (runId: string) => {
    try {
      const detail = await apiClient<AiDesignRunDetail>(
        `/api/v1/network/ai-designer/runs/${encodeURIComponent(runId)}`
      );
      setSelectedRunDetail(detail);
      setPlannerModalOpen(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const launchNewWizard = React.useCallback(() => {
    setSelectedRunDetail(null);
    setPlannerModalOpen(true);
  }, []);

  return {
    context,
    runs,
    isLoadingRuns,
    refetchRuns,
    plannerModalOpen,
    setPlannerModalOpen,
    selectedRunDetail,
    isRunning: runMutation.isPending,
    isOpeningCad: openCadMutation.isPending,
    isDeleting: deleteMutation.isPending,
    runSimulation: (payload: RunAiPlanRequest) => runMutation.mutate(payload),
    openInCadDraft: (runId: string) => openCadMutation.mutate(runId),
    deleteRun: (runId: string, onSuccess?: () => void) =>
      deleteMutation.mutate(runId, { onSuccess }),
    inspectRun,
    launchNewWizard,
  };
}
