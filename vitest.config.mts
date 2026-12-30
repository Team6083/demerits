import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    // The tests that need MongoDB share one database (src/lib/data/test-database.ts).
    fileParallelism: !process.env.TEST_DATABASE_URL,
  },
});
