// src/components/CountUp.tsx
// Animated number counter for KPI values. Purely presentational: the final
// rendered text is exactly what `format(value)` (or String(value)) returns.
import { useEffect, useRef, useState } from "react";
import { animate, useReducedMotion } from "framer-motion";

interface Props {
  value: number;
  format?: (n: number) => string;
  /** Decimal places to keep while counting (defaults to the value's own). */
  decimals?: number;
}

const CountUp = ({ value, format, decimals }: Props) => {
  const reduce = useReducedMotion();
  const from = useRef(0);
  const [shown, setShown] = useState(reduce ? value : 0);
  const places = decimals ?? (Number.isInteger(value) ? 0 : Math.min(2, (String(value).split(".")[1] || "").length));

  useEffect(() => {
    if (reduce || !Number.isFinite(value)) { setShown(value); return; }
    const controls = animate(from.current, value, {
      duration: 0.9,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => setShown(v),
      onComplete: () => { from.current = value; setShown(value); },
    });
    return () => controls.stop();
  }, [value, reduce]);

  const n = shown === value ? value : Number(shown.toFixed(places));
  return <span className="tabular-nums">{format ? format(n) : String(n)}</span>;
};

export default CountUp;
