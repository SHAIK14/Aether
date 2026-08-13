export function IconGrid1({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" className={className} fill="none" stroke="currentColor" strokeWidth="1.4">
      <rect x="2" y="3" width="12" height="10" rx="1.5" />
    </svg>
  );
}

export function IconGrid2({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" className={className} fill="none" stroke="currentColor" strokeWidth="1.4">
      <rect x="2" y="3" width="5.2" height="10" rx="1" />
      <rect x="8.8" y="3" width="5.2" height="10" rx="1" />
    </svg>
  );
}

export function IconGrid4({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" className={className} fill="none" stroke="currentColor" strokeWidth="1.4">
      <rect x="2" y="2.5" width="5.2" height="5" rx="0.8" />
      <rect x="8.8" y="2.5" width="5.2" height="5" rx="0.8" />
      <rect x="2" y="8.5" width="5.2" height="5" rx="0.8" />
      <rect x="8.8" y="8.5" width="5.2" height="5" rx="0.8" />
    </svg>
  );
}

export function IconSettings({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" className={className} fill="none" stroke="currentColor" strokeWidth="1.4">
      <circle cx="8" cy="8" r="2.2" />
      <path d="M8 1.6v1.6M8 12.8v1.6M14.4 8h-1.6M3.2 8H1.6M12.2 3.8l-1.1 1.1M4.9 11.1l-1.1 1.1M12.2 12.2l-1.1-1.1M4.9 4.9L3.8 3.8" strokeLinecap="round" />
    </svg>
  );
}

export function IconExpand({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" className={className} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />
    </svg>
  );
}

export function IconCollapse({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" className={className} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" />
    </svg>
  );
}

export function IconTable({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" className={className} fill="none" stroke="currentColor" strokeWidth="1.3">
      <rect x="2" y="2.5" width="12" height="11" rx="1.2" />
      <path d="M2 6.3h12M6.3 6.3v7.2" strokeLinecap="round" />
    </svg>
  );
}

export function IconCandles({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" className={className} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
      <path d="M4 3v2.4M4 10.6V13" />
      <rect x="2.4" y="5.4" width="3.2" height="5.2" rx="0.6" />
      <path d="M8 2v1.6M8 9.4V14" />
      <rect x="6.4" y="3.6" width="3.2" height="5.8" rx="0.6" />
      <path d="M12 4v1.8M12 10.2V12.4" />
      <rect x="10.4" y="5.8" width="3.2" height="4.4" rx="0.6" />
    </svg>
  );
}
