import { applyD1Migrations, env } from "cloudflare:test";
import type { D1Migration } from "cloudflare:test";

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      ASSETS: Fetcher;
      TEST_MIGRATIONS: D1Migration[];
      SF_LOGIN_URL: string;
      SF_ORG_LABEL: string;
      SF_ORG_ID?: string;
      SF_CLIENT_ID: string;
      SF_CLIENT_SECRET: string;
      TOKEN_ENC_KEY: string;
      DEV_MOCK?: string;
    }
  }
}
