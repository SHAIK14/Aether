"use client";

import {
  cloneElement,
  forwardRef,
  isValidElement,
  useId,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
} from "react";

function cx(...values: Array<string | false | null | undefined>) {
  return values.filter(Boolean).join(" ");
}

type ButtonVariant = "primary" | "secondary" | "ghost";

export function Button({
  variant = "secondary",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return <button className={cx("ui-button", className)} data-variant={variant} {...props} />;
}

export function IconButton({
  label,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      className={cx("ui-icon-button", className)}
      aria-label={label}
      title={label}
      {...props}
    />
  );
}

export function Surface({
  as: Tag = "section",
  panel = false,
  className,
  ...props
}: HTMLAttributes<HTMLElement> & {
  as?: "article" | "aside" | "div" | "section";
  panel?: boolean;
}) {
  return <Tag className={cx(panel ? "ui-panel" : "ui-surface", className)} {...props} />;
}

type BadgeTone = "neutral" | "accent" | "up" | "down" | "warning";

export function Badge({
  tone = "neutral",
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return <span className={cx("ui-badge", className)} data-tone={tone} {...props} />;
}

export function SegmentedControl({
  label,
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & { label: string }) {
  return (
    <div
      className={cx("ui-segmented", className)}
      role="group"
      aria-label={label}
      {...props}
    />
  );
}

export const Field = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Field({ className, ...props }, ref) {
    return <input ref={ref} className={cx("ui-field", className)} {...props} />;
  },
);

export function StatBlock({
  label,
  value,
  detail,
  tone = "neutral",
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  detail?: ReactNode;
  /** Colour the value only when it is a signed figure; labels stay neutral. */
  tone?: "neutral" | "accent" | "up" | "down" | "warning";
  className?: string;
}) {
  const valueTone = {
    neutral: "text-primary",
    accent: "text-primary",
    up: "text-up",
    down: "text-down",
    warning: "text-warning",
  }[tone];

  return (
    <div className={cx("ui-stat", className)}>
      <div className="text-xs font-medium text-secondary">{label}</div>
      <div className={cx("mt-1 font-data text-2xl font-semibold tracking-tight", valueTone)}>{value}</div>
      {detail != null && <div className="mt-1 text-xs text-muted">{detail}</div>}
    </div>
  );
}

export function Feedback({
  tone = "neutral",
  title,
  children,
  className,
}: {
  tone?: "neutral" | "error";
  title?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cx("ui-feedback", className)}
      data-tone={tone}
      role={tone === "error" ? "alert" : "status"}
    >
      <div>
        {title != null && <div className="font-semibold text-primary">{title}</div>}
        <div className={title != null ? "mt-0.5" : undefined}>{children}</div>
      </div>
    </div>
  );
}

export function Tooltip({
  label,
  children,
  className,
}: {
  label: ReactNode;
  children: ReactElement<{ "aria-describedby"?: string }>;
  className?: string;
}) {
  const id = useId();
  if (!isValidElement(children)) return children;

  return (
    <span className="group/tooltip relative inline-flex">
      {cloneElement(children, { "aria-describedby": id })}
      <span
        id={id}
        role="tooltip"
        className={cx(
          "ui-tooltip pointer-events-none invisible absolute bottom-[calc(100%+6px)] left-1/2 z-[100] -translate-x-1/2 opacity-0 transition-[opacity,visibility] duration-150 group-hover/tooltip:visible group-hover/tooltip:opacity-100 group-focus-within/tooltip:visible group-focus-within/tooltip:opacity-100",
          className,
        )}
      >
        {label}
      </span>
    </span>
  );
}
