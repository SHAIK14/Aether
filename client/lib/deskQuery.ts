export function deskParam(key: string): string | null {
  if (typeof window === "undefined") return null;
  const v = new URLSearchParams(window.location.search).get(key);
  return v && v.trim() ? v : null;
}
