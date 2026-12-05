"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { clsx } from "clsx";

type Tone = "success" | "error" | "info";
type Toast = { id: number; tone: Tone; title: string; detail?: string };
type Push = (tone: Tone, title: string, detail?: string) => void;

const ToastContext = createContext<Push>(() => {});

const ICONS = { success: CheckCircle2, error: AlertTriangle, info: Info } as const;

/** Desk popups, bottom right, auto dismiss. Errors stay longer. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const push = useCallback<Push>(
    (tone, title, detail) => {
      const id = ++seq.current;
      setToasts((t) => [...t.filter((x) => x.title !== title || x.detail !== detail).slice(-3), { id, tone, title, detail }]);
      window.setTimeout(() => dismiss(id), tone === "error" ? 8000 : 4200);
    },
    [dismiss],
  );

  const value = useMemo(() => push, [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        <AnimatePresence initial={false}>
          {toasts.map((t) => {
            const Icon = ICONS[t.tone];
            return (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 16, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, x: 24, transition: { duration: 0.18 } }}
                transition={{ type: "spring", stiffness: 380, damping: 30 }}
                className={clsx("toast", `toast--${t.tone}`)}
              >
                <Icon className="toast-icon h-5 w-5 shrink-0" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="toast-title">{t.title}</p>
                  {t.detail ? <p className="toast-detail">{t.detail}</p> : null}
                </div>
                <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): Push {
  return useContext(ToastContext);
}
