import { defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-pool-workers";
import path from "node:path";

// Worker tests run in workerd (the real runtime) with a Miniflare D1 and the real
// migrations. Secrets are test-only values supplied here.
export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            SF_CLIENT_ID: "test-client-id",
            SF_CLIENT_SECRET: "test-client-secret",
            // The made-up org the tests' staff sign in from: with none, nobody can.
            SF_ORG_ID: "00DWK000000TEST1AA",
            // 32 zero bytes, base64 — test only
            TOKEN_ENC_KEY: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
            // 32 bytes of 0x01, base64 — test only
            MEMBER_KEY: "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=",
          },
        },
      }),
    ],
    test: {
      setupFiles: ["./test/apply-migrations.ts"],
      include: ["test/**/*.test.ts"],
    },
  };
});
