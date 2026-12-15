// Shared via globalThis because instrumentation and route handlers may be bundled as separate module instances.
const SHUTDOWN_KEY = Symbol.for("demerits.shuttingDown");
const INSTALLED_KEY = Symbol.for("demerits.shutdownHookInstalled");

type ShutdownGlobal = typeof globalThis & { [SHUTDOWN_KEY]?: boolean; [INSTALLED_KEY]?: boolean };

export function isShuttingDown(): boolean {
  return (globalThis as ShutdownGlobal)[SHUTDOWN_KEY] === true;
}

/**
 * Flags the process as shutting down on SIGTERM so /api/readyz answers 503. This only adds a listener: Next's
 * standalone server handles SIGTERM itself (stops accepting connections, lets in-flight requests finish, exits).
 * Next skips its own handler when NEXT_MANUAL_SIG_HANDLE is set; ours would then swallow SIGTERM, so it is not
 * installed in that case.
 */
export function markShuttingDownOnSigterm() {
  const g = globalThis as ShutdownGlobal;
  if (process.env.NEXT_MANUAL_SIG_HANDLE || g[INSTALLED_KEY]) return;
  g[INSTALLED_KEY] = true;
  process.once("SIGTERM", () => {
    g[SHUTDOWN_KEY] = true;
  });
}
