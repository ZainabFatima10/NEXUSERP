// src/components/States.tsx
// Shared loading / empty-state artwork. Decorative only — the surrounding
// page keeps its own text.
import { Zap, Inbox } from "lucide-react";
import Lottie from "@/components/Lottie";
import { cn } from "@/lib/utils";

/** Full-area page loader (replaces the plain spinner). */
export const PageLoader = ({ className }: { className?: string }) => (
  <div className={cn("flex items-center justify-center h-64", className)} role="status" aria-label="Loading">
    <Lottie name="loading" icon={Zap} compact className="w-24" />
  </div>
);

/** Small artwork placed above an empty-state message. */
export const EmptyArt = ({ className }: { className?: string }) => (
  <Lottie name="empty" icon={Inbox} compact className={cn("w-20 mx-auto mb-3", className)} />
);
