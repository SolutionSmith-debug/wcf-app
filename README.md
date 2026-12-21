# WCF web app

Warriors Choice Foundation staff app: a home screen of what needs attention, one work queue
across Resiliency, service dog and community outreach, and a person view with each program
track's checklist. Installs to a phone's home screen.

- Front end: React (Vite). Back end: one Cloudflare Worker (Hono). App data: Cloudflare D1.
- Records: Salesforce. Staff sign in with their own Salesforce login.

## Run locally with sample data
```bash
npm install
cp .dev.vars.example .dev.vars        # set TOKEN_ENC_KEY (openssl rand -base64 32), keep DEV_MOCK=1
npm run db:migrate:local
npm run dev                            # open http://localhost:5173
```

## Test
```bash
npm run typecheck && npm test
```

## Test
`npm run a11y` runs the accessibility check (axe-core, WCAG 2.2 AA, light + dark, 320 px reflow)
against `npm run dev` in sample-data mode. CI runs it on every push.

## Deploy (Cloudflare, WCF Admin account only)
The app deploys only to WCF's own Cloudflare account, never the ITS one. Real account and
database ids live in `wrangler.local.jsonc` (gitignored: copy `wrangler.jsonc`, add
`account_id` and the D1 `database_id`). Wrangler's WCF sign-in is kept in its own folder
(`XDG_CONFIG_HOME=$HOME/.config/wcf-wrangler`) so it never mixes with another sign-in.
1. `npm run db:migrate:remote`
2. Secrets (once): `wrangler secret put SF_CLIENT_ID`, `SF_CLIENT_SECRET`, `TOKEN_ENC_KEY`
   (with the same `XDG_CONFIG_HOME` and `--config wrangler.local.jsonc`)
3. `npm run deploy` (refuses to run without `wrangler.local.jsonc`)

## Notices
Privacy, terms, cookie and accessibility notices are in `src/legal/content.tsx`. They must stay
true of the code: a new cookie, tracker, third party or stored field means updating them in
the same change.

## Salesforce side
`salesforce/` holds the Apex REST class the app calls and the setup notes for the External
Client App ("Log in with Salesforce"). Sandbox first.
