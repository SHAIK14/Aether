"use client";

import { ThemeProvider } from "@/lib/theme";
import { AdminSessionProvider } from "@/lib/useAdminSession";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <AdminSessionProvider>{children}</AdminSessionProvider>
    </ThemeProvider>
  );
}
