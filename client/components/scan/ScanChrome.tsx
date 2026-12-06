"use client";

import { useState, type ReactNode } from "react";

const btn =
  "inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-page text-secondary transition-colors hover:border-primary hover:bg-hover hover:text-primary disabled:opacity-35";

export function ScanChrome({
  dirty,
  isDefault,
  canDelete,
  flash,
  onSave,
  onSaveAs,
  onDefault,
  onNew,
  onDelete,
  watch,
}: {
  /** Bell: alert on stocks that newly match this saved scan (needs sign-in). */
  watch?: { on: boolean; can: boolean; onToggle: () => void };
  dirty: boolean;
  isDefault: boolean;
  canDelete: boolean;
  flash: string | null;
  onSave: () => void;
  onSaveAs: () => void;
  onDefault: () => void;
  onNew: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex items-center gap-1">
      {flash ? (
        <span className="font-data mr-1 text-xs text-secondary">{flash}</span>
      ) : dirty ? (
        <span className="font-data mr-1 text-xs text-muted">unsaved</span>
      ) : null}
      <IconBtn title={dirty ? "Save (unsaved changes)" : "Save"} onClick={onSave}>
        <IconSave />
        {dirty && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-primary" />}
      </IconBtn>
      <IconBtn title="Save as a new scan" onClick={onSaveAs}>
        <IconSaveAs />
      </IconBtn>
      <IconBtn title={isDefault ? "This is the default scan" : "Set as default on open"} onClick={onDefault}>
        <IconStar filled={isDefault} />
      </IconBtn>
      {watch && (
        <IconBtn
          title={
            !watch.can
              ? "Sign in and save this scan to get alerts on new matches"
              : watch.on
                ? "Alerts on: you'll be told after each close when a stock newly matches. Click to stop."
                : "Alert me after each close when a stock newly matches this scan"
          }
          onClick={watch.onToggle}
        >
          <IconBell on={watch.on} />
          {watch.on && (
            <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-up" />
          )}
        </IconBtn>
      )}
      <IconBtn title="New blank scan" onClick={onNew}>
        <IconPlus />
      </IconBtn>
      {canDelete && (
        <IconBtn title="Delete this saved scan" onClick={onDelete} danger>
          <IconTrash />
        </IconBtn>
      )}
    </div>
  );
}

function IconBtn({
  title,
  onClick,
  children,
  danger,
}: {
  title: string;
  onClick: () => void;
  children: ReactNode;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`${btn} relative ${danger ? "hover:border-down hover:text-down" : ""}`}
    >
      {children}
    </button>
  );
}

export function useFlash() {
  const [flash, setFlash] = useState<string | null>(null);
  const show = (text: string) => {
    setFlash(text);
    window.setTimeout(() => setFlash(null), 1800);
  };
  return { flash, show };
}

function IconSave() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M5 5h11l3 3v11H5V5Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M8 5v5h8V5M8 19v-6h8v6" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function IconSaveAs() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M5 5h11l3 3v11H5V5Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M12 10v7m0 0 2.5-2.5M12 17l-2.5-2.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function IconStar({ filled }: { filled: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} aria-hidden>
      <path
        d="m12 3.5 2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 15.8 7.2 18.4l.9-5.4-3.9-3.8 5.4-.8L12 3.5Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconPlus() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function IconTrash() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M5 7h14M9 7V5h6v2m-8 0 1 12h8l1-12"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconBell({ on }: { on: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill={on ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden
    >
      <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0" />
    </svg>
  );
}
