# WCF web app

Warriors Choice Foundation web app, in a browser.
- **Staff side** (`/`): a home screen of what needs attention, one work queue across Resiliency,
  service dog and community outreach, and a person view with each program track's checklist.
- **Member side** (`/member`): people in WCF's programs sign in with their email address and see
  their own steps. Volunteers and donors have accounts too: events, volunteering, their hours and giving, and
  nothing about the programs.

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
For the member side, open `/api/member/sample` (someone in a program), `/api/member/sample/new` (new: the intake still to do, no class yet), `/api/member/sample/approved` (application approved, no dog yet), `/api/member/sample/supporter` (a
volunteer or donor) or `/api/member/sample/applicant` (in no program, asked to apply for a service dog), sample data only, or invite someone from a person's
page and read the code under Systems & Governance > Held emails.

## Test
```bash
npm run typecheck && npm test
```

## Accessibility
`npm run a11y` runs the accessibility check (axe-core, WCAG 2.2 AA, light + dark, 320 px reflow) in sample-data mode
against the built app: `SAMPLE_CLOCK=1 npm run build && npx vite preview --port 5173`. `npm run dev` works too, but its
pages load about three times slower. CI runs the whole list on every pull request, split by color and by part
(`A11Y_PART`: `pages`, `staff`, `member`) so the parts run side by side. `SAMPLE_CLOCK` is for this check only, never a deploy:
a built Worker has no clock until its first request, and sample dates would land in 1970 without it.

## Deploy (Cloudflare, WCF Admin account only)
The app deploys only to WCF's own Cloudflare account, never the ITS one. Real account and
database ids live in `wrangler.local.jsonc` (gitignored: copy `wrangler.jsonc`, add
`account_id` and the D1 `database_id`). Wrangler's WCF sign-in is kept in its own folder
(`XDG_CONFIG_HOME=$HOME/.config/wcf-wrangler`) so it never mixes with another sign-in.
1. `npm run db:migrate:remote`
2. Secrets (once): `wrangler secret put SF_CLIENT_ID`, `SF_CLIENT_SECRET`, `TOKEN_ENC_KEY`, `MEMBER_KEY`
   (with the same `XDG_CONFIG_HOME` and `--config wrangler.local.jsonc`). Keep a copy of `MEMBER_KEY`
   in WCF's password manager: member passwords can't be checked without it.
   Optional: `SHOP_ORDERS_KEY`, the website shop's key (see "Store orders").
   Which Salesforce org staff may sign in from: `SF_ORG_ID`, or, when it is blank, the address in `SF_MEMBER_URL`. With neither, nobody can sign in.
3. `npm run deploy` (refuses to run without `wrangler.local.jsonc`)

### Automatic releases
While the repository variable `AUTO_RELEASE` is `1`, a merge to `main` releases itself once every check has passed
(`.github/workflows/release.yml`): the Salesforce files changed since the last release are saved to LetterFix with every
test class that names them, then database changes, then the Worker, then a check that the site serves the new build. If a
Salesforce test fails nothing is saved there and the site isn't touched. It can't reach Production.
A new field nobody has to fill in brings only the tests that name it; anything else on an object brings every test of that
object (`scripts/letterfix-changes.mjs`). A class no test names brings its own test class, or the tests of what uses it. A save Salesforce hasn't finished after 90 minutes is called off, so it can't land later.
- **What is on at the dev site** is `dev-site.jsonc`: change it in a pull request. Ids, addresses and mailboxes are in the
  secret `DEV_SITE_CONFIG` (a copy of `wrangler.local.jsonc`). A new var needs its default in `wrangler.jsonc`.
- **Keys** are secrets of the GitHub environment `dev-site`, given to `main` only: `CLOUDFLARE_API_TOKEN` (this Worker, and D1),
  `LETTERFIX_KEY`, `LETTERFIX_CLIENT_ID`, `LETTERFIX_USERNAME`, `DOG3D_KEY` (reads the private repository with `public/dog3d`),
  `DEV_SITE_CONFIG`. The logs are public, so the job never prints a setting.
- **The tag `dev-site`** is the commit both now hold. After a release from the Mac, move it by hand.
- **Access given by hand in LetterFix** has to be in the repository too: saving a permission set replaces all of it, so a release
  stops if LetterFix holds something the file doesn't (`scripts/letterfix-kept.mjs`).
- **Code tied to a scheduled job** saves only while LetterFix's Deployment Settings say "Allow deployments of components when
  corresponding Apex jobs are pending or in progress". With it off, Salesforce refuses the whole save.
- **A change to the 3D dog** goes to that private repository as well as the Mac.
- **Rehearse** with Actions > release > Run workflow: it signs in everywhere and sends nothing. It compares with
  the tag, or with a commit you give. Tick "mark" to set the tag to that commit once the rehearsal passes.
- **By hand still:** deleting something from LetterFix, giving a role, scheduling a job, sample data, anything in Production.

Password checking needs more processor time than Cloudflare's free plan allows, so the WCF account
must be on Workers Paid.

### The live app
The live app is its own Worker (`wcf-app-live`) with its own database, storage bucket, secrets and flood counts, on WCF's Production
Salesforce. Nothing releases it by itself: a merge reaches only the development site. To send it, with Seth's go-ahead:
1. Once: create the database `wcf-app-live-db` and the bucket `wcf-app-live-media` (with the same one-day rule for unfinished uploads as
   `wrangler.jsonc` describes), then write `wrangler.live-local.jsonc` (gitignored): `name` (`wcf-app-live`), `account_id`, `database_id`,
   and under `vars` the addresses and mailboxes, `APP_ORIGIN` and `SF_MEMBER_URL` first.
2. Set its secrets with `--config wrangler.live.jsonc`. Make a new `TOKEN_ENC_KEY` and `MEMBER_KEY`: never the development site's.
   `vars` also says who gets real email: `MAIL_MODE` "admin" (`STAFF_ALERT_TO` alone), or "send" with whole addresses in `MAIL_ALLOW`, `STAFF_ALERT_TO` among
   them. Everyone else's stays under Held emails. `*` also needs `mail_everyone` in `live-site.jsonc`, with Seth's yes.
3. `npm run live:deploy`. It writes `wrangler.live.jsonc` first and stops if anything would mix the two copies
   (`scripts/live-site-config.mjs`), then applies the database changes and sends the Worker.

