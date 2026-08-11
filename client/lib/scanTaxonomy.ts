"use client";

import { useEffect, useState } from "react";
import { api, type ScanTaxonomy } from "@/lib/api";

let cache: ScanTaxonomy | null = null;

export function useScanTaxonomy(): ScanTaxonomy {
  const [data, setData] = useState<ScanTaxonomy>(cache ?? { sectors: [], industries: [] });

  useEffect(() => {
    if (cache) {
      setData(cache);
      return;
    }
    void api
      .scanTaxonomy()
      .then((t) => {
        cache = t;
        setData(t);
      })
      .catch(() => undefined);
  }, []);

  return data;
}
