"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Chart settings live in a modal on the chart — this route only existed as a page. */
export default function ChartSettingsRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/scan?view=charts");
  }, [router]);
  return null;
}
