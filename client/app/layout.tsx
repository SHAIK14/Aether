// Self-hosted (npm) instead of next/font/google: the Google download failed
// in dev and silently fell back to Arial. Inter matches the BoardUI reference.
import "@fontsource-variable/inter";
import "./globals.css";
import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { Providers } from "@/components/shell/Providers";

export const metadata: Metadata = {
  title: "Aether — India Market Intelligence",
  description: "NSE sector, industry, and stock desk",
};

const themeScript = `
  try {
    var saved = localStorage.getItem("aether-theme");
    var mode = saved === "light" || saved === "dark" ? saved : "dark";
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
  } catch (_) {}
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <ClerkProvider
      appearance={{
        variables: {
          colorPrimary: "var(--accent)",
          colorPrimaryForeground: "var(--accent-ink)",
          colorBackground: "var(--bg-surface)",
          colorInput: "var(--bg-raised)",
          colorInputForeground: "var(--text-primary)",
          colorForeground: "var(--text-primary)",
          colorMutedForeground: "var(--text-secondary)",
          colorNeutral: "var(--text-primary)",
          colorBorder: "var(--border)",
          colorDanger: "var(--down)",
          colorSuccess: "var(--up)",
          borderRadius: "0.625rem",
          fontFamily: "var(--font-body)",
        },
        elements: {
          card: { border: "1px solid var(--border)", boxShadow: "var(--shadow-card)" },
        },
      }}
    >
      <html lang="en" data-theme="dark" suppressHydrationWarning>
        <head>
          <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        </head>
        <body>
          <Providers>{children}</Providers>
        </body>
      </html>
    </ClerkProvider>
  );
}
