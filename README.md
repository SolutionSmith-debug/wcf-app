# WCF web app

Warriors Choice Foundation web app, in a browser.
- **Staff side** (`/`): a home screen of what needs attention, one work queue across Resiliency,
  service dog and community outreach, and a person view with each program track's checklist.
- **Member side** (`/member`): people in WCF's programs sign in with their email address and see
  their own steps.

- Front end: React (Vite). Back end: one Cloudflare Worker (Hono). App data: Cloudflare D1.
- Records: Salesforce. Staff sign in with their own Salesforce login. Members have an app account
  tied to one Salesforce Contact.

## Run locally with sample data
```bash
npm install
cp .dev.vars.example .dev.vars        # set TOKEN_ENC_KEY and MEMBER_KEY (openssl rand -base64 32 each), keep DEV_MOCK=1
npm run db:migrate:local
npm run dev                            # open http://localhost:5173
```
For the member side, open `/api/member/sample` (sample data only), or invite someone from a person's
page and read the code under Systems & Governance > Held account emails.

## Test
```bash
npm run typecheck && npm test
```

## Accessibility
`npm run a11y` runs the accessibility check (axe-core, WCAG 2.2 AA, light + dark, 320 px reflow)
against `npm run dev` in sample-data mode. CI runs it on every push.

## Deploy (Cloudflare, WCF Admin account only)
The app deploys only to WCF's own Cloudflare account, never the ITS one. Real account and
database ids live in `wrangler.local.jsonc` (gitignored: copy `wrangler.jsonc`, add
`account_id` and the D1 `database_id`). Wrangler's WCF sign-in is kept in its own folder
(`XDG_CONFIG_HOME=$HOME/.config/wcf-wrangler`) so it never mixes with another sign-in.
1. `npm run db:migrate:remote`
2. Secrets (once): `wrangler secret put SF_CLIENT_ID`, `SF_CLIENT_SECRET`, `TOKEN_ENC_KEY`, `MEMBER_KEY`
   (with the same `XDG_CONFIG_HOME` and `--config wrangler.local.jsonc`). Keep a copy of `MEMBER_KEY`
   in WCF's password manager: member passwords can't be checked without it.
3. `npm run deploy` (refuses to run without `wrangler.local.jsonc`)

Password checking needs more processor time than Cloudflare's free plan allows, so the WCF account
must be on Workers Paid.

## Member accounts
1. **Invitation.** Staff send one from the person's page, or a new Resiliency interest form does it
   (`INTEREST_INVITES="1"`, checked every minute). It is bound to the exact Contact. Forms that match
   more than one Contact, or a Contact that already has program records, wait under People & Intake.
2. **Create the account** at `/join`: email address, 6-digit code (7 days, can be sent again),
   password (12+ characters, no spaces, checked against known data leaks), terms.
3. **Sign in** at `/member/signin`. A new device needs an emailed code (15 minutes). Wrong guesses
   slow down and never lock out. 30 minutes idle with a warning, 12 hours at most.
4. **Reset** at `/member/reset` by emailed code; it signs out every other device.

Email: `MAIL_MODE="outbox"` keeps account emails, encrypted, on Systems & Governance for Salesforce
admins. Real sending needs `MAIL_MODE="send"`, a `send_email` binding named `EMAIL`, `MAIL_FROM`, and
`MAIL_ALLOW` (a list of test addresses, or `*` for everyone).

Program steps and form invitations need the Salesforce service user: see `salesforce/README.md`.

## Staff members' AI agents (MCP)
A staff member can connect their own AI agent (any MCP client, such as Claude) to the staff dashboard. The
agent's server address is `https://<app>/mcp`; the AI agents page (`/agents`) shows it.
1. Salesforce decides who may: the `WCF App Agent` permission set (`salesforce/README.md`). `AGENTS="1"` in
   `wrangler.jsonc` switches the feature on; anything else switches it off and every connection stops working.
2. The agent finds the app's sign-in from `/.well-known/oauth-protected-resource/mcp` and identifies itself by a
   client ID metadata document (an https address) or by registering at `/oauth/register`. Return addresses must
   be https or this computer (`localhost`, `127.0.0.1`); app-scheme addresses are refused.
3. The staff member signs in, checks the agent's name and return address on `/connect-agent`, and allows it,
   with or without record changes. Only the browser that started it can allow it. Salesforce then signs them in
   once more so the agent gets its own Salesforce keys (refresh keys rotate, so the browser's can't be shared).
   The agent gets the app's own keys: 1 hour, refreshed for at most 12 hours. A key shown twice ends the connection.
4. `/mcp` answers MCP 2026-07-28 and older clients (2025-03-26 to 2025-11-25). Tools are in `worker/agent-tools.ts`.
   Agents never get scores, high-risk or check-in follow-ups, safety roles, the Systems page or member accounts,
   whatever roles the staff member holds. Each call is in the activity log as `agent.<tool>`; record ids, never notes.
5. The permission is checked again every 5 minutes; taking the permission set away ends the connection.

## Store orders
Staff with the Salesforce permission set `WCF_Store_Orders` follow the website shop's orders on **Store orders**: paid,
to print, ready to ship, shipped. Orders stay in WooCommerce. "Printed" is the mark the shop's print-ticket email sets,
and "shipped" is what ShipStation tells WooCommerce, so the emails, the website and the app agree.

The app reads the shop through a small add-on on the website (`website/app-orders.php`, a WPCode PHP snippet), not
with a WooCommerce key. The add-on has three routes: list orders, set or undo the printed mark, and shop totals with no
names. It never sends an email address, phone number, street address or payment detail. All three are POST, because the
website's host keeps copies of GET answers. Check it with `php website/app-orders.test.php`.

Setup (WCF does the steps with the key):
1. On the website, WooCommerce > WCF App Link > **Make the key**. It is shown once; only its hash is kept there.
2. Cloudflare: add it as the secret `SHOP_ORDERS_KEY` (`wrangler secret put SHOP_ORDERS_KEY`, or the Worker's
   Settings > Variables and Secrets). Set `WC_URL`, the shop site's address, in `wrangler.local.jsonc`.
3. To stop it, press **Switch off** on the same page.

## Notices
Privacy, terms, cookie and accessibility notices are in `src/legal/content.tsx`. Staff and
members have separate privacy notices and terms. They must stay
true of the code: a new cookie, tracker, third party or stored field means updating them in
the same change, with the date in `src/legal/version.ts`.

## Salesforce side
`salesforce/` holds the Apex REST class the app calls and the setup notes for the External
Client App ("Log in with Salesforce"). Sandbox first.
