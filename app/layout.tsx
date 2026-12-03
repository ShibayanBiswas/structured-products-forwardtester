import type { Metadata, Viewport } from "next";

import { ThemeProvider } from "@/components/theme-provider";
import { ToastProvider } from "@/components/toast";

import "./globals.css";

const themeInit = `(function(){try{var t=localStorage.getItem("rbi-ft-theme");if(t==="dark"){document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark";}}catch(e){}})();`;

export const metadata: Metadata = {
  title: "Structured Products Forwardtester | Anand Rathi Wealth",
  description: "GBM Monte Carlo forward paths for Nifty and Sensex structured products.",
  icons: { icon: "/brand/arwl-logo.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf7f0" },
    { media: "(prefers-color-scheme: dark)", color: "#12100c" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
      </head>
      <body className="bg-background font-serif text-ink antialiased">
        <ThemeProvider>
          <ToastProvider>{children}</ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
