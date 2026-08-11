"use client";

import { useEffect, useState } from "react";
import { api, type SyncJob } from "@/lib/api";

const SHOW = new Set(["eod_prices", "nse_results", "nse_indices"]);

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
    hour12: false,
  });
}

function line(job: SyncJob): string {
  if (job.status === "never") return `${job.label} —`;
  if (job.status === "running") return `${job.label} …`;
  if (job.status === "failed") return `${job.label} fail ${fmtIst(job.last_sync_at)}`;
  return `${job.label} ${fmtIst(job.last_sync_at)}`;
}

export function SyncStamp() {
  const [jobs, setJobs] = useState<SyncJob[]>([]);
  const [auto, setAuto] = useState(false);

  useEffect(() => {
    let on = true;
    const load = async () => {
      try {
        const res = await api.syncJobs();
        if (!on) return;
        setAuto(res.scheduler_enabled);
        setJobs(res.jobs.filter((j) => SHOW.has(j.job_type)));
      } catch {
        if (on) setJobs([]);
      }
    };
    void load();
    const id = window.setInterval(load, 60_000);
    return () => {
      on = false;
      window.clearInterval(id);
    };
  }, []);

  if (jobs.length === 0) return null;

  const title = jobs
    .map((j) => `${j.label}: ${j.status} ${j.last_sync_at ?? "never"}`)
    .join("\n");

  return (
    <div
      className="hidden max-w-[220px] truncate font-mono text-[10px] leading-tight md:block"
      style={{ color: "var(--text-muted)" }}
      title={`${auto ? "Auto on" : "Auto off"}\n${title}`}
    >
      {auto ? "auto · " : ""}
      {jobs.map(line).join(" · ")}
    </div>
  );
}
