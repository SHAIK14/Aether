import { Outfit, IBM_Plex_Mono } from "next/font/google";
import { DesignLabApp } from "@/components/design-lab/DesignLabApp";

const outfit = Outfit({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-fox",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-fox-mono",
});

export const metadata = {
  title: "Design lab — Aether v2",
};

export default function DesignLabPage() {
  return (
    <div className={`${outfit.variable} ${plexMono.variable}`}>
      <DesignLabApp />
    </div>
  );
}
