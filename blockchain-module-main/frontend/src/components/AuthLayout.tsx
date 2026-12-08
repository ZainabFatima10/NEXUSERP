// src/components/AuthLayout.tsx
//
// Shared shell for the auth screens (Login, Signup): a large rounded panel on
// a blue gradient, split into two equal halves of the screen. The form block
// is centred (both axes) in one half and the animation in the other —
// `formSide` picks which. On mobile the animation is hidden and the form
// takes the full width. Long forms grow the page and scroll with it.
import { ReactNode } from "react";
import { motion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";
import Lottie, { LottieName } from "@/components/Lottie";
import { cn } from "@/lib/utils";

interface Props {
  /** Which animation to show: staff/admin sign-in vs customer sign-up. */
  animation: LottieName;
  animationIcon: LucideIcon;
  /** Which half of the screen holds the form on desktop. */
  formSide: "left" | "right";
  /** Brand link rendered above the card. */
  brand: ReactNode;
  /** Optional content rendered under the card (e.g. a back link). */
  footer?: ReactNode;
  children: ReactNode;
}

const AuthLayout = ({ animation, animationIcon, formSide, brand, footer, children }: Props) => (
  <div className="auth-bg min-h-screen relative overflow-x-hidden">
    {/* Rounded panel behind both halves; it grows with the content */}
    <motion.div
      initial={{ opacity: 0, scale: 0.985 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className="absolute inset-3 sm:inset-5 lg:inset-8 rounded-[28px] sm:rounded-[36px] bg-background/95 border border-border shadow-pop"
      aria-hidden
    />

    {/* Theme toggle sits in the panel corner on the animation's side */}
    <div
      className={cn(
        "absolute z-10 top-7 right-7 sm:top-9 sm:right-9 lg:top-12",
        formSide === "right" ? "lg:right-auto lg:left-12" : "lg:right-12"
      )}
    >
      <ThemeToggle />
    </div>

    {/* Two equal halves of the screen */}
    <div className="relative min-h-screen grid lg:grid-cols-2">
      <div
        className={cn(
          "flex items-center justify-center px-7 py-20 sm:px-12 lg:px-16",
          formSide === "right" && "lg:order-2"
        )}
      >
        <div className="w-full max-w-[400px]">
          {brand}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
            className="auth-card p-6 sm:p-8"
          >
            {children}
          </motion.div>
          {footer}
        </div>
      </div>

      {/* Animation — desktop only */}
      <div className="hidden lg:flex items-center justify-center px-12 py-20">
        <Lottie name={animation} icon={animationIcon} className="w-full max-w-[420px]" />
      </div>
    </div>
  </div>
);

export default AuthLayout;
