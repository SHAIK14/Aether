"use client";

/** "Notify me when the page is closed" for chart alerts. Server alerts need a signed-in
 * user (alerts are read from their store) and push needs this browser's permission. */

import { useAuth } from "@clerk/nextjs";
import { useEffect, useState } from "react";
import { useAdminSession } from "@/lib/useAdminSession";
import { enablePush, pushState, testPush, type PushState } from "./push";

const TEXT: Record<PushState, string> = {
  unsupported: "This browser can't receive push notifications.",
  off: "Get a notification even when Aether is closed.",
  on: "Notifications are on for this browser.",
  denied: "Notifications are blocked for this site in the browser settings.",
  unconfigured: "Push is not set up on the server (VAPID keys).",
};

export function PushControl({ onState }: { onState?: (on: boolean) => void }) {
  const { isSignedIn } = useAuth();
  const { getToken } = useAdminSession();
  const [state, setState] = useState<PushState | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    void pushState().then(setState);
  }, []);
  useEffect(() => onState?.(state === "on"), [state, onState]);

  if (!isSignedIn) return <div style={{ fontSize: 12, opacity: 0.8 }}>Sign in to have alerts checked by the server and pushed to you.</div>;
  if (!state) return null;
  const btn = { height: 26, padding: "0 10px", borderRadius: 6, border: "1px solid var(--ce-border)", background: "transparent", color: "inherit", cursor: "pointer", fontSize: 12 } as const;

  return (
    <div style={{ display: "grid", gap: 4, fontSize: 12 }}>
      <span style={{ opacity: 0.8 }}>{msg ?? TEXT[state]}</span>
      <span style={{ display: "flex", gap: 6 }}>
        {state === "off" && (
          <button
            type="button"
            style={btn}
            onClick={() =>
              void enablePush(getToken)
                .then((s) => (setState(s), setMsg(null)))
                .catch((e: Error) => setMsg(e.message))
            }
          >
            Enable push notifications
          </button>
        )}
        {state === "on" && (
          <button type="button" style={btn} onClick={() => void testPush(getToken).then(() => setMsg("Test sent.")).catch((e: Error) => setMsg(e.message))}>
            Send a test
          </button>
        )}
      </span>
    </div>
  );
}
