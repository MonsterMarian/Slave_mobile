import type { Metadata, Viewport } from "next";
import "./globals.css";
import { RESCUE_SCRIPT } from "@/lib/live-update";

export const metadata: Metadata = {
  title: "S/_ave",
  description: "Slave v telefonu: kalendář a tabulky.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F4F4F6" },
    { media: "(prefers-color-scheme: dark)", color: "#09090B" },
  ],
  // Nativní appka: obsah až do rohů, žádné zoomování dvojklikem.
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

/** Nastaví téma před prvním paintem, aby neproblikl světlý podklad. */
const themeScript = `try{var d=document.documentElement;var t=localStorage.getItem("slave:theme");if(t==="dark"||(!t&&matchMedia("(prefers-color-scheme: dark)").matches))d.classList.add("dark")}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="cs" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script dangerouslySetInnerHTML={{ __html: RESCUE_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
