# CLAUDE.md — WCF web app

Warriors Choice Foundation's own web app. Staff dashboard first ("Super Admin Dashboard"
blueprint, Dec 20 2026), member side next. SpokeHub builds a separate store app; this one
competes with it.

**This repository is PUBLIC.** Never commit secrets, keys, tokens, Salesforce org ids,
usernames, email addresses of real people, or any participant, donor or assessment data.
Sample data in `worker/mock.ts` is fictional and must stay that way. Secrets live in
Cloudflare Workers Secrets (`wrangler secret put`) or a local `.dev.vars` (gitignored).

## Shape
- One Cloudflare Worker (`worker/`) serves the React SPA (`src/`) and same-origin `/api/*`.
- **Salesforce is the system of record.** D1 holds only sessions (tokens AES-GCM encrypted),
  one-time OAuth state, and an audit log. No copies of people's records.
- Staff sign in with **"Log in with Salesforce"** (OAuth web-server flow + PKCE). Every data
  call runs as that user via the Apex REST class `WCF_AppApi` (`salesforce/`), so Salesforce
  profiles, permission sets and sharing decide what each person sees.
- `DEV_MOCK=1` serves fictional sample data, honoured only on localhost.

## Rules carried from the WCF project
- Salesforce changes go to the sandbox first, are tested end to end, and reach Production only
  with Seth's go-ahead and a verified-live checklist.
- Brand red is always `#DB0000` (deep `#8B0000`) in light AND dark mode; red only as fill,
  bar or large bold type; small text never red; text on red is white.
- Font: Proxima Nova via the WCF Typekit kit, fallback Helvetica/Arial.
- Bounds-check all input at the Worker; re-shape Salesforce responses field by field
  (`worker/data.ts`); never put notes or scores in the audit log.

## Commands
`npm install` · `npm run typecheck` · `npm test` (workerd + D1) · `npm run dev` (with
`.dev.vars`, see `.dev.vars.example`) · `npm run build`.

Origin: toolchain and security patterns adapted from the ITS portal template
(Hono + Vite + Workers Static Assets + vitest-pool-workers); its domain code is not included.
