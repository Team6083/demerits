/**
 * Runs `run` once per key within `windowMs`: a second call with the same key in that window gets the first call's
 * promise instead of running again. A failed run is forgotten at once, so the next call tries again.
 *
 * Used for refreshing the session's access token. The proxy (src/proxy.ts) refreshes it and sends the browser the new
 * session cookie, but the page rendered for that same request still reads the old cookie and asks to refresh with the
 * same refresh token. Keycloak rotates refresh tokens, so a second refresh with it is rejected and the page would
 * render signed out. Sharing the first result avoids that, and also covers requests the browser sends in parallel.
 */
export function shareRecent<T>(windowMs: number, now: () => number = Date.now) {
  const recent = new Map<string, { at: number; result: Promise<T> }>();

  return (key: string, run: () => Promise<T>): Promise<T> => {
    const time = now();
    for (const [k, entry] of recent) if (time - entry.at >= windowMs) recent.delete(k);

    const hit = recent.get(key);
    if (hit) return hit.result;

    const result = run();
    const entry = { at: time, result };
    recent.set(key, entry);
    result.catch(() => {
      if (recent.get(key) === entry) recent.delete(key);
    });
    return result;
  };
}
