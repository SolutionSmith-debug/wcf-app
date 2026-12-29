// Writes wrangler.release.jsonc for the automatic dev-site release (.github/workflows/release.yml): wrangler.jsonc, then the
// private settings in DEV_SITE_CONFIG (a wrangler.local.jsonc), then the switches in dev-site.jsonc.
// It refuses anything that isn't the dev site on a Salesforce sandbox. Never prints a value: this repository's logs are public.
import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

const stop = (why) => { console.error(`Release stopped: ${why}`); process.exit(1); };
const parse = (name, text) => {
  const { config, error } = ts.parseConfigFileTextToJson(name, text);
  if (error || !config) stop(`${name} can't be read`);
  return config;
};
const base = parse("wrangler.jsonc", readFileSync("wrangler.jsonc", "utf8"));
const own = parse("DEV_SITE_CONFIG", process.env.DEV_SITE_CONFIG ?? "");
const on = parse("dev-site.jsonc", readFileSync("dev-site.jsonc", "utf8"));

const out = {
  ...base,
  account_id: own.account_id,
  workers_dev: true,
  vars: { ...base.vars, ...own.vars, ...on.vars },
  d1_databases: base.d1_databases.map((d) => ({ ...d, database_id: own.d1_databases?.find((o) => o.binding === d.binding)?.database_id })),
};
const v = out.vars, host = (u) => { try { return new URL(u).hostname; } catch { return ""; } };
if (own.name !== base.name || out.name !== "wcf-app") stop("the settings are for another Worker");
if (!/^[0-9a-f]{32}$/.test(out.account_id ?? "")) stop("no Cloudflare account id");
if (out.d1_databases.some((d) => !/^[0-9a-f-]{36}$/.test(d.database_id ?? ""))) stop("no database id");
if (host(v.APP_ORIGIN) !== "wcf-app.warriorschoice.workers.dev") stop("APP_ORIGIN isn't the dev site");
if (v.SF_LOGIN_URL !== "https://test.salesforce.com" || !host(v.SF_MEMBER_URL).endsWith("--letterfix.sandbox.my.salesforce.com")) stop("Salesforce isn't LetterFix");
if (v.DEV_MOCK !== "0" || v.WP_EVENTS_LIVE !== "0" || v.MAIL_MODE === "send" || v.MAIL_ALLOW === "*") stop("a setting that isn't for the dev site is on");
if (v.STRIPE_LIVE === "1") stop("the dev site never charges a real card");
if (out.routes || out.route) stop("the dev site has no routes");

writeFileSync("wrangler.release.jsonc", JSON.stringify(out, null, 2));
console.log("Dev-site settings are ready.");
