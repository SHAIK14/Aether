"use client";

type DeskLoaderProps = {
  label?: string;
  /** page = viewport center · inline = compact · fill = stretch into parent */
  variant?: "page" | "inline" | "fill";
  className?: string;
};

/** Shared loader: charcoal Æ, one spin, no card. */
export function DeskLoader({
  label = "Loading",
  variant = "page",
  className = "",
}: DeskLoaderProps) {
  const shell =
    variant === "inline"
      ? "flex items-center justify-center gap-3 py-6"
      : variant === "fill"
        ? "flex min-h-48 flex-col items-center justify-center gap-3"
        : "flex min-h-[calc(100vh-var(--header-h)-24px)] flex-col items-center justify-center gap-3";

  return (
    <div className={`${shell} ${className}`} role="status" aria-live="polite" aria-busy="true">
      <div className="desk-loader-mark" aria-hidden>
        <span className="desk-loader-spin" />
        <span className="desk-loader-core">Æ</span>
      </div>
      <p className="font-data text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
        {label}
      </p>
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function DeskLoaderBlock({
  label = "Loading",
  className = "",
}: {
  label?: string;
  className?: string;
}) {
  return <DeskLoader label={label} variant="fill" className={className} />;
}
