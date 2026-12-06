"use client";

import { ThemeProvider } from "@/lib/theme";
import { AdminSessionProvider } from "@/lib/useAdminSession";
import { AppPalette } from "@/components/shell/AppPalette";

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
