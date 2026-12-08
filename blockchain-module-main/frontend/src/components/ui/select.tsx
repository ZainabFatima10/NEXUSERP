// src/components/ui/select.tsx
//
// The one dropdown used across the app (Radix Select, shadcn-style).
//
// It is a drop-in for a native <select>: same `value`, same
// `onChange={(e) => ... e.target.value}`, same <option> children — so every
// screen keeps its options, values, defaults and handlers untouched, and
// only the look changes:
//
//   <Select value={status} onChange={(e) => setStatus(e.target.value)}>
//     <option value="">All</option>
//     {items.map((i) => <option key={i} value={i}>{i}</option>)}
//   </Select>
//
// <option> elements are only read for their props; they are never rendered.
import { Children, Fragment, isValidElement, ReactElement, ReactNode, useRef } from "react";
import * as RadixSelect from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SelectChangeEvent {
  target: { value: string };
}

interface SelectProps {
  value?: string;
  onChange?: (e: SelectChangeEvent) => void;
  children?: ReactNode;
  /** Only layout classes (width, flex, margin) are honoured — the look is fixed. */
  className?: string;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  id?: string;
  "aria-label"?: string;
  /** Runs after the list closes, like a native select losing focus. */
  onBlur?: () => void;
}

interface ParsedOption {
  value: string;
  label: ReactNode;
  disabled?: boolean;
}

// Radix does not allow "" as an item value, but native selects use it all the
// time for "All …" / placeholder options. Map it to a private sentinel.
const EMPTY = "__nexus_select_empty__";
const toInner = (v: string) => (v === "" ? EMPTY : v);
const toOuter = (v: string) => (v === EMPTY ? "" : v);

const textOf = (node: ReactNode): string =>
  Children.toArray(node)
    .map((c) => (typeof c === "string" || typeof c === "number" ? String(c) : ""))
    .join("");

const parseOptions = (children: ReactNode): ParsedOption[] => {
  const out: ParsedOption[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const el = child as ReactElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>;
    if (el.type === Fragment) {
      out.push(...parseOptions(el.props.children));
      return;
    }
    if (el.type !== "option") return;
    const value = el.props.value !== undefined ? String(el.props.value) : textOf(el.props.children);
    out.push({ value, label: el.props.children, disabled: el.props.disabled });
  });
  return out;
};

const LAYOUT_CLASS = /^(?:[a-z]+:)*(?:w-|min-w-|max-w-|flex-|shrink|grow|basis-|m[trblxy]?-|-m[trblxy]?-|col-span-|self-|justify-self-)/;
const layoutOnly = (className?: string) =>
  (className || "").split(/\s+/).filter((c) => LAYOUT_CLASS.test(c)).join(" ");

export const Select = ({
  value = "",
  onChange,
  children,
  className,
  disabled,
  required,
  name,
  id,
  "aria-label": ariaLabel,
  onBlur,
}: SelectProps) => {
  // Called on the next tick so the handler sees the value that was just picked
  const onBlurRef = useRef(onBlur);
  onBlurRef.current = onBlur;
  const options = parseOptions(children);
  const hasValue = options.some((o) => o.value === value);

  return (
    <RadixSelect.Root
      // Like a native select, fall back to the first option when the value is unknown
      value={hasValue ? toInner(value) : options[0] ? toInner(options[0].value) : undefined}
      onValueChange={(v) => onChange?.({ target: { value: toOuter(v) } })}
      onOpenChange={(open) => {
        if (!open) setTimeout(() => onBlurRef.current?.(), 0);
      }}
      disabled={disabled}
      required={required}
      name={name}
    >
      <RadixSelect.Trigger
        id={id}
        aria-label={ariaLabel}
        className={cn(
          "group inline-flex h-10 items-center justify-between gap-2 rounded-xl border border-input bg-card px-3.5 text-sm text-foreground",
          "transition-[border-color,box-shadow,background-color] duration-150",
          "hover:border-primary/50 focus:outline-none focus-visible:outline-none focus:border-primary focus:ring-4 focus:ring-primary/15",
          "data-[state=open]:border-primary data-[state=open]:ring-4 data-[state=open]:ring-primary/15",
          "disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-input",
          "[&>span:first-child]:truncate [&>span:first-child]:text-left",
          layoutOnly(className)
        )}
      >
        <RadixSelect.Value />
        <RadixSelect.Icon asChild>
          <ChevronDown
            size={16}
            className="flex-shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180"
          />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>

      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          sideOffset={6}
          className={cn(
            "z-[300] min-w-[var(--radix-select-trigger-width)] max-w-[min(92vw,28rem)] max-h-[min(20rem,var(--radix-select-content-available-height))]",
            "overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-pop",
            "origin-[var(--radix-select-content-transform-origin)] data-[state=open]:animate-select-in data-[state=closed]:animate-select-out"
          )}
        >
          <RadixSelect.Viewport className="p-1 scroll-thin">
            {options.map((o) => (
              <RadixSelect.Item
                key={o.value}
                value={toInner(o.value)}
                disabled={o.disabled}
                className={cn(
                  "relative flex cursor-pointer select-none items-center rounded-lg py-2 pl-3 pr-9 text-sm outline-none transition-colors",
                  "data-[highlighted]:bg-primary/10 data-[highlighted]:text-foreground",
                  "data-[state=checked]:font-semibold data-[state=checked]:text-primary",
                  "data-[disabled]:pointer-events-none data-[disabled]:opacity-50"
                )}
              >
                <RadixSelect.ItemText>{o.label}</RadixSelect.ItemText>
                <RadixSelect.ItemIndicator className="absolute right-3 inline-flex items-center">
                  <Check size={14} />
                </RadixSelect.ItemIndicator>
              </RadixSelect.Item>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
};

export default Select;
