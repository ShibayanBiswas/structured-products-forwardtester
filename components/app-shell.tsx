"use client";

import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { Activity, Database, Home, Moon, Route, Server, Sun, Upload } from "lucide-react";
import { clsx } from "clsx";

import { useTheme } from "@/components/theme-provider";

const SECTIONS = [
  { href: "/", label: "Home", icon: Home, match: (p: string) => p === "/" },
  { href: "/forwardtester", label: "Forwardtester", icon: Route, match: (p: string) => p.startsWith("/forwardtester") },
  { href: "/intel", label: "Intel", icon: Database, match: (p: string) => p.startsWith("/intel") },
  { href: "/upload", label: "Upload", icon: Upload, match: (p: string) => p.startsWith("/upload") },
] as const;

function BrandLogo() {
  const { theme } = useTheme();
  return (
    <Link href="/" className="flex shrink-0 items-center transition-transform hover:scale-[1.02]">
      <Image
        src={theme === "dark" ? "/brand/arwl-logo-white.png" : "/brand/arwl-logo.png"}
        alt="Anand Rathi Wealth"
        width={148}
        height={42}
        priority
        className="h-8 w-auto sm:h-10"
      />
    </Link>
  );
}

function DeskClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return <span suppressHydrationWarning>Desk clock {now ? now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : ""}</span>;
}

export function AppShell({ children, subNav }: { children: ReactNode; subNav?: ReactNode }) {
  const pathname = usePathname();
  const { theme, toggle } = useTheme();
  const reduce = useReducedMotion();

  return (
    <div className="relative flex min-h-screen flex-col bg-mesh">
      <header className="brand-header font-ui">
        <div className="brand-header-glow" />
        <div className="brand-header-row">
          <div className="flex min-w-0 items-center gap-4">
            <BrandLogo />
            <div className="min-w-0 border-l border-[color:var(--ar-border)] pl-3 sm:pl-4">
              <h1 className="brand-title">Structured Products Forwardtester</h1>
            </div>
          </div>
          <button type="button" onClick={toggle} className="btn-ghost" aria-label="Toggle theme">
            {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            <span className="hidden md:inline">{theme === "dark" ? "Light" : "Dark"}</span>
          </button>
        </div>
        <nav className="nav-band" aria-label="Main">
          <div className="nav-track">
            {SECTIONS.map((s) => {
              const active = s.match(pathname);
              const Icon = s.icon;
              return (
                <Link key={s.href} href={s.href} className={clsx("nav-tab", active && "nav-tab--active")}>
                  {active ? (
                    <motion.span
                      className="nav-tab-glow"
                      layoutId={reduce ? undefined : "main-nav-glow"}
                      transition={{ type: "spring", stiffness: 420, damping: 28 }}
                    />
                  ) : null}
                  <Icon className="relative z-10 h-4 w-4" aria-hidden />
                  <span className="relative z-10">{s.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
        {subNav}
      </header>
      <motion.main
        key={pathname}
        className="relative z-10 w-full min-w-0 flex-1 space-y-4 px-3 py-4 sm:space-y-5 sm:px-4 sm:py-5 lg:px-6"
        initial={reduce ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      >
        {children}
      </motion.main>
      <footer className="relative z-10 mt-6 border-t border-[color:var(--ar-border)] bg-[color:var(--ar-header-bg)] font-ui backdrop-blur-xl">
        <div className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-[11px] text-muted lg:px-6">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <Server className="h-3.5 w-3.5 text-gold" />
              Anand Rathi Wealth Structured Products Forwardtester
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
              <DeskClock />
            </span>
          </div>
          <p className="italic">Model forward test on simulated GBM index paths. Not investment advice.</p>
        </div>
      </footer>
    </div>
  );
}

export function SubNav({ items }: { items: Array<{ id: string; label: string; active: boolean; onClick?: () => void }> }) {
  return (
    <div className="subnav">
      {items.map((i) => (
        <button key={i.id} type="button" onClick={i.onClick} className={clsx("subnav-pill", i.active && "subnav-pill--active")}>
          {i.label}
        </button>
      ))}
    </div>
  );
}
