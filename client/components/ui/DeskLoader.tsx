"use client";

type DeskLoaderProps = {
  label?: string;
  variant?: "page" | "inline" | "fill";
  className?: string;
};

/** Amicro-style morph bars — currentColor, no lime. */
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
    <div className={`${shell} ${className}`} aria-busy="true">
      <div className="desk-morph" aria-hidden>
        <i />
        <i />
        <i />
        <i />
        <i />
      </div>
      <p className="font-data text-[11px] font-semibold uppercase tracking-[0.18em] text-muted" aria-hidden>
        {label}
      </p>
      <span className="sr-only" role="status" aria-live="polite">{label}</span>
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
