"use client";

import { useEffect, useState } from "react";
import { api, type SyncJob } from "@/lib/api";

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

export function SyncStamp() {
  const [jobs, setJobs] = useState<SyncJob[]>([]);

  useEffect(() => {
    let on = true;
    const load = async () => {
      try {
        const res = await api.syncJobs();
        if (on) setJobs(res.jobs);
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

  const eod = jobs.find((j) => j.job_type === "eod_prices");
  if (!eod?.last_sync_at) return null;

  const title = jobs
    .filter((j) => j.last_sync_at)
    .map((j) => `${j.label}: ${fmtIst(j.last_sync_at)}`)
    .join("\n");

  return (
    <span
      className="hidden items-center gap-1.5 font-data text-xs text-muted xl:flex"
      title={title || undefined}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-up" aria-hidden />
      <span className="sr-only">Prices synced </span>
      {fmtIst(eod.last_sync_at)}
    </span>
  );
}
