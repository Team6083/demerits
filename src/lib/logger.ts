import pino from "pino";

import { getLogLevel } from "./config";

/**
 * One JSON object per line on stdout. Never log tokens, cookies, Authorization headers, secrets or full query
 * strings; log ids, not record contents.
 */
export const logger = pino({
  level: getLogLevel(),
  base: { app: "demerits" },
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: { level: (label) => ({ level: label }) },
});
