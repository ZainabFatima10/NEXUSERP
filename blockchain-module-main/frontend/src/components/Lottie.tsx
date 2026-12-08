// src/components/Lottie.tsx
//
// One place for every Lottie animation in the app.
//
//   <Lottie name="login-security" icon={ShieldCheck} className="w-80 h-80" />
//
// - Files are local only (no hotlinking): drop `<name>.lottie` (preferred) or
//   `<name>.json` into src/assets/lottie/ and it is picked up automatically.
//   See ANIMATION_CREDITS.md for the expected names and sources.
// - Until a file exists, a themed animated illustration is shown instead, so
//   no screen is ever blank or broken.
// - The player is lazy-loaded, paused while off screen, and frozen on its
//   first frame when the visitor prefers reduced motion.
// - Purely decorative: aria-hidden, pointer-events none, never blocks input.
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import type { DotLottie } from "@lottiefiles/dotlottie-react";
import { cn } from "@/lib/utils";

export type LottieName =
  | "login-security"
  | "signup-customer"
  | "hero-grid"
  | "module-analytics"
  | "module-handshake"
  | "module-voice"
  | "vendor-handshake"
  | "success"
  | "error"
  | "loading"
  | "empty"
  | "delivery"
  | "voice-wave"
  | "not-found";

const files = import.meta.glob("../assets/lottie/*.{lottie,json}", {
  query: "?url",
  import: "default",
}) as Record<string, () => Promise<string>>;

const findFile = (name: string) =>
  files[`../assets/lottie/${name}.lottie`] ?? files[`../assets/lottie/${name}.json`];

/** True once a local file for this animation has been added. */
export const hasLottie = (name: LottieName) => !!findFile(name);

const Player = lazy(() =>
  import("@lottiefiles/dotlottie-react").then((m) => ({ default: m.DotLottieReact }))
);

interface IllustrationProps {
  icon?: LucideIcon;
  className?: string;
  /** Smaller, quieter version for inline spots (empty states, cards). */
  compact?: boolean;
}

/** Themed fallback: a "grid node" with pulsing rings and orbiting current dots. */
export const Illustration = ({ icon: Icon, className, compact = false }: IllustrationProps) => {
  const reduce = useReducedMotion();
  const rings = compact ? [0.62, 0.92] : [0.46, 0.7, 0.94];
  return (
    <div className={cn("relative aspect-square", className)} aria-hidden>
      {rings.map((scale, i) => (
        <motion.span
          key={scale}
          className="absolute inset-0 m-auto rounded-full border border-primary/25"
          style={{ width: `${scale * 100}%`, height: `${scale * 100}%` }}
          animate={reduce ? undefined : { opacity: [0.35, 0.9, 0.35], scale: [1, 1.03, 1] }}
          transition={{ duration: 3.2, repeat: Infinity, delay: i * 0.45, ease: "easeInOut" }}
        />
      ))}
      {rings.map((scale, i) => (
        <motion.span
          key={`orbit-${scale}`}
          className="absolute inset-0 m-auto"
          style={{ width: `${scale * 100}%`, height: `${scale * 100}%` }}
          animate={reduce ? undefined : { rotate: i % 2 === 0 ? 360 : -360 }}
          transition={{ duration: 14 + i * 6, repeat: Infinity, ease: "linear" }}
        >
          <span
            className={cn(
              "absolute left-1/2 -translate-x-1/2 -top-1 rounded-full",
              compact ? "w-1.5 h-1.5" : "w-2.5 h-2.5",
              i % 2 === 0 ? "bg-primary" : "bg-accent"
            )}
            style={{ boxShadow: "0 0 12px 2px hsl(var(--accent) / 0.6)" }}
          />
        </motion.span>
      ))}
      <motion.div
        className="absolute inset-0 m-auto w-[30%] h-[30%] rounded-[28%] bg-gradient-to-br from-primary to-accent text-primary-foreground flex items-center justify-center"
        style={{ boxShadow: "0 18px 40px -14px hsl(var(--primary) / 0.7)" }}
        animate={reduce ? undefined : { y: [0, -6, 0] }}
        transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
      >
        {Icon && <Icon className="w-1/2 h-1/2" strokeWidth={1.75} />}
      </motion.div>
    </div>
  );
};

interface LottieProps extends IllustrationProps {
  name: LottieName;
  loop?: boolean;
}

const Lottie = ({ name, icon, className, compact, loop = true }: LottieProps) => {
  const reduce = useReducedMotion();
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<DotLottie | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const loader = findFile(name);

  // Only fetch + play while on screen
  useEffect(() => {
    const el = hostRef.current;
    if (!el || !loader) return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, [loader]);

  useEffect(() => {
    if (!loader || !visible || src) return;
    let cancelled = false;
    loader().then((url) => { if (!cancelled) setSrc(url); }).catch(() => {});
    return () => { cancelled = true; };
  }, [loader, visible, src]);

  useEffect(() => {
    const p = playerRef.current;
    if (!p || reduce) return;
    if (visible) p.play(); else p.pause();
  }, [visible, reduce]);

  if (!loader) return <Illustration icon={icon} className={className} compact={compact} />;

  const fallback = <Illustration icon={icon} className="w-full h-full" compact={compact} />;
  return (
    <div ref={hostRef} className={cn("relative aspect-square pointer-events-none", className)} aria-hidden>
      {src ? (
        <Suspense fallback={fallback}>
          <Player
            src={src}
            loop={loop}
            autoplay={!reduce}
            dotLottieRefCallback={(p) => { playerRef.current = p; }}
            style={{ width: "100%", height: "100%" }}
          />
        </Suspense>
      ) : (
        fallback
      )}
    </div>
  );
};

export default Lottie;
