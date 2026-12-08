// src/hooks/use-toast.tsx
import { AnimatePresence, motion } from "framer-motion";
import React, { createContext, useCallback, useContext, useRef, useState } from "react";

export interface ToastOptions {
  title: string;
  description?: string;
  variant?: "default" | "destructive" | "success";
  // Phase 3: requires_action notifications stay until dismissed (no
  // auto-timeout) and carry a deep-link action button. Both optional —
  // every existing toast({ title, description, variant }) call keeps
  // working exactly as before.
  persist?: boolean;
  action?: { label: string; onClick: () => void };
}

interface ToastItem extends ToastOptions {
  id: number;
}

interface ToastContextValue {
  toast: (opts: ToastOptions) => void;
}

const ToastContext = createContext<ToastContextValue>({
  toast: () => {},
});

export const ToastProvider = ({ children }: { children: React.ReactNode }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idRef = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (opts: ToastOptions) => {
      const id = ++idRef.current;
      setToasts((prev) => [...prev, { ...opts, id }]);
      if (!opts.persist) {
        window.setTimeout(() => dismiss(id), 5000);
      }
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div
        className="fixed top-4 right-4 left-4 sm:left-auto z-[400] flex flex-col gap-2 sm:w-full sm:max-w-sm pointer-events-none"
        aria-live="polite"
        role="region"
        aria-label="Notifications"
      >
        <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, x: 40, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            role="status"
            onClick={() => !t.action && dismiss(t.id)}
            className={`pointer-events-auto rounded-2xl border border-border bg-popover text-popover-foreground shadow-pop p-4 pr-8 relative cursor-pointer border-l-4 ${
              t.variant === "destructive"
                ? "border-l-destructive"
                : t.variant === "success"
                ? "border-l-success"
                : "border-l-primary"
            }`}
          >
            <p className="text-sm font-semibold text-foreground">{t.title}</p>
            {t.description && (
              <p className="text-xs text-muted-foreground mt-0.5">{t.description}</p>
            )}
            {t.action && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  t.action!.onClick();
                  dismiss(t.id);
                }}
                className="mt-2 text-xs font-semibold text-primary hover:underline"
              >
                {t.action.label} →
              </button>
            )}
            <button
              onClick={(e) => {
                e.stopPropagation();
                dismiss(t.id);
              }}
              className="absolute top-2 right-2 text-muted-foreground hover:text-foreground text-xs"
              aria-label="Dismiss notification"
            >
              ✕
            </button>
          </motion.div>
        ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = () => useContext(ToastContext);
