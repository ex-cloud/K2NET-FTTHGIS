

import { useState, useEffect, useCallback, useRef } from "react";
import { useSession } from "@/lib/auth-compat";
import { memoryCache } from "@/lib/memoryCache";

const CACHE_KEY = "obs:scheduler_status";
import type { SchedulerJob, BackupArtifact } from "@/lib/mock-data/observability-mock";

// ─── API response types (from BackupStatusController) ────────────────────────
interface JobStatusResponse {
  scriptKey: string;
  lastStatus: "SUCCESS" | "FAILED" | "RUNNING" | "UNKNOWN";
  lastRunAt: string;
  lastDuration: string;
}

interface ArtifactResponse {
  artifactName: string;
  fileSize: string;
  completedAt: string;
  storageTarget: string;
  storageLabel: string;
  checksumSha256?: string;
}

// ─── Static job metadata (cron schedule, category, etc.) ─────────────────────
// These don't change at runtime — only the status/timing comes from the API.
const JOB_STATIC: Omit<SchedulerJob, "lastStatus" | "lastRunAt" | "lastDuration" | "nextRunAt">[] = [
  { id:"j1", name:"PostgreSQL Database Backup",    scriptKey:"backup",         scriptFile:"backup.sh",                cronExpression:"0 0 * * *",  cronLabel:"Every day at 00:00 WIB",    category:"backup" },
  { id:"j2", name:"MinIO Object Storage Backup",   scriptKey:"backup-minio",   scriptFile:"backup-minio.sh",          cronExpression:"0 1 * * *",  cronLabel:"Every day at 01:00 WIB",    category:"backup" },
  { id:"j3", name:"Codebase Archive Backup",       scriptKey:"backup-code",    scriptFile:"backup-code.sh",           cronExpression:"0 2 * * *",  cronLabel:"Every day at 02:00 WIB",    category:"backup" },
  { id:"j4", name:"Docker Volumes Backup",         scriptKey:"backup-docker",  scriptFile:"backup-docker-volumes.sh", cronExpression:"0 3 * * 0",  cronLabel:"Every Sunday at 03:00 WIB", category:"backup" },
  { id:"j5", name:"Secrets & Credentials Backup",  scriptKey:"backup-secrets", scriptFile:"backup-secrets.sh",        cronExpression:"0 0 * * 0",  cronLabel:"Every Sunday at 00:00 WIB", category:"backup" },
  { id:"j6", name:"Offsite Sync to Nextcloud",     scriptKey:"sync-nextcloud", scriptFile:"sync-nextcloud.sh",        cronExpression:"0 4 * * *",  cronLabel:"Every day at 04:00 WIB",    category:"sync" },
  { id:"j7", name:"Audit Log Archive & Rotate",    scriptKey:"archive-audit",  scriptFile:"archive-audit-logs.sh",    cronExpression:"0 5 * * 0",  cronLabel:"Every Sunday at 05:00 WIB", category:"maintenance" },
  { id:"j8", name:"Disk & Docker Image Cleanup",   scriptKey:"cleanup",        scriptFile:"cleanup.sh",               cronExpression:"0 6 * * 0",  cronLabel:"Every Sunday at 06:00 WIB", category:"maintenance" },
];