**Its web address** is `https://wcf-app.warriorschoice.org` (Seth, Dec 29 2026). WCF's domain stays at GoDaddy, so the name is added with Cloudflare for SaaS:
1. WCF's spare domain is added to the WCF Cloudflare account (Free plan), its records copied first, then its nameservers changed. That is the linking domain. Never move `warriorschoice.org` itself.
2. On the linking domain: a proxied `AAAA` record `app` with the value `100::`, set as the fallback origin under SSL/TLS > Custom Hostnames, then the custom hostname `wcf-app.warriorschoice.org` (HTTP check).
3. At GoDaddy, on `warriorschoice.org`: one `CNAME` named `wcf-app` that points to `app.` on the linking domain. Deleting it is the undo.
4. In `wrangler.live-local.jsonc`: `link_zone` with the linking domain's name, and `APP_ORIGIN` with the web address. Send again: the route goes on and the workers.dev address goes off.

Sign-in, QuickBooks and Google mail redirects, and passkeys, all belong to this address, so it is on before any of them is set up.

What is on is `live-site.jsonc`. Only one copy may write to QuickBooks: switch `BOOKS_WRITE` off in `dev-site.jsonc` and release that
before it goes on for the live app. The free photo and video storage is shared, so each copy keeps to its `MEDIA_SHARE`.

## Floods of traffic
Cloudflare absorbs large network attacks for every site on it. The app adds its own counts for floods of ordinary-looking requests
(`worker/flood.ts`), checked before the database or Salesforce is asked anything. They are Cloudflare rate limiting bindings
(`ratelimits` in `wrangler.jsonc`; a `wrangler.local.jsonc` needs the same block), for each Cloudflare location, each minute:

| Count | Limit | What it is for |
|---|---|---|
| `NET_LIMIT` | 3,000 | One network, pages and data counted apart. A class of 60 opening My steps together is about 1,100. |
| `DOOR_LIMIT` | 600 | One network, not signed in, for each area (sign-in, emergency page, hours links, stopping reminders, agents) |
| `DOOR_ALL_LIMIT` | 9,000 | Everyone not signed in, for each area. Over it that area closes for a minute; people signed in carry on. |
| `PERSON_LIMIT` | 600 | One signed-in person. After 10,000 requests in a day a member's account slows to a few a minute. |

- **Salesforce's daily calls** (`worker/sf-room.ts`), looked at every 5 minutes: from 90% used, members' pages stop reading for the moment. Staff, safety notices and anything sent or saved keep going.
- **Told about it**: the hourly check on Systems & Governance has "Unusual traffic" and "Salesforce calls for today", and emails `STAFF_ALERT_TO`.
- **Cost**: Cloudflare > Billing > Spend Management has an email alert, and a spending limit that switches the app off when it is reached.
- **At go-live**, on WCF's own web address: turn on Cloudflare's rate limiting rule for `/api/` and `/auth/`, Bot Fight Mode and the managed rules, know where
  "Under Attack" mode is, and set `workers_dev` to false, or the old address stays a way around all of them. Those rules don't exist for a workers.dev address.
- Never test this against the live site, Salesforce or Cloudflare: `test/flood.test.ts` floods a private copy.

## Member accounts
1. **Invitation.** Staff send one from the person's page, or a new Resiliency interest form does it
   (`INTEREST_INVITES="1"`, checked every minute). It is bound to the exact Contact. Forms that match
   more than one Contact, or a Contact that already has program records, wait under Participants, and that person is told only
   that WCF got the form. Staff can also invite everyone on the Participants list who has no account at once (pick
   "Not invited" there): each person is checked again just before their email, so nobody gets two (`worker/invite-many.ts`).
   Until they have an account they get one reminder a day from 10 AM Eastern, 14 at most, with a button that stops them
   (`worker/invite-reminders.ts`). After the last one they are on "Call them about their app account" on Participants. Off unless
   `INVITE_REMINDERS` is `"1"`, or a day such as `"2027-01-05"` that has come. Migration 0023 has to run before the Worker that has this.
   - Two switches, turned on in this order: `INTEREST_INVITES` here, then the Salesforce label `WCF_Intake_In_App` (`on` or `off`). While the label is on,
     Salesforce hands each form to the app (`WCF_Outreach__c.App_Invite_On__c`) instead of emailing the old questionnaire, and its day 3, 5 and 7
     reminders stop. To go back, switch the label off first.
   - The form sent again gets a new code. Whoever makes an account and leaves the first questions unanswered is reminded 3, 5 and 7 days later, from
     9 AM Eastern (`worker/intake-reminders.ts`). For an account that was there first, such as a volunteer who applies for a service dog, the days
     count from when they came into Resiliency.
   - Salesforce knows who has an account from `Contact.App_Account_On__c`: every minute the app tells it about new ones (`worker/account-marks.ts`), and the first
     run covers everyone who had one before. With the label on, Salesforce's emails to service dog applicants about the intake open the app for them.
     Save the field and `WCF_MemberApi` to Salesforce before the Worker that has this.
2. **Create the account** at `/join`: email address, 6-digit code (7 days, can be sent again),
   password typed twice (8+ characters with a number and a capital letter, no spaces, checked against known data leaks), photo, terms. Every problem
   shows beside its box. Then a passkey is offered, with "Not now" beside it; not on a shared device.
3. **Sign in** at `/member/signin`. A new device needs an emailed code (15 minutes). Wrong guesses
   slow down and never lock out. 30 minutes idle with a warning, 12 hours at most.
4. **Reset** at `/member/reset` by emailed code; it signs out every other device and removes passkeys.
5. **Account page** (`/member/account`): the devices signed in or remembered, each with "Sign out this
   device"; optional passkeys (adding one asks for the email address and password again, and emails a
   notice); "Sign out on every device" (ends every sign-in, forgets every device, removes passkeys).
6. **Reading help** on every member screen: text size (kept in the browser) and "Read this page aloud"
   (only with a voice that runs on the device).

Volunteers and donors can create an account without an invitation at `/signup`: an emailed code first, then name, password
and photo. Off unless `SUPPORTER_SIGNUP="1"`; it also needs the member Salesforce connection and, once `MAIL_MODE="send"`, the
bot check. Someone the app can't place safely waits under Participants > Accounts to approve, for any staff member.

