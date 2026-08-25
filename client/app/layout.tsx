import { Outfit, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";
import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { Providers } from "@/components/shell/Providers";

const outfit = Outfit({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-outfit",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-mono",
});

export const metadata: Metadata = {
  title: "Aether — India Market Intelligence",
  description: "NSE sector, industry, and stock desk",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <ClerkProvider
      appearance={{
        variables: {
          colorPrimary: "#d6ff00",
          colorPrimaryForeground: "#121212",
          colorBackground: "#161616",
          colorInput: "#0a0a0a",
          colorInputForeground: "#f5f5f2",
          colorForeground: "#f5f5f2",
          colorMutedForeground: "#9a9a96",
          colorNeutral: "#f5f5f2",
          colorBorder: "#2a2a2a",
          colorDanger: "#ff5a6a",
          colorSuccess: "#3dd68c",
          borderRadius: "0.5rem",
          fontFamily: "var(--font-outfit)",
        },
        elements: {
          card: { border: "1px solid #2a2a2a", boxShadow: "none" },
        },
      }}
    >
      <html lang="en" className={`${outfit.variable} ${ibmPlexMono.variable}`} data-theme="dark" suppressHydrationWarning>
        <body>
          <Providers>{children}</Providers>
        </body>
      </html>
    </ClerkProvider>
  );
}