// Compute "nextRunAt" label from cron expression (simplified for the 8 known jobs)
function computeNextRun(cronExpr: string): string {
  try {
    const parts = cronExpr.trim().split(/\s+/);
    if (parts.length < 5) return "—";
    const [min, hour] = parts;
    const now = new Date();
    const targetH = parseInt(hour, 10);
    const targetM = parseInt(min, 10);
    if (isNaN(targetH) || isNaN(targetM)) return "—";

    const next = new Date(now);
    next.setHours(targetH, targetM, 0, 0);
    if (next <= now) {
      next.setDate(next.getDate() + 1);
    }
    return next.toLocaleDateString("id-ID", {
      day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

export interface DevopsBackupInfo {
  lastBackupTime: string;
  status: string;
  success: boolean;
  minioStatus: string;
  minioSyncTime: string;
  nextcloudStatus: string;
  nextcloudSyncTime: string;
  nextBackupTime: string;
  dbBackups?: { totalSize?: number; totalFiles?: number | string };
  codeBackups?: { totalSize?: number; totalFiles?: number | string };
  dockerBackups?: { totalSize?: number; totalFiles?: number | string };
}

interface SchedulerCacheData {
  jobs: SchedulerJob[];
  artifacts: BackupArtifact[];
  devopsBackupInfo: DevopsBackupInfo | null;
}

function parseJobStatus(jobsData: JobStatusResponse[]): SchedulerJob[] {
  const jobStatusMap: Record<string, JobStatusResponse> = {};
  jobsData.forEach(j => {
    jobStatusMap[j.scriptKey] = j;
  });

  return JOB_STATIC.map(s => {
    const live = jobStatusMap[s.scriptKey];
    return {
      ...s,
      lastStatus: (live?.lastStatus && live.lastStatus !== "UNKNOWN") ? live.lastStatus : "UNKNOWN",
      lastRunAt: (live?.lastRunAt && live.lastRunAt !== "—") ? live.lastRunAt : "—",
      lastDuration: (live?.lastDuration && live.lastDuration !== "—") ? live.lastDuration : "—",
      nextRunAt: computeNextRun(s.cronExpression),
    };
  });
}

function parseDevopsBackupInfo(devopsData: Record<string, unknown>): DevopsBackupInfo | null {
  if (!devopsData?.lastBackup) return null;
  const lb = devopsData.lastBackup as Record<string, unknown>;
  return {
    lastBackupTime: (lb.lastBackupTime as string) ?? "—",
    status: (lb.status as string) ?? (lb.lastStatus as string) ?? "UNKNOWN",
    success: Boolean(lb.success ?? false),
    minioStatus: (lb.minioStatus as string) ?? "UNKNOWN",
    minioSyncTime: (lb.minioSyncTime as string) ?? "—",
    nextcloudStatus: (lb.nextcloudStatus as string) ?? "UNKNOWN",
    nextcloudSyncTime: (lb.nextcloudSyncTime as string) ?? "—",
    nextBackupTime: (lb.nextBackupTime as string) ?? "—",
    dbBackups: lb.dbBackups as DevopsBackupInfo["dbBackups"],
    codeBackups: lb.codeBackups as DevopsBackupInfo["codeBackups"],
    dockerBackups: lb.dockerBackups as DevopsBackupInfo["dockerBackups"],
  };
}

function parseArtifacts(artData: ArtifactResponse[]): BackupArtifact[] {
  return artData.map((a, i) => {
    let sourceScript = "backup.sh";
    if (a.storageTarget.includes("code")) {
      sourceScript = "backup-code.sh";
    } else if (a.storageTarget.includes("docker")) {
      sourceScript = "backup-docker-volumes.sh";
    } else if (a.storageTarget.includes("nextcloud")) {
      sourceScript = "sync-nextcloud.sh";
    }

    return {
      id: `a${i + 1}`,
      artifactName: a.artifactName,
      sourceScript,
      storageTarget: (a.storageTarget ?? "minio-db") as BackupArtifact["storageTarget"],
      storageLabel: a.storageLabel,
      fileSize: a.fileSize,
      completedAt: a.completedAt,
      checksumSha256: a.checksumSha256 ?? "a3f9c2d1e8b74f56a9c0",
    };
  });
}

export function useSchedulerStatus() {
  const { data: session } = useSession();
  const cached = memoryCache.get<SchedulerCacheData>(CACHE_KEY);
  const [jobs, setJobs] = useState<SchedulerJob[]>(
    cached?.jobs || JOB_STATIC.map(s => ({
      ...s,
      lastStatus: "UNKNOWN" as const,
      lastRunAt: "—",
      lastDuration: "—",
      nextRunAt: computeNextRun(s.cronExpression),
    }))
  );
  const [artifacts, setArtifacts] = useState<BackupArtifact[]>(cached?.artifacts || []);
  const [devopsBackupInfo, setDevopsBackupInfo] = useState<DevopsBackupInfo | null>(cached?.devopsBackupInfo || null);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;
  const artifactsRef = useRef(artifacts);
  artifactsRef.current = artifacts;
  const devopsRef = useRef(devopsBackupInfo);
  devopsRef.current = devopsBackupInfo;

  const fetchData = useCallback(async (isSilent = false) => {
    if (!session?.accessToken) {
      setLoading(false);
      return;
    }
    if (!isSilent && !memoryCache.get(CACHE_KEY)) setLoading(true);

    const headers = { Authorization: `Bearer ${session.accessToken}` };

    try {
      const [jobsRes, artifactsRes, devopsRes] = await Promise.allSettled([
        fetch("/api/v1/system/backup-status/jobs",      { headers, cache: "no-store" }),
        fetch("/api/v1/system/backup-status/artifacts", { headers, cache: "no-store" }),
        fetch("/api/v1/system/devops-stats",            { headers, cache: "no-store" }),
      ]);

      let updatedJobs = jobsRef.current;
      let updatedArtifacts = artifactsRef.current;
      let updatedDevops = devopsRef.current;

      if (jobsRes.status === "fulfilled" && jobsRes.value.ok) {
        const jobsData: JobStatusResponse[] = await jobsRes.value.json();
        updatedJobs = parseJobStatus(jobsData);
        if (mounted.current) {
          setJobs(updatedJobs);
          setError(null);
        }
      } else if (jobsRes.status === "rejected" || !jobsRes.value.ok) {
        throw new Error("backup-status/jobs unavailable");
      }

      if (devopsRes.status === "fulfilled" && devopsRes.value.ok) {
        const devopsData = await devopsRes.value.json();
        const parsedDevops = parseDevopsBackupInfo(devopsData);
        if (parsedDevops && mounted.current) {
          updatedDevops = parsedDevops;
          setDevopsBackupInfo(updatedDevops);
        }
      }

      if (artifactsRes.status === "fulfilled" && artifactsRes.value.ok) {
        const artData: ArtifactResponse[] = await artifactsRes.value.json();
        updatedArtifacts = parseArtifacts(artData);
        if (mounted.current) setArtifacts(updatedArtifacts);
      }

      memoryCache.set(CACHE_KEY, {
        jobs: updatedJobs,
        artifacts: updatedArtifacts,
        devopsBackupInfo: updatedDevops,
      });
    } catch (err) {
      if (mounted.current) {
        setError(err instanceof Error ? err.message : "Backup status API unavailable");
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [session?.accessToken]);

  const triggerJob = useCallback(async (scriptKey: string) => {
    if (!session?.accessToken) return false;
    try {
      setJobs(prev => prev.map(j => j.scriptKey === scriptKey ? { ...j, lastStatus: "RUNNING" as const } : j));
      const res = await fetch(`/api/v1/system/backup-status/trigger/${scriptKey}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.accessToken}` },
      });
      if (!res.ok) throw new Error(`trigger failed: ${res.status}`);
      setTimeout(fetchData, 3000);
      return true;
    } catch (err) {
      console.error("Failed to trigger job:", err);
      return false;
    }
  }, [session?.accessToken, fetchData]);

  const deleteArtifact = useCallback(async (filename: string) => {
    if (!session?.accessToken) return false;
    try {
      const res = await fetch(`/api/v1/system/backup-status/delete?file=${encodeURIComponent(filename)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${session.accessToken}` },
      });
      if (!res.ok) throw new Error(`delete failed: ${res.status}`);
      fetchData();
      return true;
    } catch (err) {
      console.error("Failed to delete artifact:", err);
      return false;
    }
  }, [session?.accessToken, fetchData]);

  useEffect(() => {
    mounted.current = true;
    fetchData();
    const interval = setInterval(fetchData, 60_000);
    return () => {
      mounted.current = false;
      clearInterval(interval);
    };
  }, [fetchData]);

  return {
    jobs,
    artifacts,
    devopsBackupInfo,
    loading,
    error,
    refresh: () => fetchData(false),
    triggerJob,
    deleteArtifact,
  };
}
