/** Web push for chart alerts: the server sends a notification when an alert fires,
 * even with every Aether tab closed. Needs a signed-in user and the server's VAPID key. */

export type PushState = "unsupported" | "off" | "on" | "denied" | "unconfigured";

function keyBytes(b64: string): Uint8Array {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export async function pushState(): Promise<PushState> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

export async function enablePush(getToken: () => Promise<string | null>): Promise<PushState> {
  if ((await pushState()) === "unsupported") return "unsupported";
  const { key } = (await fetch("/api/v1/push/key", { cache: "no-store" }).then((r) => r.json())) as { key: string | null };
  if (!key) return "unconfigured";
  if ((await Notification.requestPermission()) !== "granted") return "denied";
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) as BufferSource }));
  const token = await getToken();
  const res = await fetch("/api/v1/me/push", {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ subscription: sub.toJSON() }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail ?? `Push sign-up failed (${res.status})`);
  return "on";
}

export async function testPush(getToken: () => Promise<string | null>): Promise<void> {
  const token = await getToken();
  const res = await fetch("/api/v1/me/push/test", { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail ?? `Test failed (${res.status})`);
}
