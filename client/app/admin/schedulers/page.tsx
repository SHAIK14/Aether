"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import { AppShell } from "@/components/shell/AppShell";
import { Badge, Feedback, Surface } from "@/components/ui/primitives";
import { api, type SyncJobDetail } from "@/lib/api";

/** Clerk-gated (middleware.ts protects /admin/*) + admin-allowlist-gated on
 * the API itself; nav "Admin" link only renders for allowlisted users. Shows
 * every scheduled job's latest run -- status, timing, records, and the real
 * error message on failure -- instead of the header's 3-job summary strip
 * (SyncStamp.tsx). */

function fmtIst(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function durationLabel(startedAt: string | null, finishedAt: string | null): string {
  if (!startedAt) return "—";
  const start = new Date(startedAt).getTime();
  const end = finishedAt ? new Date(finishedAt).getTime() : Date.now();
  if (Number.isNaN(start) || Number.isNaN(end)) return "—";
  const seconds = Math.max(0, Math.round((end - start) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function statusStyle(status: string, startedAt: string | null): { label: string; tone: "neutral" | "accent" | "up" | "down" | "warning" } {
  if (status === "success") return { label: "OK", tone: "up" };
  if (status === "failed") return { label: "FAILED", tone: "down" };
  if (status === "never") return { label: "NEVER RUN", tone: "neutral" };
  if (status === "running") {
    // A "running" job whose start is more than a few hours old almost
    // certainly isn't actually running -- the process that owned it was
    // killed/restarted without marking it failed. Flag it distinctly
    // rather than showing a calm "running" forever.
    const stale = startedAt ? Date.now() - new Date(startedAt).getTime() > 3 * 60 * 60 * 1000 : false;
    return stale
      ? { label: "STUCK?", tone: "warning" }
      : { label: "RUNNING", tone: "accent" as const };
  }
  return { label: status.toUpperCase(), tone: "neutral" };
}

export default function SchedulerMonitorPage() {
  const { getToken } = useAuth();
  const [jobs, setJobs] = useState<SyncJobDetail[]>([]);
  const [schedulerEnabled, setSchedulerEnabled] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastLoaded, setLastLoaded] = useState<Date | null>(null);

  useEffect(() => {
    let on = true;
    const load = () => {
      void getToken()
        .then((token) => api.syncJobsDetail(token))
        .then((r) => {
          if (!on) return;
          setJobs(r.jobs);
          setSchedulerEnabled(r.scheduler_enabled);
          setLastLoaded(new Date());
          setError(null);
        })
        .catch(() => {
          if (on) setError("Couldn't load scheduler status.");
        });
    };
    load();
    const id = window.setInterval(load, 30_000);
    return () => {
      on = false;
      window.clearInterval(id);
    };
  }, [getToken]);

  const failedCount = jobs.filter((j) => j.status === "failed").length;
  const stuckCount = jobs.filter(
    (j) => j.status === "running" && j.started_at && Date.now() - new Date(j.started_at).getTime() > 3 * 60 * 60 * 1000
  ).length;

  return (
    <AppShell dense>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-data text-xl font-semibold tracking-tight">Scheduler monitor</h1>
          <p className="text-[12px] text-muted">
            Every background job's latest run.
            {lastLoaded && ` Refreshed ${lastLoaded.toLocaleTimeString("en-IN", { hour12: false })}.`}
          </p>
        </div>
        <div className="flex items-center gap-2 text-[12px]">
          <a href="/admin/api-keys" className="rounded-md border border-border px-2 py-1 font-data font-semibold text-secondary">
            API keys →
          </a>
          {schedulerEnabled != null && (
            <Badge tone={schedulerEnabled ? "up" : "down"}>
              scheduler {schedulerEnabled ? "on" : "off"}
            </Badge>
          )}
          {failedCount > 0 && (
            <Badge tone="down">
              {failedCount} failed
            </Badge>
          )}
          {stuckCount > 0 && (
            <Badge tone="warning">
              {stuckCount} stuck
            </Badge>
          )}
        </div>
      </div>

      {error && <Feedback tone="error">{error}</Feedback>}

      <Surface className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full font-data text-[12px]">
            <thead>
              <tr className="border-b border-border bg-surface text-xs text-muted">
                <th className="px-3 py-2 text-left font-normal">Job</th>
                <th className="px-3 py-2 text-left font-normal">Status</th>
                <th className="px-3 py-2 text-left font-normal">Started</th>
                <th className="px-3 py-2 text-left font-normal">Finished</th>
                <th className="px-3 py-2 text-right font-normal">Duration</th>
                <th className="px-3 py-2 text-right font-normal">Records</th>
                <th className="px-3 py-2 text-left font-normal">Error</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => {
                const st = statusStyle(j.status, j.started_at);
                return (
                  <tr key={j.job_type} className="border-b border-border last:border-0">
                    <td className="px-3 py-2">
                      <div className="font-semibold text-primary">{j.label}</div>
                      <div className="text-xs text-muted">{j.job_type}</div>
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone={st.tone}>
                        {st.label}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-secondary">{fmtIst(j.started_at)}</td>
                    <td className="px-3 py-2 text-secondary">{fmtIst(j.finished_at)}</td>
                    <td className="px-3 py-2 text-right text-secondary">{durationLabel(j.started_at, j.finished_at)}</td>
                    <td className="px-3 py-2 text-right text-secondary">{j.records_processed.toLocaleString("en-IN")}</td>
                    <td className="max-w-[280px] px-3 py-2 text-xs text-down">
                      {j.error_message ? <span title={j.error_message}>{j.error_message.slice(0, 90)}</span> : <span className="text-muted">—</span>}
                    </td>
                  </tr>
                );
              })}
              {jobs.length === 0 && !error && (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-muted">
                    Loading…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Surface>
    </AppShell>
  );
}
