export async function register() {
  // Written as a block (not an early return) so the bundler drops it from the Edge build.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Refuse to start with invalid settings, listing every problem at once. Runs at server start, not at build.
    const { validateConfig } = await import("./lib/config");
    const { logger } = await import("./lib/logger");
    const { errors, warnings, summary } = validateConfig();
    if (errors.length > 0) {
      for (const error of errors) console.error(`Invalid configuration: ${error}`);
      process.exit(1);
    }
    for (const warning of warnings) logger.warn(warning);
    logger.info(
      { version: process.env.NEXT_PUBLIC_VERSION || "dev", commit: process.env.NEXT_PUBLIC_COMMIT_SHA || "unknown" },
      summary,
    );

    const { markShuttingDownOnSigterm } = await import("./lib/shutdown");
    markShuttingDownOnSigterm();
  }
}
