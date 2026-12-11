/** Shared OpenWeights Dark UI primitives (design-spec.md component inventory). */
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

export function Button({
  variant = "primary",
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
}) {
  const base =
    "inline-flex items-center justify-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:opacity-50 disabled:cursor-not-allowed";
  const variants: Record<string, string> = {
    primary: "bg-primary text-bg hover:bg-cyan-300",
    secondary:
      "border border-edge bg-transparent text-ink hover:bg-edge/60 hover:border-ink-faint",
    ghost: "text-ink-dim hover:bg-edge hover:text-ink",
    danger: "border border-danger/50 text-danger hover:bg-danger/10",
  };
  return <button className={`${base} ${variants[variant]} ${className}`} {...rest} />;
}

export function Card({
  className = "",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`rounded-card border border-edge bg-surface shadow-[0_4px_6px_-1px_rgba(0,0,0,0.3)] ${className}`}
    >
      {children}
    </div>
  );
}

export function Badge({
  tone,
  children,
}: {
  tone: "verified" | "unverified" | "info";
  children: ReactNode;
}) {
  const tones: Record<string, string> = {
    verified: "bg-secondary text-bg",
    unverified: "bg-warn text-bg",
    info: "bg-edge text-ink-dim",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-semibold ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center rounded bg-edge px-2 py-1 text-xs font-medium text-ink-dim">
      {children}
    </span>
  );
}

export function StatusDot({
  state,
}: {
  state: "online" | "connecting" | "offline";
}) {
  const colors: Record<string, string> = {
    online: "bg-secondary",
    connecting: "bg-warn ow-pulse",
    offline: "bg-danger",
  };
  return (
    <span
      className={`inline-block h-2 w-2 rounded-full ${colors[state]}`}
      aria-label={state}
    />
  );
}

export function LoadingLine({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-2 text-xs text-ink-dim font-mono">
      <span className="inline-block h-2 w-2 rounded-full bg-primary ow-pulse" />
      {text}
    </div>
  );
}

export const inputClass =
  "w-full rounded-lg border border-edge bg-surface px-4 py-2.5 text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:border-primary";

export function MonoInput({
  className = "",
  ...rest
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${inputClass} font-mono ${className}`} {...rest} />;
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <div className="inline-flex rounded-lg border border-edge bg-surface p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
            value === o.value
              ? "bg-primary text-bg"
              : "text-ink-dim hover:text-ink"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}