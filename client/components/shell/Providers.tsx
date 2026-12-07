"use client";

import { ThemeProvider } from "@/lib/theme";
import { AdminSessionProvider } from "@/lib/useAdminSession";
import { AppPalette } from "@/components/shell/AppPalette";
import { installApiFetch } from "@/lib/apiFetch";

// Before any page effect fetches: shared in-flight GETs, short per-stock cache, 429 retry.
installApiFetch();

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <AdminSessionProvider>
        {children}
        <AppPalette />
      </AdminSessionProvider>
    </ThemeProvider>
  );
}