**Shared test accounts** (`worker/shared-account.ts`). The development site emails nobody, so made-up members can be opened
with the password alone: `wrangler secret put SHARED_MEMBER` with that person's Contact Id, or up to 20 with commas between them,
so each tester can have their own. The secret is replaced whole each time, so list everyone. It works only while the member side
reads a sandbox and `MAIL_MODE` isn't `send`. Each account shows a notice on every page and can't change its photo or passkeys, sign
others out, ask for a call or send a check-in. To stop sharing one, take it off the list (sign-ins still open end within 12 hours) or
change its password at `/member/reset`, which ends them at once.

Bot check (Cloudflare Turnstile, free) on creating an account and choosing a new password. Off until
both are set: create a Turnstile widget for the app's own host name (Managed mode) in the WCF Cloudflare
account, put its site key in `wrangler.local.jsonc` under `vars` as `TURNSTILE_SITE_KEY`, and the secret
key with `wrangler secret put TURNSTILE_SECRET`. The check must be made on that form and that host name,
so Cloudflare's test keys (which report `example.com`) are refused.

Passkeys are tied to the host name they were made on. The live app's is `wcf-app.warriorschoice.org`;
a passkey made on any other address doesn't work there, so members sign in with their password and add a new one.

Email: `MAIL_MODE="outbox"` keeps account emails, encrypted, on Systems & Governance for Salesforce
admins. `"admin"` really sends, to `STAFF_ALERT_TO` only, and holds the rest: the dev site uses this. `"send"` really sends to
`MAIL_ALLOW` (a list of test addresses, or `*` for everyone).

It goes out through Google as WCF's info address (`worker/google-mail.ts`):
1. In WCF's Google Cloud project (Gmail API on, consent screen Internal), make a Web application client with the redirect address
   `<the app's address>/auth/google-mail`.
2. Put its two keys in the Worker as secrets: `GOOGLE_MAIL_CLIENT_ID` and `GOOGLE_MAIL_CLIENT_SECRET`.
3. The program addresses go in the secret `MAIL_SENDERS`, as JSON: `{"resiliency":"…","k9":"…","community":"…"}`. One left out
   uses the info address. In the info mailbox's Gmail settings, add each one (and the admin one) under "Send mail as".
4. A Salesforce admin presses Connect Google on Systems & Governance, signs in to Google as the info address, and presses Send
   test emails. An address missing from "Send mail as" shows the info address as its sender instead.

Every email has one look (`layout` in `worker/mail.ts`): WCF's header, a heading and cut-corner buttons. The header and the buttons are
pictures in `public/email/`, because Gmail's dark mode repaints colors and would turn WCF's red pink. Someone whose mail app hides
pictures sees the same words as links. `worker/email-buttons.json` lists the buttons; `npm run email-pictures` draws them again.

Google allows about 2,000 emails a day from one mailbox. Without Google's keys the app falls back to a Cloudflare `send_email`
binding named `EMAIL` with `MAIL_FROM`.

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

## 3D dog lessons
`/dog-lessons` lists guided lessons on dog anatomy and first aid; each opens the 3D dog at `/dog3d/`. Dog
handlers have the same list as a tab of Training, at `/member/dog-lessons`. Every lesson is marked as a draft until a vet has approved the text.
Handlers see the drafts only where members are made up: `handlersMayLook` in `worker/dog-lessons.ts` is true only when the
member side reads a Salesforce sandbox (or with sample data). On real Salesforce the page, its menu line and the 3D files are
shut to every member, and opening them is a code change to make after the vet's approval.
The 3D app is built outside this repository and its files are never committed: the lessons aren't approved yet, and a bought
dog model's license forbids it. They sit in `public/dog3d/` (gitignored) on the computer that deploys: `index.html`, its
assets and `lessons.json` (`[{ "id", "title", "steps": [{ "title", "text", "note", "sources" }] }]`). `npm run deploy` sends whatever is in that folder, and warns when it
is empty: without it the page says the 3D dog isn't there. `worker/dog-lessons.ts` asks who is signed in before any file.

## Store orders
Staff with the Salesforce permission set `WCF_Store_Orders` follow the website shop's orders on **Store orders**: paid,
to print, ready to ship, on hold, shipped. Orders stay in WooCommerce. "Printed" is the mark the shop's print-ticket email sets,
and "shipped" is what ShipStation tells WooCommerce, so the emails, the website and the app agree. The Development page's
shop totals come through the same add-on and key.

The app reads the shop through a small add-on on the website (`website/app-orders.php`, a WPCode PHP snippet), not
with a WooCommerce key. The add-on has four routes: list orders, set or undo the printed mark, move an order along, and shop totals
with no names. It never sends an email address, phone number, street address or payment detail. All four are POST, because the
website's host keeps copies of GET answers. Check it with `php website/app-orders.test.php`.

A shipped order sends the customer one email, WooCommerce's "on its way", with the tracking number and a button (Seth, Dec 25 2026).
`website/shop-one-email.php`, a WPCode snippet of its own, puts them there and holds back WooCommerce's "a note has been added" email for a
tracking note; ShipStation's own shipment email is switched off in ShipStation. If the number wasn't in the first email, the note still
goes out. To undo it, switch ShipStation's email back on first, then the snippet off. Check it with `php website/shop-one-email.test.php`.

Setup (WCF does the steps with the key):
1. On the website, WooCommerce > WCF App Link > **Make the key**. It is shown once; only its hash is kept there.
2. Cloudflare: add it as the secret `SHOP_ORDERS_KEY` (`wrangler secret put SHOP_ORDERS_KEY`, or the Worker's
   Settings > Variables and Secrets). Set `WC_URL`, the shop site's address, in `wrangler.local.jsonc`.
3. To stop it, press **Switch off** on the same page.

**Moving orders along** (Seth, Dec 24 2026: "manage our full shop workflow from the backend"): packed, on hold, shipped (with or
without a tracking number) and not shipped. Off until an administrator ticks the box on WCF App Link, and hidden in the app until then.
Only "shipped" emails the customer. An order waiting for payment, a cancellation and a refund stay in WooCommerce.

