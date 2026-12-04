"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Old chart settings route: charts now live in the chart workspace. */
export default function ChartSettingsRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/chart");
  }, [router]);
  return null;
}
