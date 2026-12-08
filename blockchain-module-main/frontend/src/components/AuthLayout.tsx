// src/components/AuthLayout.tsx
//
// Shared shell for the auth screens (Login, Signup): a large rounded panel on
// a blue gradient, an animation on the left and a floating gradient card with
// the form on the right. On mobile the animation is hidden and the card is
// full width. Long forms scroll with the page.
import { ReactNode } from "react";
import { motion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";
import Lottie, { LottieName } from "@/components/Lottie";

interface Props {
  /** Which animation to show: staff/admin sign-in vs customer sign-up. */
  animation: LottieName;
  animationIcon: LucideIcon;
  /** Brand link rendered above the card. */
  brand: ReactNode;
  /** Optional content rendered under the card (e.g. a back link). */
  footer?: ReactNode;
  children: ReactNode;
}

const AuthLayout = ({ animation, animationIcon, brand, footer, children }: Props) => (
  <div className="auth-bg min-h-screen relative overflow-x-hidden flex items-center justify-center px-3 py-6 sm:px-6 sm:py-10">
    {/* Decorative corner tiles, echoing the reference */}
    <div className="absolute top-6 right-6 hidden sm:grid grid-cols-6 gap-1.5 pointer-events-none" aria-hidden>
      {Array.from({ length: 12 }).map((_, i) => (
        <span key={i} className="w-2.5 h-2.5 rounded-[3px] bg-primary-foreground/25" />
      ))}
    </div>
    <div className="absolute bottom-8 left-8 hidden sm:block w-28 h-28 rounded-2xl border border-primary-foreground/25 pointer-events-none" aria-hidden />
    <div className="absolute bottom-16 left-16 hidden sm:block w-28 h-28 rounded-2xl border border-primary-foreground/15 pointer-events-none" aria-hidden />

    <motion.div
      initial={{ opacity: 0, y: 16, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className="relative w-full max-w-5xl rounded-[28px] sm:rounded-[36px] bg-background/95 border border-border shadow-pop"
    >
      <div className="absolute top-4 right-4 sm:top-5 sm:right-6 lg:right-auto lg:left-6 z-10">
        <ThemeToggle />
      </div>

      <div className="grid lg:grid-cols-[1.1fr_minmax(0,400px)] items-center gap-6 lg:gap-4 p-4 pt-16 sm:p-8 sm:pt-16 lg:p-10">
        {/* Animation — desktop only */}
        <div className="hidden lg:flex items-center justify-center min-h-[460px]">
          <Lottie name={animation} icon={animationIcon} className="w-full max-w-[420px]" />
        </div>

        <div className="w-full max-w-md mx-auto lg:max-w-none lg:-mr-16 xl:-mr-20">
          {brand}
          <motion.div
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.5, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
            className="auth-card p-6 sm:p-8"
          >
            {children}
          </motion.div>
          {footer}
        </div>
      </div>
    </motion.div>
  </div>
);

export default AuthLayout;
