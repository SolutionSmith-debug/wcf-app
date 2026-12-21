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

## Deploy (Cloudflare)
1. `wrangler d1 create wcf-app-db` and put the id in `wrangler.jsonc`.
2. `wrangler d1 migrations apply wcf-app-db --remote`
3. `wrangler secret put SF_CLIENT_ID`, `SF_CLIENT_SECRET`, `TOKEN_ENC_KEY`
4. `npm run deploy`

## Salesforce side
`salesforce/` holds the Apex REST class the app calls and the setup notes for the External
Client App ("Log in with Salesforce"). Sandbox first.
