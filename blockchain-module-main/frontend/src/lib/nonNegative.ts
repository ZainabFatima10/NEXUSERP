import type { ClipboardEvent, KeyboardEvent, WheelEvent } from "react";

// Quantities, prices and other money/stock figures can never be negative.
// `min={0}` alone only affects the spinner arrows and form validation, so a
// "-" can still be typed or pasted. Spread these props onto every such
// <input type="number"> and pass its value through `nonNegative()`.

const blockKeys = (keys: string[]) => (e: KeyboardEvent<HTMLInputElement>) => {
  if (keys.includes(e.key)) e.preventDefault();
};

const blockPaste = (pattern: RegExp) => (e: ClipboardEvent<HTMLInputElement>) => {
  if (pattern.test(e.clipboardData.getData("text"))) e.preventDefault();
};

// Scrolling over a focused number input silently changes its value.
const stopWheel = (e: WheelEvent<HTMLInputElement>) => e.currentTarget.blur();

/** Decimal amounts: prices, quantities in kg/m, PKR values. */
export const nonNegativeInputProps = {
  min: 0,
  step: "any",
  inputMode: "decimal" as const,
  onKeyDown: blockKeys(["-", "+", "e", "E"]),
  onPaste: blockPaste(/[-+eE]/),
  onWheel: stopWheel,
};

/** Whole numbers: days, years, unit counts. */
export const nonNegativeIntProps = {
  min: 0,
  step: 1,
  inputMode: "numeric" as const,
  onKeyDown: blockKeys(["-", "+", "e", "E", ".", ","]),
  onPaste: blockPaste(/[^0-9]/),
  onWheel: stopWheel,
};

/** Drops any minus sign that got in some other way (autofill, drag-and-drop). */
export const nonNegative = (raw: string): string => raw.replace(/-/g, "");
