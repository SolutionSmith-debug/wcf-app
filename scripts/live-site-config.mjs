// Writes wrangler.live.jsonc for the live app: wrangler.jsonc, then the private settings in wrangler.live-local.jsonc (account and
// database ids, addresses, mailboxes), then the switches in live-site.jsonc. It refuses anything that would mix the live app with
// the development site: the same Worker, database, bucket, address or flood counts, or a Salesforce sandbox. Never prints a value.
import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

const stop = (why) => { console.error(`Stopped: ${why}`); process.exit(1); };
const read = (name) => {
  let text;
  try { text = readFileSync(name, "utf8"); } catch { stop(`${name} is missing. README "The live app".`); }
  const { config, error } = ts.parseConfigFileTextToJson(name, text);
  if (error || !config) stop(`${name} can't be read`);
  return config;
};
const base = read("wrangler.jsonc"), own = read("wrangler.live-local.jsonc"), on = read("live-site.jsonc"), dev = read("dev-site.jsonc");

// The live app's own web address (Seth, Dec 29 2026: wcf-app.warriorschoice.org) reaches the Worker through WCF's linking domain
// at Cloudflare. That domain's name is `link_zone` in the private settings; until it is there, the app is only on its workers.dev address.
const host = ((u) => { try { return new URL(u).hostname; } catch { return ""; } })(own.vars?.APP_ORIGIN), zone = own.link_zone;
const NAME = "wcf-app-live", DB = "wcf-app-live-db", BUCKET = "wcf-app-live-media";
const out = {
  ...base,
  name: NAME,
  account_id: own.account_id,
  // With the web address on, the workers.dev one goes off, or it stays a way around Cloudflare's own rules.
  workers_dev: !zone,
  preview_urls: false,
  ...(zone ? { routes: [{ pattern: `${host}/*`, zone_name: zone }] } : {}),
  // Flood counts belong to the whole Cloudflare account, so the live app needs numbers of its own.
  ratelimits: base.ratelimits.map((r) => ({ ...r, namespace_id: String(Number(r.namespace_id) + 100) })),
  vars: { ...base.vars, ...own.vars, ...on.vars },
  d1_databases: base.d1_databases.map((d) => ({ ...d, database_name: DB, database_id: own.database_id })),
  r2_buckets: base.r2_buckets.map((b) => ({ ...b, bucket_name: BUCKET })),
};
const v = out.vars, url = (u) => { try { return new URL(u); } catch { return null; } };
const app = url(v.APP_ORIGIN), sf = url(v.SF_MEMBER_URL);
if (own.name !== NAME) stop("the private settings are for another Worker");
if (!/^[0-9a-f]{32}$/.test(out.account_id ?? "")) stop("no Cloudflare account id");
if (!/^[0-9a-f-]{36}$/.test(own.database_id ?? "")) stop("no database id");
if (app?.protocol !== "https:" || app.origin !== v.APP_ORIGIN || app.hostname === "wcf-app.warriorschoice.workers.dev") stop("APP_ORIGIN isn't the live app's own address");
if (zone && (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(zone) || app.hostname.endsWith(".workers.dev"))) stop("link_zone needs a domain name, and APP_ORIGIN the web address");
if (zone && (app.hostname === zone || app.hostname.endsWith(`.${zone}`))) stop("APP_ORIGIN is on the linking domain itself");
if (v.SF_LOGIN_URL !== "https://login.salesforce.com") stop("staff wouldn't sign in to Production");
if (sf?.protocol !== "https:" || !sf.hostname.endsWith(".my.salesforce.com") || sf.hostname.includes("sandbox")) stop("SF_MEMBER_URL isn't Production");
if (v.DEV_MOCK !== "0") stop("sample data is on");
if (!["outbox", "admin", "send"].includes(v.MAIL_MODE)) stop("MAIL_MODE isn't one of the three");
if (!v.STAFF_ALERT_TO) stop("STAFF_ALERT_TO is blank, so no alert would reach WCF");
// Who gets real email holds addresses, so it is in the private settings, and nothing in this public repository may replace it unseen.
if ("MAIL_MODE" in on.vars || "MAIL_ALLOW" in on.vars) stop("MAIL_MODE and MAIL_ALLOW belong in the private settings, not in live-site.jsonc");
if (!own.vars?.MAIL_MODE) stop("MAIL_MODE is missing from the private settings");
const allowed = (own.vars.MAIL_ALLOW ?? "").split(",").map((a) => a.trim().toLowerCase()).filter(Boolean);
if (v.MAIL_MODE === "send") {
  if (allowed.includes("*") ? on.mail_everyone !== true || allowed.length > 1 : on.mail_everyone === true) stop("\"*\" on MAIL_ALLOW and mail_everyone in live-site.jsonc go together");
  if (!allowed.includes("*") && (allowed.length === 0 || allowed.some((a) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a)))) stop("MAIL_ALLOW needs whole addresses, with commas between them");
  if (!allowed.includes("*") && !allowed.includes(v.STAFF_ALERT_TO.trim().toLowerCase())) stop("STAFF_ALERT_TO isn't on MAIL_ALLOW, so no alert would reach WCF");
}
if (v.SHARED_MEMBER) stop("there are no shared accounts in the live app");
if (!["0", "real"].includes(v.BOOKS_WRITE)) stop("BOOKS_WRITE is \"0\" or \"real\" here");
if (v.BOOKS_WRITE === "real" && dev.vars.BOOKS_WRITE === "real") stop("the development site still writes to the real books. Switch it off there first");
if (v.BOOKS_WRITE === "real" && !/^\d{4}-\d{2}-\d{2}$/.test(v.BOOKS_FROM)) stop("BOOKS_FROM has to be the day the live app takes over");
if (!["0", "1"].includes(v.MEMBER_APPLY) || !["0", "1"].includes(v.STRIPE_LIVE)) stop("MEMBER_APPLY and STRIPE_LIVE are \"0\" or \"1\" here");
if (v.MEMBER_APPLY === "1" && v.STRIPE_LIVE !== "1") stop("the application would open with no way to pay the fee");
if (!(Number(v.MEDIA_SHARE) >= 1) || !(Number(dev.vars.MEDIA_SHARE) >= 1) || Number(v.MEDIA_SHARE) + Number(dev.vars.MEDIA_SHARE) > 100) stop("the two copies would pass the free storage");

writeFileSync("wrangler.live.jsonc", JSON.stringify(out, null, 2));
console.log(zone ? `Live settings are ready.${v.MAIL_MODE === "send" ? ` Real email goes to ${allowed.includes("*") ? "everyone" : `${allowed.length} addresses`}.` : ""}` : "Live settings are ready. No link_zone yet, so this copy answers on its workers.dev address only.");
