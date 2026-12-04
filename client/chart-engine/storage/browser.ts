/** Storage plug on localStorage. Per browser, per device; the fallback when no
 * server storage is connected. */

import type { Storage } from "../connectors";

export function createBrowserStorage(prefix = "chart-engine:"): Storage {
  return {
    async load<T>(key: string): Promise<T | null> {
      try {
        const raw = window.localStorage.getItem(prefix + key);
        return raw == null ? null : (JSON.parse(raw) as T);
      } catch {
        return null;
      }
    },
    async save<T>(key: string, value: T): Promise<void> {
      try {
        window.localStorage.setItem(prefix + key, JSON.stringify(value));
      } catch {
        // Private mode or quota: the workspace keeps working without persistence.
      }
    },
  };
}