**Shipping labels** (`worker/store-label.ts`, `worker/shipstation.ts`): staff type the packed weight, see each service's price, buy, print
and void, from WCF's own ShipStation account (its API V2). Setup: ShipStation > Settings > Account > API Settings, make a V2 key, and add it
to Cloudflare as the secret `SHIPSTATION_KEY`. **The key spends real postage wherever it is set, the dev site included.** ShipStation has no
practice mode for a shop order's label: test with a made-up order and void the label. Without the key the page sends staff to ShipStation.
WCF's ShipStation insures shop packages (ParcelGuard) for what the customer paid; the app sends that value and the price shown includes it.

## Shop products and the members' shop
Built Dec 23 2026 (Seth: "a store that only our app users can access", with "the regular website and this website shop
controls"). Both shops are the website's own WooCommerce. Each product has a place: the website, the members' shop, both, or hidden.

- Staff with `WCF_Shop_Manager` use **Shop > Products** (`/store/products`): name, words, price, sale price, stock, category,
  weight, package size, main picture and place. They can add and hide products, never delete one. Shipping prices, tax, payments
  and coupons stay in WooCommerce. A save here changes the live shop.
- Members (`/member/shop`, any account) pick things and pay on the website's checkout. The app sends what they picked, never who
  they are, and never sees a card or an address. Prices are the website's: no member discount (Seth, Dec 23 2026).
- Members-only products are *private* in WordPress, so they stay hidden if the add-on is ever off. A shopper who came
  from the app can buy them for 2 hours. The orders land in WooCommerce, ShipStation and Store orders like any other.

It works through a second add-on (`website/app-shop.php`, a WPCode PHP snippet) with a key of its own. Check it with
`php website/app-shop.test.php`. Only simple products and products with choices (sizes, colors) are supported.

Setup, each step off until done, and only with Seth's go because the shop is live:
1. Salesforce: deploy `WCF_AppStore`, `WCF_AppAccess`, `WCF_AppApi`, the custom permission and `WCF_Shop_Manager`.
2. Website: paste the add-on into a new WPCode PHP snippet that runs everywhere, and switch it on.
3. WooCommerce > WCF App Shop > **Make the key**. Add it to Cloudflare as the secret `SHOP_PRODUCTS_KEY`. `WC_URL` is already set.
4. On the same page, tick "Staff may change products", and later "Members may shop and check out". Set `MEMBER_SHOP` to "1".
5. To stop it all, press **Switch everything off** there, and hide any members-only products you don't want to keep.

## App events
Staff with the Salesforce permission set `WCF_Website_Events` choose on **App events** which events volunteers, donors and program
members see in the app, and what it says. Events are Salesforce campaigns (see `salesforce/README.md`, "Volunteers and donors"); a
volunteer event shows by itself, others only when chosen, and one marked Private never does. This is separate from the website's lists.

## Team chat
The staff side is called the Team Room. Its chat, `/team-chat`, runs as the signed-in staff member through `WCF_AppTeamChat`; messages are kept in Salesforce
only. It has no switch: it works once the class, its three objects and the class access in `WCF_App_User` are in the org, and before that the page says it isn't
available. The page looks for new messages once a minute while someone is using it, and the count in the header every 5 minutes. An ask sends one neutral email through the same mail settings as every other email.
A conversation can hold several tasks, each with its own box and its own history of who checked it off or opened it again. Several added within an hour are one email.
The page has a tab for each kind of message, All staff, Individual messages and Groups (a track, or leadership), each with its own box to write in and how many are
new, and To do for everything asked in them. All staff opens first. Salesforce gives the last two as one list, and the Worker takes them apart, because under a shared
login it alone knows that a message is for one person. How far someone has read is kept for each tab (D1 migration `0021`).

## People under a shared staff login
Staff log in with Salesforce as before, one login for each block of work. Then each person gives their last name and a 6-digit PIN they set,
and what they do is saved under their name (`worker/staff-profiles.ts`, Staff access > Profiles).

- Switch: `STAFF_PROFILES` (var), `1` = on. It needs D1 migration `0012` and nothing in Salesforce, which only ever sees the login. Anything else is off and nobody is asked. People can be added before it goes on. It needs `MEMBER_KEY`.
- What Salesforce keeps is under the login. The app shows the person's name from its own records and its activity log (kept a year); where those can't tell, the login's name stays.
- First time on: a super admin logs in, makes their own profile on the PIN screen, then adds everyone else. Each new person gets a start code (8 digits, 7 days, shown once) and sets their own PIN with it.
- Forgotten PIN: a super admin makes a new start code. If every super admin's PIN is lost, delete their login's rows in `staff_pins`: the next super admin to log in types the name on their profile and sets a new PIN.
- Turned off or given a new start code: that person's open pages go back to the PIN screen and their AI agents end at once.

## Booking a time, and WCF's Google calendar
Members ask for a time to talk with WCF at `/member/book`, with the parts of the week that suit them. Staff set the day, the time and who takes the call on `/calendar`, beside class nights, training sessions, WCF's events, staff
meetings and WCF's own Google calendar. Everyone in the Team Room fills in their own hours and time away there too.

| Setting | What it is |
| --- | --- |
| `MEMBER_BOOKING` | "1" opens "Book a time" to members. The Calendar page works without it |
| `BOOKING_MAIL` | "1" emails people when WCF sets, moves or cancels their time or finds none, and the day before. On since Dec 31 2026, with Seth's yes; who really gets email is still `MAIL_MODE` and `MAIL_ALLOW` |

It needs `WCF_Bookings`, `WCF_MemberBookings`, `WCF_AppBookings`, `WCF_Schedules`, `WCF_AppSchedules`, their objects and the class access in `WCF_App_User` and `WCF_Member_Service`. It starts with nothing to ask for: an admin adds each
kind of call on Calendar > What can be booked. Until then the member page says there is nothing to book right now, and My steps doesn't mention it. Staff who take calls fill in My hours, so the page can offer times that fit; it works without.

**Connecting Google Calendar** (free). It uses the Google app that already sends WCF's email, so its two keys are in the Worker already ("Email" above).
1. In that Google Cloud project, turn on the **Google Calendar API** (APIs & Services > Library).
2. In that site's own Web application client (the test site and the live app have one each), add the redirect address `<the app's address>/auth/google-calendar`.
3. A Salesforce admin presses Connect on Calendar > Google Calendar and signs in with the WCF account that will own it. Google asks for one thing: calendars this app makes. The app makes "WCF Team Room" there (on a sandbox,
   "WCF Team Room (test site)") and fills it.
4. In Google Calendar, that account shares it: the calendar's Settings and sharing > Share with specific people. "Make changes to events" lets someone add to it from their phone.

Hourly, and after each booking, `worker/google-calendar.ts` brings it in step with Salesforce. Deleted in Google by mistake: the page says the connection ended, and connecting again makes a new one. Disconnecting leaves the
calendar where it is in Google.

## Feedback
Everyone can report a bug, give feedback or make a suggestion: members at `/member/feedback`, staff at `/feedback`. Admins read all of it there and say whether it is being worked on or closed. It has no switch: it
works once `WCF_App_Feedback__c`, `WCF_Feedback`, `WCF_AppFeedback`, `WCF_MemberFeedback` and the class access in `WCF_App_User` and `WCF_Member_Service` are in that org. Until then the page says it can't be reached.

## State registrations
Super admins keep one list at `/state-registrations` of where WCF is registered to ask for gifts and where it files corporate reports, with due dates, next steps and
what was filed. Home and Everything waiting show a place from 60 days before it is due. It has no switch: it works once `WCF_AppRegistrations`, its two objects and the class access in
`WCF_Super_Admin` are in the org. It starts empty: the rows are added in the app, by a super admin, and are never in this repo.
The links to each state's own pages are in `src/lib/reg-links.ts`. States move their pages: check them each year and change `LINKS_READ` with them.

## Facts for grants
Staff with the Development role find what grant forms ask about WCF at `/development/grants`, each with a Copy button. What WCF already records (people and veterans served, results) is
worked out from Salesforce each time the page opens, and the revenue on each tax return comes from ProPublica's public copy, kept in Cloudflare's cache for a day. The rest is typed by staff, with its source, its date and who last
confirmed it. It has no switch: it works once `WCF_AppGrantAnswers`, `WCF_GrantFacts`, its object and the class access in `WCF_Development` are in the org. It starts empty: the answers are typed in the app, by staff, and are never
in this repo. The questions are one list, `GRANT_QUESTIONS` in `src/lib/grant-answers.ts`: it holds only what one template form asks that fits any form, and staff add more on the page as they need them.
The Resiliency Program's measured results have their own tab, `/development/grants/results`, with a one-page PDF to attach. They are the numbers on WCF's public results page, so that page's class, `WCF_PublicResults` (not in this
repo), has to be in the org; without it the tab says it can't be read.

## Executive roadmap
Leadership, and the people they give the Executive roadmap role on Staff access, keep the year's milestones, decisions, numbers, projects, reviews and posts at `/roadmap`. It has no switch: it works once
`WCF_AppRoadmap`, its two objects, the permission set `WCF_Executive_Roadmap` and the class access in `WCF_Super_Admin` are in the org. It starts empty: a super admin brings the workbook in with **Bring in a newer
workbook**, which reads the .xlsx in the browser and shows every difference first. The lines are never in this repo.
The page opens on the year as a timeline, where each line can be updated, and has a tab for each sheet of the workbook, with the sheet's name and all of its columns.

## Board meetings
`/board` in the Team Room runs WCF's board meetings from the first draft of an agenda to filed minutes, and `/member/board` is the board members' own side.

- **Who.** The Board Secretary and the Chair run it, from either side: with a staff login in the Team Room (`WCF_Board_Secretary`, `WCF_Board_Chair`), or on their own board pages when their seat's office says "Secretary" or "Chair", with no
  Salesforce login. Both sides use the same parts (`src/components/board/`). Only staff open a board member's pages. The staff contact for the board reads. A board member signs in with an ordinary app account, and the pages open only when the
  Secretary has verified their seat, picked their record on it and opened it (Board, then Members). Two people can't hold one seat, and one person can't hold two.
- **In a meeting.** Plan it, share it with the board, set up Zoom, call it to order, take the roll, open one vote at a time, end it. A vote needs a quorum marked present, a mover and a second, and an answer from everyone present.
- **Between meetings.** A written consent is in effect only when every voting director in office has signed it from their own account.
- **Their accounts.** Under Board, then Members: each seat's title and bio, whether that person has an account yet, and "Invite them to their account", which shows the address before the one email goes out. On their side, a card with their
  name, photo and title opens the page, "My record" has their own votes, meetings and tasks, and "People" has everyone on the board.
- **After.** Send the minutes to the board, settle corrections, approve them by a motion at a later meeting (or type in how they were approved), file the signed copy, then record the outcome of each item.
- **Switches.** `BOARD_ACCOUNTS` ("1" opens board members' pages) and `BOARD_WRITTEN_CONSENT` ("1" allows written consents). The second is "0" in `live-site.jsonc`, waiting for
  counsel to check the bylaws and the words above the signature. With both off, the staff side works with votes typed in by the Secretary.
- **Try it.** With sample data, `/api/member/sample/board/1` to `/4` sign in as the made-up Chair, a director, the Secretary and a trustee who doesn't vote.

## Card statements
Staff with `WCF_Spending_Admin` add each month's credit card statement at **Finances > Card statements**. They download the PDF from the card company's website and choose it on the page;
it is read in their browser and only the totals are saved, in Salesforce. Home and Everything waiting show a payment from 10 days before it is due until it is recorded, and a statement that
is 3 days late. It has no switch: it works once `WCF_AppCards`, its object and the class access in `WCF_Spending_Admin` are in the org, and it starts empty.
"Do the books agree?" uses the Spending page's QuickBooks connection and reads one more report, the Balance Sheet, on each statement's closing date. It finds a card by the last four digits in the
name of its credit card account, so keep those digits in the account's name in QuickBooks.

## Instructor invoices
Staff with `WCF_Spending_Admin` type in what an instructor's invoice says at **Finances > Instructor invoices**. The page holds each line against the record of that class (**Class records** under Resiliency) and
against the rate WCF approved, and names what doesn't agree: no record, a record that isn't checked yet, a cancelled class, another day, a class billed before, another rate, or sums that are off. It approves
nothing and pays nobody. It has no switch: it works once `WCF_AppInvoices`, its three objects and the class access in `WCF_Spending_Admin` are in the org, and it starts empty. Add each instructor's approved rate
first, in the app and never in this repo: until there is one, no invoice can be found to agree.

## Event sign-ups
Staff with `WCF_Volunteer_Staff` see on **Event sign-ups** who signed up for which events, who came, and who agreed to the volunteer
policies, and add notes on how each person did and what kinds of event to ask them to first. The kinds are the `Prioritize_For__c` values in
Salesforce. When WCF changes its volunteer policies page, change `VOLUNTEER_TERMS.version` in `src/lib/member-events.ts`.

## Outreach volunteers
Staff who look after volunteers (super admins and the community relations track) name a volunteer on **Volunteers > Outreach**. That person gets an **Outreach** page in their own app account, with no Salesforce sign-in: they record who they
reached, finish tasks, and ask WCF to follow up. From an open website, partner or volunteer inquiry, staff press **Hand to a volunteer** to give it to one of them. There is no setting to turn on: the page exists for whoever is named.
Someone without an account is invited from their outreach page. Nothing here sends an email except that invitation.

## Ads and website results
Super admins and the community relations track see what WCF's ads cost and brought in, and visits to the website, at
**Community > Ads and website results** (`/ads`, `worker/marketing.ts`). It only reads and saves nothing. Each source fills in
by itself once its settings are there; until then the page says it isn't connected. Nothing changes in Salesforce.

WCF does every step with a sign-in or a key.
1. Google Cloud (console.cloud.google.com), signed in as WCF Admin: one project. Turn on the **Google Analytics Data API** and
   the **Google Ads API**, and on the Ads API's page ask for Explorer access. No developer token: Google retired those.
2. In that project: IAM & Admin > Service Accounts > create one with no roles, then Keys > Add key > JSON. If Google refuses to
   make a key, the organization blocks them (policy `iam.disableServiceAccountKeyCreation`).
3. Google Analytics > Admin > Property access management: add the service account's address as **Viewer**.
4. Google Ads > Admin > Access and security: add the same address as **Read only**, on the regular account and on the Ad Grant
   account. This is what keeps it to reading, because Google has no read-only permission for the Ads API itself.
5. Meta: an app in WCF's business portfolio with the Marketing API, and a system user who may only view the ad account's
   performance. Make its token with **ads_read** and nothing else. If the token has an end date, the page says so when it stops.
6. Cloudflare: `wrangler secret put GOOGLE_REPORTS_KEY` (the whole JSON file; then delete the file) and
   `wrangler secret put META_ADS_TOKEN`.

| Account number (set like the keys, in Cloudflare, so a deploy leaves it alone) | What it is |
|---|---|
| `GA_PROPERTY` | the Analytics property's number (not the `G-` id) |
| `GOOGLE_ADS_ACCOUNT`, `GOOGLE_GRANT_ACCOUNT` | the customer number at the top of each Google Ads account |
| `GOOGLE_ADS_MANAGER` | only if both are reached through a manager account: its number |
| `META_ADS_ACCOUNT` | the ad account's number in Meta Ads Manager |

`GOOGLE_ADS_ACCOUNT` is money WCF pays; the Ad Grant is free advertising and is never added to it. Google and Meta each retire
a version of their API about once a year: the versions are in `reports` in `worker/marketing.ts`.

## Social messages
Messages people send to WCF's Facebook Page and Instagram account land in Salesforce and wait for the right track at `/social`, where staff answer them. An automated menu says hello, asks what the message is about, links to the
right page of the website and takes down how to reach someone who asks for a person. Words on the community's watch list skip the menu: the crisis lines go back at once and the safety responders have it. LinkedIn has no
connection open to WCF, so staff add those messages by hand on the same page and answer them in LinkedIn.

It is off unless `SOCIAL_INBOX` is "1" and Meta's keys are set. The page itself works without them, for LinkedIn messages, once `WCF_AppSocial`, its two objects and the class access in `WCF_App_User` are in the org.

**Before it is switched on for everyone**
- The website's privacy page says that messages on Facebook, Instagram and LinkedIn are kept in WCF's records for a year, and how to ask for them to be deleted. Meta asks for the address of that page.
- Meta's own automatic replies are off (Meta Business Suite > Inbox > Automations), or people get two hellos.
- The words in `worker/social-menu.ts` and the pages it links to are approved. "Our goal is to respond within one business day" stays out until `COVERAGE_VERIFIED` in `src/legal/coverage.ts` is true.
- Someone holds safety lead or deputy, and `CHAT_URGENT_WEBHOOK` is set, so a message that can't wait reaches a person.

**Connecting Meta** (free; steps read on developers.facebook.com on Dec 30 2026, and Meta renames its buttons)
1. Someone with full control of WCF's Meta business portfolio signs in at developers.facebook.com and makes an app in that portfolio with the use case **Engage with customers on Messenger from
   Meta**, and Instagram messages added to it.
2. In the Instagram app, WCF's account is a professional one connected to the Page, and **Settings > Messages and story replies > Message controls > Connected tools > Allow access to messages** is on.
3. Copy the app's secret (App settings > Basic) and make up a long random word for Meta's check. Set both, then the account numbers: `wrangler secret put META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_PAGE_ID`, `META_IG_ID`.
4. Connect the Page under **Generate access tokens** with the permissions `pages_messaging`, `pages_manage_metadata`, `pages_show_list`, `business_management`, `instagram_basic` and `instagram_manage_messages`. Set the Page token it
   gives with `wrangler secret put META_PAGE_TOKEN`. One made from a long-lived sign-in doesn't end by itself, but it stops when that person's password or access changes.
5. Under **Configure webhooks**, type `https://<the app's address>/hooks/meta` and the same random word. Subscribe the Page to `messages`, `messaging_postbacks`, `message_echoes` and `messaging_referrals`, and Instagram to `messages`,
   `messaging_postbacks` and `messaging_referral`.
6. Publish the app. While it isn't published, Meta sends only messages from people who have a role on it. That is the safe way to try it: connect the dev site first, with staff writing to the Page, then change the address to the live app's.
7. Meta's pages disagree about what comes next. The Messenger and Instagram overviews say an organization's own accounts need no review. The webhooks page says messages from people without a role on the app need Advanced Access, which
   means App Review and a verified business. Write to the Page from an account with no role on the app: if nothing arrives, ask for the review.
8. An answer can go out for 24 hours after someone's last message. If Meta also allows the Human Agent feature, set `META_HUMAN_AGENT` to "1" and a person's own answer can go out for 7 days.

| Setting | What it is |
| --- | --- |
| `SOCIAL_INBOX` | "1" takes messages in from Meta |
| `META_HUMAN_AGENT` | "1" once Meta has allowed the Human Agent feature |
| `META_APP_SECRET` (secret) | the Meta app's secret: every call from Meta is checked with it |
| `META_VERIFY_TOKEN` (secret) | the random word for Meta's check of the address |
| `META_PAGE_TOKEN` (secret) | the Page access token the app answers with |
| `META_PAGE_ID`, `META_IG_ID` (secrets) | the numbers of the Page and of the Instagram account; without the second, only Facebook comes in |

**When something is down.** Meta stops sending WCF's messages after an hour of failed calls. So when Salesforce can't take one, the Worker keeps it, encrypted, in D1 and tries again every minute; it is deleted there the moment Salesforce
has it, and after 7 days at the latest. The crisis lines go out even then. **Systems > Feeds** has a line for Social messages: Meta stopped sending (subscribe the Page again, step 5), messages held for more than 15 minutes, one that was
left out, or a key Meta refused (make a new one, step 4).

## Spending from QuickBooks
Super admins for spending (`WCF_Spending_Admin`) see what WCF spent on **Finances > Spending**: by month and by account,
from the Profit and Loss report in QuickBooks Online. The app reads the report when the page opens and saves none of it.
Only account names and monthly totals leave the Worker, never a bill, a payee or one payment.

Intuit has no read-only permission, so the app holds this page to it: `worker/quickbooks.ts` has one function that talks to
QuickBooks, it can only GET, and only that report and the company's name. `test/quickbooks.test.ts` checks this. The one
thing that writes is "Stripe payments in QuickBooks" below, in its own file. When it is set to WCF's real books it uses this
same connection, and the page says so.
The connection's keys and QuickBooks' number for the company are in D1, encrypted with `TOKEN_ENC_KEY`.

Setup (WCF does the steps with a key or a sign-in). Do the practice company first ("Stripe payments in QuickBooks" below, with
the same Intuit app): before it gives out production keys, Intuit asks if connecting, disconnecting and reconnecting was
tried on a practice company.
1. developer.intuit.com: sign in, make a workspace, and in it an app for **QuickBooks Online (Accounting)**, not Payments.
   No listing in Intuit's app store is needed.
2. Keys & Credentials > Production: host domain = the app's host name, without https; launch, disconnect and reconnect
   address = `https://<app>/finance/spending`; license terms = `https://<app>/terms`; privacy = `https://<app>/privacy`;
   hosting = United States with no IP address (Cloudflare has no fixed one). Press Next in each section: saving one clears
   what was typed but not saved in the others. Then answer Intuit's questionnaire about the app.
3. Settings > Redirect URLs > Production = `https://<app>/auth/quickbooks`. Intuit shows this, and the production keys, only
   once the questionnaire is done.
4. Cloudflare: `wrangler secret put QBO_CLIENT_ID` and `wrangler secret put QBO_CLIENT_SECRET`.
5. In the app: Finances > Spending > **Connect QuickBooks**, signed in to Intuit as someone who manages WCF's company.
   The page shows the company's name; if it is the wrong one, disconnect and connect again.
- Intuit may ask for a security scan or statement within two weeks. Its list ("Security requirements" in its docs) asks for
  encrypted keys and company number, `no-store` on pages with QuickBooks data, and no QuickBooks data in logs or given to others.
- When a call to Intuit fails, the Worker's error log has Intuit's own number for it (`intuit_tid`), which its support asks for.
- This connection is only ever WCF's real company, with the app's production keys. The practice company has its own.
- While Stripe payments go into the real books, disconnecting here stops them too. The missed days go in after connecting again.
- If nobody opens the page for about 100 days Intuit ends the connection. The page says so and offers to connect again.

## Stripe payments in QuickBooks

Puts what comes in through Stripe into QuickBooks, sorted: gifts, puppy program gifts, service dog application fees, store
sales, events, training portal, and Stripe's fees. Shop orders are paid through Stripe, so the shop needs no connection of its
own (a second one would count each order twice).

**State:** running against Intuit's practice company since Dec 23 2026, with WCF's real Stripe activity: the first 48 days went in,
and each kind's total, the payouts and the Stripe balance matched to the cent. On Dec 28 2026 Seth said yes to WCF's real books once
every practice day matched. The live app writes them (`BOOKS_WRITE` in `live-site.jsonc`), and the dev site no longer does. In the real books it starts on
Nov 20 2026 (`REAL_FROM` in `books-post.ts`): payments before that were entered by hand, and an earlier start would count them twice.

- `worker/books-sort.ts`: what each payment was for, and one day's entry. The surest mark is the form number FormAssembly puts
  on each payment. **A new paid form must be added to `FORMS` there**, or its payments wait as "not sorted yet".
- `worker/books-stripe.ts`: reads Stripe. It takes a restricted key only (`rk_...`) with read access to Balance, Balance
  transaction sources, Charges and Refunds, Disputes, PaymentIntents, Invoices and Subscriptions, and Payouts.
- `worker/books-post.ts`: one journal entry for each finished day (Eastern) and one transfer for each payout, never twice, in
  order. Every run first looks for entries it already made there. It stops at a day it can't put in whole and says why. It never changes or deletes anything in QuickBooks.
- `worker/books-page.ts`: runs it once a day (the 9:00 UTC job), and **Finances > Stripe to QuickBooks** for the Spending role:
  how far the books are, why a run stopped, whether QuickBooks and Stripe agree, and the payments someone has to sort by hand.
  The practice company has its own connection there; WCF's real company is connected on the Spending page. D1 keeps days, Stripe's
  ids, reasons and a hash of the company's number, never an amount or a name.

How the books are set up: a bank-type account in QuickBooks stands for the money sitting in Stripe. Payments go into it on their
own day, and a payout is a transfer out of it to the real bank account, so payouts sent by hand work. In the bank feed, match
each Stripe deposit to its transfer instead of adding it as new income. After each run the app compares that account with
Stripe's own balance.

| Setting | What |
| --- | --- |
| `BOOKS_WRITE` (var) | `practice`, `real` for WCF's real books, or anything else for off |
| `QBO_TEST_CLIENT_ID`, `QBO_TEST_CLIENT_SECRET` (secrets) | the **development** keys of the same Intuit app. Its development settings need the redirect address `https://<app>/auth/quickbooks` too |
| `BOOKS_STRIPE_KEY` (secret) | the restricted, read-only Stripe key. The real books take a live one only |
| `BOOKS_ACCOUNTS` (var, in `wrangler.local.jsonc`) | the practice company's accounts: JSON of QuickBooks account ids: `gift`, `puppy`, `dogFee`, `store`, `event`, `training`, `unsorted`, `fees`, `holding`, `bank` |
| `BOOKS_REAL_ACCOUNTS` (`wrangler secret put`) | the same for WCF's real books. Not a secret, but kept out of this public repository, and a release leaves it as it is |
| `BOOKS_FROM` (var) | practice only: unix seconds to start from: just after a payout that emptied the Stripe balance |

## The application fee
People apply in the app (`/member/apply`), and the website's pages about service dogs send them there. Someone in a program gets the line "Service dog" in
their menu until they are matched with a dog; signed out, the page asks them to sign in and says where someone new starts.

The service dog application's fee is paid on Stripe's own page, cards only. The amount and its name are in the form in Salesforce
(`WCF_DogApplicationForm`), never here. There is no webhook to set up: the app asks Stripe when the person comes back, and every 10
minutes for anyone who paid and closed the page. The payment carries the draft's id, so the QuickBooks page files it as a service dog
application fee by itself.

| Setting | What |
| --- | --- |
| `STRIPE_KEY` (secret) | a restricted key of its own, never the one for QuickBooks: Checkout Sessions **Write**, PaymentIntents **Read**, everything else None. It can't refund, pay out or read donors |
| `STRIPE_LIVE` (var) | `1` = real cards, and only a live key counts. Anything else: only a test key does. The dev site refuses `1` |
| `MEMBER_APPLY` | `1` = the application is open. A var in `live-site.jsonc`, a secret on the dev site |

To open it in the live app, in this order: Production Salesforce has `WCF_MemberApplication`, its objects and the form; the live key is
saved with `wrangler secret put STRIPE_KEY --config wrangler.live.jsonc`; `MEMBER_APPLY` goes to `1` in `live-site.jsonc` and the live app is sent.
Then one real application is paid and refunded in Stripe before anyone is told. To close it, set `MEMBER_APPLY` to `0` and send again:
drafts stay in Salesforce. Close it only when nobody is on the card page, because a closed app doesn't finish their application.

## Health studies
A tab on the member Community page with PubMed's newest studies on four fixed subjects (`worker/health-studies.ts`). It updates by
itself and nobody at WCF reads the studies first: the page says so. WCF's attorney should read its disclaimer before real members see it.

| Setting | What |
| --- | --- |
| `HEALTH_STUDIES` (var) | `1` = on. Anything else is off, and the tab isn't there |
| `PUBMED_CONTACT` (var, in `wrangler.local.jsonc`) | the address PubMed can write to; its rules ask for one |
| `PUBMED_KEY` (secret, optional) | a free key from an NCBI account. PubMed counts requests by network address, and a Worker shares its address with strangers, so without a key it says "too many" more often. The app asks again three times, then shows the last list |

## The Zoom class inside the app
Being tried (Seth, Dec 31 2026). A class can open beside the workbook (`/member/class/workbook/<week>?call=1`) and beside the presenter's
slides (`/resiliency/present?week=N&call=<class>`), in Zoom's own web screen (its Meeting SDK) framed from `/zoom-room/`. "Join on Zoom" in its
own tab always stays. The build copies Zoom's files out of `@zoom/meetingsdk` into `public/zoom-room/sdk/` (not committed).

| Setting | What |
| --- | --- |
| `ZOOM_IN_APP` (var) | `1` = on. Anything else is off: no button, no room, and the pages may not use a camera |
| `ZOOM_SDK_KEY`, `ZOOM_SDK_SECRET` (secrets) | the client id and secret of the app in WCF's Zoom account that has **Embed > Meeting SDK** on. Without both, it stays off |

The meetings must be in the same Zoom account as that app, or Zoom has to approve it first. Before real members use it: a real call tried on
phones, as host, with the recording and attendance right; the member notices saying that Zoom runs in the app and keeps its own things in the
browser; and Seth's yes. Zoom retires old versions of its kit, so update `@zoom/meetingsdk` when it says to.

## Website events
Staff with the Salesforce permission set `WCF_Website_Events` post, edit, take down and archive the
events on warriorschoice.org from **Website events**. The lists stay WordPress content: the app reads
and rewrites only the event list inside three UX blocks (upcoming, past, and a private "taken down"
block), between `/*wcf-events*/` marks it adds on the first save. Volunteer events get a Salesforce
sign-up campaign (see `salesforce/README.md`); archiving or taking one down unticks its Active box.

Every save checks that nobody changed the lists in between, reads the block back to make sure WordPress
kept it exactly, and puts it back if not. Pictures come from the website's media library or are uploaded
(JPEG or PNG, taken apart again first). The activity log records what was done, never event text.

Setup (WCF does the steps with a password):
1. WordPress: a user for the app with the **Editor** role, and an application password for it
   (Users, Profile, Application Passwords). Never an administrator's own sign-in.
2. Cloudflare: `wrangler secret put WP_USER` and `wrangler secret put WP_APP_PASSWORD` (same
   `XDG_CONFIG_HOME` and `--config wrangler.local.jsonc` as above).
3. `wrangler.local.jsonc`: `WP_SITE` (https origin, no path) and the three block ids `WP_EVENTS_UPCOMING`,
   `WP_EVENTS_PAST`, `WP_EVENTS_HELD`.
4. **Test mode** (`WP_EVENTS_LIVE="0"`, the default): the app writes only if all three blocks are private
   or drafts, so point it at private copies on a private test page. The real lists switch over only at
   the app's go-live (Seth, Dec 21 2026): then `WP_EVENTS_LIVE="1"` and the real block ids. The
   "taken down" block always stays private. In live mode the app also asks the host to clear its page
   cache after each visible change.

## Notices
Privacy, terms, cookie and accessibility notices are in `src/legal/content.tsx`. Staff and
members have separate privacy notices and terms. They must stay
true of the code: a new cookie, tracker, third party or stored field means updating them in
the same change, with the date in `src/legal/version.ts`.

## Salesforce side
`salesforce/` holds the Apex REST class the app calls and the setup notes for the External
Client App ("Log in with Salesforce"). Sandbox first.
