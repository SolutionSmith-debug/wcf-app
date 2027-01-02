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
- `src/App.tsx` only signs people in and picks a side. Every staff page is a line in `src/StaffPages.tsx`, which loads for staff
  only; the member side and the notices' text load apart too (`test/downloads.test.ts` checks it), so shared code takes WCF's name
  and links from `src/legal/links.ts`, never `content.tsx`. A list that can grow past 25 rows uses `src/components/FirstRows.tsx`,
  never for high-risk follow-ups or anything someone has to act on today.
- Search answers as you type (Seth, Dec 23 2026), with no Search button: names from the 1st letter, email and phone from the 2nd. Looking someone up in
  Salesforce uses `src/components/PersonFind.tsx`, with the email address in gray under each name (`FoundEmail`; Seth, Jan 2 2027: "so we can find who is who"); anything else that asks a server uses `src/lib/useLiveSearch.ts`. The text goes in a POST body, never an
  address. `WCF_AppViews.search` matches the start of a name, email part or phone part. Agents keep a 2-character minimum.
- Buttons (Seth, Dec 24 2026: "make all of our buttons different. Branded."): one set, described at "BUTTONS" in `src/styles/app.css`, with the cut corners and
  the arrow of WCF's mark. Use its classes and never restyle a button on a page. `.btn-stop` is only the last step of taking something away.
  A link that stands on its own is a `.go` (a thin frame and the arrow), or in a tight row a `.link-btn` (small, no arrow): never a bare underline (Seth, Dec 24 2026:
  "I don't want any basic links"). An event, cohort, dog or review that opens from a list is a `.go`; a person's name, a phone number or an email address in a list is a `.link-btn` (Seth, Dec 24 2026: "brand the name buttons with our cut rectangle"), and a small opener ("Show as a table") gets the same frame by itself. A link to one of the app's own pages is never inside a sentence: say the sentence, then the button. Only notices, outside sources, and a phone number or email address inside a sentence stay plain. `npm run typecheck` fails on a plain one (`scripts/plain-links.mjs`). Every choice in a row is a cut-corner
  `.chip`: no ovals (Seth, Dec 24 2026: "switch those ovals out"). An answer with its circle (a radio button anywhere) has the same shape: `.answer`, or a label in `.radios`. A whole box or row that presses (a number tile, a chart's line, Search, Alerts, a menu's buttons) is a `.cut`, and the footer's links are `.link-btn` (Seth, Dec 25 2026: "all of the unbranded buttons found and covered"). A page's style never takes away a button's own padding, and a row of buttons has a gap: `npm run a11y` measures both on every page (`scripts/button-space.mjs`; Seth, Dec 28 2026). Dog pages have their own button, a Malinois from the front (`.dog-btn`, `DogHead.tsx`).
- Marks (Seth, Dec 24 2026: "We should brand other pages as well"): each page's area has one line drawing (`src/lib/marks.ts`), in the menu, in a tile before the
  page's title (the frames put it there, so a page never adds its own) and on a main button through `Icon`. A new page needs its line there; a test checks the menus.
- The red Back button (Seth, Dec 24 2026) is drawn by the frames (`src/components/BackButton.tsx`), so a page never adds its own. It goes up one
  level, to the page's parent in `src/lib/back.ts`, wherever the page was opened from (Seth, Dec 29 2026: "the back button should not go to the previous page. It should just go back up one in the directory").
  Opened from that parent, it returns to it as it was left (`asLeft`). A page in the menu goes to Home, and a tab counts as its page. A new page inside another needs its line there.
- Side menus (Seth, Dec 23 2026): both can be hidden with "Hide menu" (`src/lib/useMenuHidden.ts`, `MenuFold`), remembered in that browser only;
  the cookies and member privacy notices say so. Phones keep their own menus.
- Both menus are the person's own (Seth, Dec 23 2026; `src/components/OwnMenu.tsx`, `src/lib/own-menu.ts`): every group starts folded on
  every screen, pages can be pinned, links move inside their group, and groups move. Kept in that browser only, and the same notices say so.
  Nothing opens or moves by itself, except that the app folds a member's Resiliency group once when they finish. It never decides who may open
  a page. A new staff page is a line in `NAV` (`Shell.tsx`); a new member page also needs an area in `src/lib/member-menu.ts` (a test checks).
  The member menu also fits where the person is (Seth, Dec 23 2026; `fits` in that file, `GET /api/member/place`): no Resiliency area for
  someone not in Resiliency, weekly checks while a class runs or one is still open, Graduates once they finish. If that can't be read,
  every page shows. It only shapes the menu. The course has no page of its own: it is "About the course" on My class (`AboutCourse.tsx`).
- The staff menu keeps the two programs apart (Seth, Dec 31 2026: "we need to split the resiliency program tabs and the dog program tabs"; `src/lib/menu-parts.ts`): Resiliency program, Service dog program,
  and Both programs for what truly serves both. A page the two share (Documents, the workbook, drop-off) opens one program's part at a time, with its own title and a line in each group (`part` in `NAV`), and never
  a choice that puts the two side by side again. A new staff page goes in its own program's group. An id in `NAV` is never renamed: people's pins and order go by it.
- **Salesforce is the system of record.** D1 holds only sign-in data: staff sessions (tokens
  AES-GCM encrypted), staff profiles (name, login, linked record) with scrambled PINs, who wrote which Team chat message and whose a time entry is (never the words or a note), one-time OAuth state, member accounts (hashed password, hashed email
  address, Salesforce Contact Id, passkey public keys), member sessions, known devices, short-lived codes,
  invitations (and, for a sign-up staff have to check, the name typed, encrypted until it's settled), slow-down counts, held emails (encrypted), Facebook and Instagram messages Salesforce can't take yet (encrypted, a week at most), photo and video storage counts, staff
  last-visit times ("since you were last here"), the QuickBooks, Google mail and Google Calendar connections' encrypted keys and an audit log. No copies of people's records. Drafts of member forms go to Salesforce, not D1.
- R2 (`MEDIA`) holds dog handlers' training photos and videos, the videos on sponsorships and on community posts from WCF, and proof
  for the leaderboard until someone decides on it (or while its member shows the video), only (too big for Salesforce). Each has a
  `WCF_Handler_Upload__c` or `WCF_Sponsor_Media__c` record in Salesforce that decides who sees it; receipts and dog records are
  Salesforce Files. Receipts are read in the member's browser (Tesseract, `src/member/receipt-reader.ts`).
  R2 must stay inside Cloudflare's free allowance (Seth, Dec 21 2026): every R2 call counts through
  `worker/storage-budget.ts`, which refuses uploads before the line and emails `STAFF_ALERT_TO`. Staff who hold Handler uploads can delete a
  photo or video for good on that page ("Photos and videos" lists the largest first): the record goes, then the file (`dropFile`), never a receipt or dog record.
- Staff sign in with **"Log in with Salesforce"** (OAuth web-server flow + PKCE). Every data
  call runs as that user via the Apex REST class `WCF_AppApi` (`salesforce/`), so Salesforce
  profiles, permission sets and sharing decide what each person sees.
- **Members (participants) are NOT Salesforce users.** They sign in with email and password
  (`worker/member.ts`, own cookies, own tables). Member data is read by one Salesforce
  integration user that can run the member Apex classes (`WCF_MemberApi`, `WCF_MemberApplication` and the others in permission set
  `WCF_Member_Service`) and nothing else. The same user runs
  `WCF_ChatAlerts` (permission set `WCF_Alert_Service`) for the urgent-follow-up Google Chat notices and the hourly
  Systems watchdog (`worker/chat.ts`, `worker/watch.ts`): counts, kinds, times and safety roles only, never a name.
- **Service dog application** (`/member/apply`, `worker/application.ts`): questions come from Salesforce, drafts and
  files go to Salesforce, and the fee is paid on Stripe's page (`worker/stripe.ts`; a live key is refused unless
  `STRIPE_LIVE` is "1"). Closed unless `MEMBER_APPLY` is "1": set it only once `WCF_MemberApplication`, its objects and the
  `WCF_DogApplicationForm` static resource are in that org. Answers to the form's health part live in `WCF_Application_Health__c` and never go in emails or summaries.
- The application is done in the app, not on the website (Seth, Dec 31 2026: "the dog application will come off of the website and be a part of the app"). Everyone coming into the
  Resiliency Program has one "Service dog" dropdown from their first sign-in, with only "My application" in it: "the only thing visible should be the application. Until they submit the application and get it approved, then the
  rest of the dog dropdown unlocks" (Seth, same day; `offered` in `src/lib/member-menu.ts`). Approved is the stage Approved/Placed on their newest application (`WCF_Training.isApproved`): it opens My dog, the Training log and
  Training lessons, and the pages about a dog say so until one is placed with them (`src/member/NoDog.tsx`). Someone with a dog keeps all of it, as "My dog". Try it as `/api/member/sample/approved`.
  A volunteer or donor has the application only once they started an application, or WCF asked them for one (`application` in `/api/member/me`); then it is first on their Home too. Nobody has it where `MEMBER_APPLY` is off. Signed out, `/member/apply` says to sign in, and that someone new starts with the short interest form on the website.
- Nobody at WCF is emailed about an application sent in the app (Seth, Dec 31 2026: "won't need an email. They will just need to be reviewed in the team room"). It waits under Everything waiting and on Home (area `dogReviews`) until someone moves
  its stage, and opens the application itself. `WCF_ContentVersionTrigger` keeps a file added to one in Salesforce from setting off the old emailed report, which still runs for the website's form. The applicant's own emails stay.
- Approving (Seth, same day, on a card: "Service dog staff and admins") has its own button on the application, with a reason. It opens the dog pages for that person and emails nobody, and the form says both. Declining is done in Salesforce.
- Moving and closing applications (Seth, Jan 2 2027: "we should be able to move them forward or backwards in the stage and also mark as deleted or resolved. With notes if we cannot reach them. This is mainly for just clearing up old applications."; `MoveForm`
  in `ServiceDogPage.tsx`, `movesFrom` in `tools-types.ts` and `WCF_AppTools`: change both together): always with a note, and nobody is emailed. Closing is Resolved, Couldn't reach them or Delete it, and all three only set the stage Withdrawn ("Closed" to staff): nothing is
  erased, and "Put back" undoes it. Their service dog follow-ups close with it, which ends the "We tried to reach you" emails; a high-risk one never does. It makes no `WCF_Program_Removal__c`, because that would hold back their next application. Every stage change here
  runs with `WCF_ProgramRemoval.applying` on, or Salesforce would email the applicant; `would_email` covers the one email that doesn't stop. The log gets the stage only.
- The fee (Seth, Dec 28 2026): cards only, phone wallets included, so a payment works or fails at once. The application is saved as a trial and taken back before the card
  page opens, so a refusal shows, with its question, before any money moves. One that still won't save after paying is tried every 10 minutes, listed under Everything waiting
  (`paidApps`, Service dog) and emailed to `STAFF_ALERT_TO` within the hour, naming nobody. Its reason is what Salesforce refused, never an answer or which health question.
  So is one refused with a fee code or before paying, when no question can be named to the person: nothing is charged, and it stays theirs to send. Whatever a send sets off in Salesforce runs as the app's service
  user, who can open no record: any class it reaches says `SYSTEM_MODE` and has a test run as that user (`WCF_FeeWaiverService`, Dec 31 2026).
- The fee recorded is what the card page showed and the person paid, also when the fee has changed since; the new one is for the next card page (Seth, Dec 28 2026). The application open in two
  windows: the newest saved copy wins, and the older one is told and saves nothing until it opens the newest (`WCF_App_Draft__c.Revision__c`, `AppWindow`). A new route that changes the draft names its window too.
- **Application review** (`/service-dog/application/:id`, `worker/dog-review.ts`, Apex `WCF_AppDogReview`): staff read an application and log
  each contact with its references. The reviewer role may read the health answers (Seth, Dec 23 2026); they load only when asked for and each
  look is logged. The provider's letter and the VA letter are health files (Seth, Dec 27 2026): with the health answers, and each opening is logged too. Everyone else reads only
  that they are there. Answers, reference names, notes and outcomes never go in the audit log. Agents never get the review page or its counts.
- Handler training lessons (`/member/training/<n>`, `src/member/Lesson.tsx`, `worker/training-lesson.ts`; Seth, Dec 23 2026: "The quizzes are
  only to check the knowledge that they learned"): slides in order, each with its written part, then the files, then the quiz. The text is WCF's
  licensed material: only in Salesforce (`Lesson__c`), never in this repo (the sample lesson is invented). A passage the October 2026
  review found unsafe or wrong is held back and says so until A.J. approves it, and a medical one until a vet does too.
- An answer can be lost after Salesforce saved (Seth, Dec 24 2026, the surge test). So a form that adds a record saves through `saveOnce`
  (`src/lib/save-once.ts`): a random key in the `X-WCF-Save` header (`worker/save-key.ts`), and Apex gives back the record that key made
  (`WCF_SaveOnce`). A finished video is deleted only on a plain refusal; otherwise the daily run asks Salesforce first (`worker/storage-unsure.ts`).
  Only a 401 shows the sign-in page: any other trouble says so with Try again (`CantCheck`). A list that is cut short says how many are missing.
- Floods (Seth, Dec 24 2026: "impervious to DDoS attacks as far as we can be"; `worker/flood.ts`, `counter.ts`, `sf-room.ts`; README "Floods of traffic"): counts turn a flood away before D1 or
  Salesforce is asked. Leave room for a whole class on one network, slow down and never lock out, and a turned-away page shows the crisis lines. Read a JSON body with `jsonObject` or
  `readSmall`, never `c.req.json()`. Near the end of Salesforce's daily calls members' reads pause first: staff, safety notices and saves never do.
- `DEV_MOCK=1` serves fictional sample data, honoured only on localhost.
- Volunteer skills map (`/volunteers?tab=map`, `worker/volunteer-map.ts`, Apex `WCF_AppEvents`): volunteers by wide area (14 parts of Florida, else the state; `src/lib/volunteer-areas.ts`) or by county
  (Seth, Dec 31 2026: "county breakdown for volunteer map based on ZIP Code"; `CountyMap.tsx`). A county comes from a ZIP code only, never from a phone number, and whoever has no ZIP code is counted and
  listed as that (`NO_COUNTY`), never left out quietly. ZIP codes and phone area codes stop in the Worker. Always say when a place comes from a phone number: it is a guess. Never narrower than a county, no pins.
  The staff and member privacy notices say what staff see: change them together. `node scripts/build-geo.mjs` makes the county names and ZIP table.
- Development pages (`worker/development.ts`, Apex `WCF_AppDevelopment`): WCF Development permission set only. The
  website shop's totals come without a buyer's name, contact details or street address. The donor map gets ZIP codes from Salesforce and turns them into
  county counts in the Worker: no ZIP code reaches the browser, counties under 5 say "fewer than 5", no pins. A state opens to its
  counties (Seth, Dec 24 2026; `src/lib/donor-map.ts`): donors in a small county and donors with no usable ZIP code are one number together, never apart. The
  October 2026 Contact import is never used for outreach (Seth, Dec 21 2026). The funder report is counts only.
- Finances (`worker/finance.ts`, Apex `WCF_AppFinance`; Seth, Dec 23 2026): `/finance` is money received, for the Development or
  Spending role, totals only (never a donor, a record or one payment). Only money that came in counts, sorted by `WCF_Giving`;
  what nobody has sorted is its own striped line, never added to gifts. `/finance/spending` is what QuickBooks says was
  spent, and `/finance/staff-time` staff time, both for the Spending role and never added together (pay is in both).
  `/finance/use` ("Use of funds", `src/pages/FundTrackerPage.tsx`; super admins and the Donor pages role) is sponsorships against their
  goals and the filed figures on how WCF used its money, each with its years and source: never added to or compared with the other views.
- QuickBooks (`worker/quickbooks.ts`; Seth, Dec 23 2026): this file is read only by our own rule, because Intuit has no read-only permission. One
  function there talks to QuickBooks: GET only, the Profit and Loss report, the Balance Sheet (for Card statements alone) and the company's name. Account names and
  monthly totals leave the Worker, nothing is saved, and the keys are encrypted in D1. Only `books-post.ts` (below) writes. The books aren't split by program: never show a split no record holds.
- Card statements (`/finance/cards`, `worker/cards.ts`, Apex `WCF_AppCards`, `WCF_Card_Statement__c`; Seth, Dec 29 2026): the totals on each credit card statement, for the Spending role. The PDF is read
  in the browser (`src/lib/card-read.ts`) and never sent; a figure that isn't clear is left blank, never guessed. No AI, and the app reads no mailbox: someone downloads the statement and adds it. Every
  charge is already in QuickBooks, so none of this is ever added to Spending. "Do the books agree?" finds a card by the last four digits in its account's name, and gives that one balance only. The app pays
  nothing and changes nothing in the books. A payment due in 10 days, or a statement that should have come, waits on Home and `/work` (area `cards`), without an amount. Only a card's name and last four digits are kept, and
  a real card or figure never goes in this repo. Never an agent tool, no export. The log gets the record and the step.
- Instructor invoices (`/finance/invoices`, `worker/invoices.ts`, `src/lib/invoices.ts`, Apex `WCF_AppInvoices`; A.J. and Seth, Dec 29 2026): each line of an instructor's invoice held against the record of
  that class ("Class records" below) and the rate WCF approved, for the Spending role. `WCF_AppInvoices` alone says what doesn't agree, and works it out anew each time, so a class record corrected later shows
  here too. Someone types what the invoice says, also where it is wrong. "Everything agrees" is a check, never an approval: the app approves no rate or invoice, pays nobody and adds none of it to Spending. Whoever
  filed a class's record can't settle the invoice for it. A rate is recorded with where it was approved in writing. Nothing longer than 8 digits in a row is taken (a bank account, a tax number), and the invoice's
  file is never sent. A real rate, name or invoice never goes in this repo or a pull request. Never an agent tool, no export, no emails. The log gets the record and the step.
- Ads and website results (`/ads`, `worker/marketing.ts`; Seth and A.J., Dec 24 2026): Meta ads, Google Ads, the Google Ad Grant and Google
  Analytics, for super admins and the community relations track; if Salesforce can't say who someone is, the answer is no. It only reads: ads are
  changed in Meta and Google. Totals and campaign names only, never a person or a page address. The Ad Grant is free advertising, never added to what
  WCF spent, and none of it is added to Finances. Each source stands alone: one that fails says so. Nothing is saved. Never an agent tool.
- Giving histories and thank-yous (`worker/giving.ts`, Apex `WCF_Giving`, `WCF_AppGiving`, `WCF_MemberGiving`, `WCF_Thanks`;
  Seth, Dec 23 2026): `WCF_Giving` alone decides what a gift is. Many Salesforce "donations" are event tickets, so anything
  unsure waits for staff and is never shown to the donor, put on the yearly PDF or thanked. Development permission set only
  on the staff side; super admins change the thank-you rules, and with no rule on, nothing goes out. Never promise an item
  for a gift, never put a value on donated goods, and never email a thank-you for a payment the website receipt covers.
  "Payments to sort" is one list of every year (`WCF_Giving.waiting`): the overview, `/work` and the page count that same list. The overview's
  thank-you count is the Thank-yous list's. Staff can also write one email to one donor, or start from a saved one (Seth, Dec 28 2026: "our own unique thank yous";
  `src/components/ThanksWords.tsx`). It can name one gift (Seth, Dec 31 2026: "Connect donation amounts and auto search to thank you feature"): staff find the donor as they type
  (`WCF_Giving.find`, among people who gave) and one sentence with the amount and date comes from the record. Salesforce alone writes it (`WCF_Thanks.says`), nobody types it, and nothing goes if the gift changed.
  It never has the tax wording and always says it isn't a tax receipt. Picking a saved one for a rule copies it; only a super admin changes a rule. The attorney's tax paragraph changes only when WCF says so. Agents get none of it; the log gets the step and record only.
- Store orders (`worker/store.ts`, Apex `WCF_AppStore`): WCF Store Orders permission set only. The website shop is read
  only through WCF's own add-on on the site (`website/app-orders.php`, `worker/shop.ts`; secret `SHOP_ORDERS_KEY`, var
  `WC_URL`), never with a WooCommerce key. Orders stay in WooCommerce and nothing is copied here. The printed
  mark is the same one the shop's print-ticket email sets (Seth, Dec 22 2026). The add-on is live on the website:
  a change to that file reaches shoppers' site only when WCF pastes it into its WPCode snippet, with Seth's OK.
- Moving orders along and shipping labels (Seth, Dec 24 2026: "manage our full shop workflow from the backend, including generating shipping labels and marking the
  different statuses"; `worker/store-label.ts`, `shipstation.ts`, `src/components/StoreLabel.tsx`): the add-on's `status` route is off until an administrator ticks it on the
  website. Only "shipped" emails the customer. Unpaid orders, cancelling and refunds stay in WooCommerce. A label spends real postage from WCF's ShipStation wherever
  `SHIPSTATION_KEY` is set: a person presses Buy at a price they were shown, one label an order (a claim in D1 for 10 minutes), and when the answer is lost staff are told
  to look, not to buy again. The buyer's address is only on the PDF, never kept or in an answer. Never an agent tool. The log gets the order number and the step only.
- Shop products and the members' shop (`/store/products`, `/member/shop`, `worker/shop-control.ts`, `website/app-shop.php`; Seth, Dec 23 2026): one
  WooCommerce, and a product's place decides who can buy it. Changing products is the Shop products role (`WCF_Shop_Manager`), never an agent tool and
  never in a track. The add-on has its own key and two switches of its own, off until WCF turns them on; it can hide a product, never delete one.
  Members-only products are private in WordPress. Members pay on the website, which is told what they picked and never who they are: no name, account or
  program ever goes with an order, and there is no member discount. The live shop is changed only with Seth's OK.
- Stripe to QuickBooks (`/finance/stripe`, `worker/books-sort.ts`, `books-stripe.ts`, `books-post.ts`, `books-page.ts`; Seth, Dec 23 2026): `BOOKS_WRITE` is "practice" (a
  practice company, own connection and `QBO_TEST_…` keys) or "real" (WCF's real books, over the Spending page's connection; Seth's yes, Dec 28 2026: "once
  practice checks out"). The real books start on Nov 20 2026 and never earlier: those days were entered by hand. One journal entry a day and one transfer a payout, never edits or deletes.
  Stripe is read with a restricted key. A payment it can't place goes to "unsorted" with a reason, never to a guess. No donor or
  buyer name goes to QuickBooks. No second connector for the shop: its orders are already in Stripe. D1 keeps ids, days and
  reasons, no amounts, and a hash of the company's number. Runs daily; the page is for the Spending role and never an agent tool.

## Member side rules
- The Contact comes only from the signed-in session, never from the request. Member data routes
  take no input, write routes take only their own form fields (anything naming a record is refused),
  and the Worker checks that Salesforce answered for that same Contact. Every new member route gets a
  test in `test/member-isolation.test.ts` that asks for someone else's record.
- An open page belongs to one member (Seth, Dec 28 2026): it sends the mark it opened with (`src/lib/page-mark.ts`) on every call, and `requireMember` refuses another member's with `someone_else`. A save
  that doesn't go through `send` adds `markFor`.
- A save after the sign-in ended never leaves the page (same day): it says to copy what was typed and sign in again. `post` in `src/member/api.ts` does it; one of its own takes `keepPage` (`src/member/keep-page.ts`).
  Only a read as something opens goes to the sign-in page.
- After a quiet sign-out the same person comes back to the page they were on, and anyone else starts at Home (same day): members in `MemberApp.tsx`, staff by the mark sent with `/auth/login`.
  Agreeing to the notices sends the version the page showed (`versionShown`): never record today's version for them.
- "Ask WCF to call me" (`src/member/CallMe.tsx`, `src/lib/call.ts`; Seth, Dec 29 2026: "a details box where you can enter free text if you want to include a note on why you are requesting", "if a phone number is not
  stored, it should be able to be added directly from the web app"): the note is optional, kept only in `WCF_Outreach__c.Member_Note__c` and shown only on the person's page, under that follow-up. A row says there
  is one, never what it says. Never in Details, the log, an email, Google Chat or an agent's answer. A watch phrase only shows the writer the crisis lines. A member's phone number (`MyPhone.tsx`, also on Account, for every
  account) goes on their Contact, the app shows its last four digits only, and the log says only that one was saved.
- Sign-in, reset and join answers never reveal whether an address has an account or invitation.
- An account is bound to one Contact at invitation time. Anything ambiguous waits for staff.
- Members see plain steps: never notes, scores, flags, staff names, or a decline. The exceptions are the support words after a check-in ("Safety and scores"), a person's own results letters ("Past results") and the first name of whoever takes a call once it is set ("Booking a time").
- Emails never name a program and carry a code, not a link that signs in. One exception: the reply to the Resiliency interest form (`interest` in `worker/mail.ts`) says below its code what the
  program is and what participants report (Seth, Dec 19 2026), never in its subject or first line.
- The website's interest form leads to an app invitation instead of the emailed questionnaire (Seth, Dec 31 2026; `worker/interest.ts`, `worker/intake-reminders.ts`; Apex `WCF_Outreach`, `WCF_MemberApi`): the
  intake is answered in the app after the account is made. Two switches, and the order matters (README, "Member accounts"): a person gets one email or the other, never both, never neither. Someone held for staff
  hears only that WCF got the form. An account with the intake unanswered is reminded on days 3, 5 and 7, then never again; it is no sign of how someone is, and makes no follow-up.
- Dog applicants answer the intake in the app too (Seth, Dec 31 2026: "they will be doing the intake for the resiliency program and the dog application at the same time in the app"): neither waits for the other. The app
  tells Salesforce who has an account (`worker/account-marks.ts`, `Contact.App_Account_On__c`), and for them Salesforce's email after an application and its weekly reminder open `/member/checkin`. Its own day 3, 5 and 7
  reminders leave them out: the app's count from the account, or from the day they came into Resiliency if that is later. The weekly one starts a week after those and has a switch of its own (`WCF_Weekly_Intake_Reminder`).
- How emails look (Seth, Dec 29 2026: "branded emails with branded buttons" and "a short description of the app"): one layout, `layout` in `worker/mail.ts`, for members and staff. The header and buttons are pictures
  (`npm run email-pictures`), because Gmail's dark mode turns CSS red pink: never red in an email's own styles. A page to open is a button, never an address in a sentence; its words are in `worker/email-buttons.json`.
  An email whose code belongs to the page that asked (sign-up, new device, new password) says so and has no main button. The invitation says what the app is and names no program,
  and carries the emergency numbers in a box (`crisis`; Seth, Dec 31 2026): never take that off an email that brings someone to WCF for the first time.
- Who an email is from (Seth, Dec 24 2026, "Yes, as listed"; `src/lib/mail-setup.ts`, `worker/google-mail.ts`): Resiliency, service dog and community relations
  follow-ups go out from their own addresses, so the address can show the program. The sender's name is always Warriors Choice Foundation and the words still never name
  one. Accounts, codes, notices and high-risk or check-in follow-ups stay on the info address. The app can only send, never read a mailbox.
- Create account, sign-up and new password (Seth, Dec 28 2026: "We need to catch any errors and display them"): every problem shows at once beside its box (`useBoxes` in `parts.tsx`, rules in
  `src/lib/new-account.ts`, which the Worker uses too), anything else right above the button. A new password is typed twice; the second never leaves the browser. The bot check ends with words, never a grey button.
  A password is 8 characters or more with a number and a capital letter (Seth, Dec 29 2026), and one from a known leak is refused. Then a passkey is offered, recommended and easy to skip, never on a shared
  device (`OfferPasskey.tsx`). Nobody has to open the notices to agree when creating an account (same day: "drop the requirement at signup"); a member asked again after a change still opens both (`NoticesChanged`). A new answer from those routes needs its words in `memberError`, and its box in `boxOf` if it is about one.
- Every member screen shows the Veterans Crisis Line (`MemberFrame` does this).
- Changing a notice in `src/legal/content.tsx` means changing `NOTICE_VERSION` in `src/legal/version.ts`
  (a new date, or the same date with `.2`, `.3` for another change that day); members are then asked to accept it.
- Other members appear by first name and last initial only: classmates (with team) and, once a member has
  finished, other graduates (Seth, Dec 21 2026, no opt-out). Never an Id, full last name or contact detail.
- Attendance on My class (`worker/member-attendance.ts`, Apex `WCF_MemberAttendance`): a member's own nights only, and where a
  make-up stands. A night with no record for anyone in the class says "not recorded", never "missed". Never minutes, the
  make-up link, worksheet answers or why a make-up closed.
- Profile photos (Seth, Dec 23 2026): required to create an account. The photo is part of the create-account form and is
  saved before the account opens. Members change it but don't remove it; staff take one down in Salesforce. A member
  without one (an older account, or taken down) is never locked out: a reminder stays on My steps. A Salesforce File on the Contact (`WCF_MemberPhoto`), not R2. Whoever sees a
  member's name sees their photo; another member's photo is reached only by a sealed ref made for the viewer, and
  Salesforce re-checks `WCF_MemberApi.canSee`. It shows wherever a name does except under No names posts (Seth, Dec 27 2026). Staff see it on
  `/person/:id`, by the page's own access rule, and on an event's pages; other staff lists are names only. Every JPEG is taken apart again in the Worker (`worker/jpeg.ts`).
- A website, never an app from a store, and no push. WCF's icon goes on a phone's home screen (Seth, Dec 29 2026: "instructions in the app on how to create a icon and the web app from the website
  for iPhones and Androids"): `/member/add-to-phone` and, for staff, `/add-to-phone` (`src/pages/PhoneIconPage.tsx`), linked from every footer, the member sign-in and Account. The icon opens the
  side it was made on, in its own window (Seth, same day; `src/lib/icon-side.ts`, `public/*.webmanifest`). Phone makers rename their buttons: check the steps on Apple's and Google's own help before changing them.
- Account security (Dec 22 2026): Turnstile on join and new password (off until `TURNSTILE_SITE_KEY` +
  `TURNSTILE_SECRET` are set; fails closed), optional passkeys (`worker/webauthn.ts`, no attestation, user
  verification required; adding one asks for the password again), a devices list with "sign out this device"
  (rough labels only, never the browser string). A new password and "sign out on every device" remove passkeys.
- Shared test accounts (Seth, Dec 23 2026): each made-up Contact in `SHARED_MEMBER` (a secret, commas between them, 20 at most) signs in without the emailed code, only on a
  sandbox with real email off (`worker/shared-account.ts`). Never in Production. A new route that changes the account itself or tells staff takes `notShared`.
- Every member screen has text size and read-aloud (`src/member/ReadingHelp.tsx`); read-aloud uses on-device voices only.
  They open from the header's "Reading help" button and are hidden until a member opens them (Seth, Dec 23 2026); an open
  row is remembered in that browser, like the text size, and the cookies, privacy and accessibility notices say so. The
  notices a member's pages link to (theirs, cookies, accessibility) have the button too (`src/pages/LegalPage.tsx`).

## Fake emails and pages (Seth, Dec 24 2026: "our users are as insulated from phishing attacks as possible. Same with the back office")
- An address in someone's words is never clickable. Wherever another person's words show, `LinkCaution` (`src/lib/web-address.ts`) goes under them: it warns, holds nothing back and
  says nothing about the writer. A new page that shows members' or outsiders' words needs it too.
- An email with a code says the one address to type it at, and a new-device one the rough device that asked. `/is-it-wcf` (`src/pages/RealWcfPage.tsx`, in every footer) must stay true of our
  emails and of how staff sign in: change it with them. No email asks for a password, a code or a card number, or carries a link that signs in.

## Inviting everyone, and the daily reminder (Seth, Dec 31 2026: "We will send out all invites at the same time", "reminder emails that go out once a day ... until they make the account")
- Several at once (Participants with "Not invited" picked; `src/components/InviteMany.tsx`, `worker/invite-many.ts`, Apex `WCF_AppInvites`): participants without an account or an invitation, 5 in a request, each checked again just before their email. Nobody gets two,
  however often it is pressed or by whom, and nobody is invited at an address the app can't email yet. Nobody invites themselves.
- An invitation's code stays the same for its whole life (`inviteCode` in `member-store.ts`), so an older email still works. Asking for it again gives no more guesses.
- The reminder (`worker/invite-reminders.ts`; off unless `INVITE_REMINDERS` is "1" or a day that has come): one email with a code a day at most, from 10 AM Eastern, 14 in all, then the person is on the staff list to call
  (Seth: "Yes, 14 days, then staff call"; area `toCall`). An account, the button in the email, staff, do not contact, an opt-out or a changed address ends it. A person's own no holds for a later invitation from staff, and
  staff can't undo it. Its page (`/stop-reminders#…`) changes nothing until the button is pressed, and never says whose it is.
- Its words are Seth's yes of Dec 31 2026: a change to them, to how often it goes or to the 14 needs a new one. Never an agent tool. The log gets whose record and the step.

## My steps (Seth, Dec 23 2026)
- One order: what's coming up (a graduate's page opens with the finish, `Finish.tsx`; a dog handler's doesn't), practice for a dog handler (`QuickPractice.tsx`), one To do list, then where they are. Anything a member has to do is
  a line in `src/lib/steps.ts`, soonest first, never a block of its own. If a read fails the list says so, never "nothing to do".
- Someone with no class yet (Seth, Dec 31 2026: "the resiliency tabs display properly for someone who is not yet a part of a cohort"): their account is the invitation to the intake, so it is on To do as soon as it can be
  filled in (`WCF_MemberApi.intakeOpen`), also before anyone sends it. It has one name everywhere, "Intake check-in". A page that needs a class says when it opens, never that it can't be shown
  (`none` from `useMemberRead`). Look at a change to these pages as `/api/member/sample/new` as well.
- "Email me my link" (`POST /api/member/makeup-link`, Apex `WCF_MemberMakeupLink`) sends a member's own open make-up email again. The link is
  never in the app or its answers; the route takes the week only.

## Dog handler pages (Seth, Dec 23 2026)
- It is the Training log, never "practice", in words people read (Seth, Dec 28 2026: "It's not practice, it's training"); code, addresses and Salesforce names still say practice.
  The menu line with the modules is "Training lessons", so the two are told apart. On My steps the dog buttons are one short row each (`.today-dog .dog-btn`); My dog keeps the big ones.
- Training log: today unless they press Change, recent skills first (`src/member/SkillPills.tsx` on My steps), three sessions shown. Every practice needs the start time, the place
  and a note about how the dog did (Seth, Dec 28 2026; `missingProblem` in `src/lib/practice.ts`, and the Worker refuses one without them). Picking a skill shows the last notes from working on it (`src/member/PracticeNotes.tsx`).
- Where they trained and the weather there (Seth and A.J., Dec 28 2026; `worker/training-weather.ts`, `src/member/PracticeWhere.tsx`, Apex `WCF_PracticePlace`): part of every practice, from the
  browser's location or a typed address or ZIP code. The weather is the nearest National Weather Service station's own reading, sealed until the save: never typed, changed or guessed, and a
  missing one says why. Those services never learn who asked. The training history (`worker/training-history-pdf.ts`) is a PDF for the days the handler picks, for a court or a department: it says who
  wrote each part, when it was logged and what is left out, and never that it will be accepted. Suggesting places to train isn't wanted.
- Commands on the Training log (Seth, Dec 23 2026: "the text of every command should be hyperlinked to its lesson"): each has a box for "practiced", its
  name (`/member/practice/<command>`, `src/member/CommandPage.tsx`) and a slider for how often the dog does it when asked. 100 ticks Proficient. The
  slider saves by itself, apart from any session. It is the handler's word, never a trainer's sign-off, and staff pages say so. A command without a
  lesson says so: never fill one in. Lessons are in Salesforce only and show once WCF ticks Show to Handlers.
- A command's page opens with what it means, the module part about it and a YouTube video (Seth, Dec 23 2026; working dogs first, then Malinois and
  Shepherds). The app always says WCF didn't make the video. A.J. approves each pair (`About_Approved__c`); before that they show only where
  `handlersMayLook`, marked as a draft. The texts are in Salesforce only, never a training method nobody at WCF wrote.
- My dog: three choices, one form open at a time, the file asked for first. A due record's button opens the record form with the same kind and "What's due":
  a reminder ends only when both match. `#train-h`, `#receipt-h`, `#record-h` and `#record-h-2` (the second one due) open a form.
- Report for your taxes on My dog (Seth and A.J., Dec 24 2026; `worker/expense-pdf.ts`): the handler's own receipts for a year or a quarter as a PDF, made when
  asked and never kept. It never says a cost can be deducted, and no report is made if a receipt would be missing. Check its IRS wording each January.
- Training: tabs Modules and 3D dog (only where drafts may be seen; the 3D dog has no menu line). `src/lib/training-next.ts` says what's next.
- A module is one path (Seth, Dec 23 2026: "You should have to go through the slides supplemented with the module written portion, but focused
  on the slides, and then you get to the quizzes at the end"): it opens on the slides, one at a time in order, the written part under each. The
  quiz opens after the last slide and Sign after passing. Once a quiz was sent, every slide and the next try are open. How many slides were
  seen stays in that browser (`src/member/slides-kept.ts`; the notices say so), so it is a guide, not proof: the quiz is what checks.
- A dog has one photo (Seth, Dec 23 2026: "The dogs should have pictures too"; `worker/dog-photo.ts`, `src/components/DogPhoto.tsx`, Apex `WCF_DogPhoto`): a
  Salesforce File on the Dog, not R2. Its handler changes it on My dog; staff who look after handlers' uploads do on Handler training logs, by a sealed ref. It
  stays with the dog, so it must never show a person.
- A handler can rename a dog placed with them (Seth, Dec 30 2026; `src/member/DogName.tsx` on My dog). It is the dog's one record, so the name changes everywhere;
  Salesforce keeps each earlier name (`Earlier_Names__c`), which only staff see, on the dog's page. The log never gets a name.
- One-on-one sessions (Seth, Dec 24 2026; `/member/one-on-one`, `/training/one-on-one`, `worker/training-sessions.ts`, `training-sessions-staff.ts`, Apex
  `WCF_MemberTrainingSessions`, `WCF_AppTrainingSessions`): a handler asks for a Zoom session about their dog; whoever holds Handler training sets the time, pastes
  a link that joins (never one that starts it as host) and shares notes for that dog. The shared lessons stay general; what is particular to one dog goes here. The
  handler never sees the trainer's name or own notes, or that a draft exists. Emails say only a meeting with WCF, or something new. No payment, no export, never
  an agent tool. The audit log gets the step and session only.
- Heats, labs and travel (Seth and A.J., Dec 24 2026): the handler's "Health and travel" (`/member/dog-health`, `worker/dog-health.ts`, Apex `WCF_MemberDogHealth`) has no
  menu line: My dog links to it. Files still go in through My dog's record form. Staff: `/service-dog/dogs` (`worker/dogs.ts`, Apex `WCF_AppDogs`), with a heat calendar and a
  page for each dog with its family. The expected date is worked out only in `src/lib/dog-health.ts`, shown 2 and 3 weeks either side, always called an estimate. The
  app never says what a lab result means (see "Blood work" below for ranges). A dog's parents are its litter's, so changing
  them changes the whole litter. Someone who has a dog later sees the days of its heats only. A handler can change or take off a heat they marked at any time (Seth, Dec 24 2026), and a changed one goes back to staff to look at. Staff can take off any heat. Never an agent tool. The log gets the step and record, never a sign, note or result.
- Training record on a dog's staff page (Seth, Dec 28 2026: "we should be able to see each dog's training record"; `src/components/DogTraining.tsx`, `worker/dog-training.ts`): every evaluation whatever
  the result, its training, commands, handlers' modules and the training log, whoever had the dog. Read only. A part someone's role doesn't open says so, never "none". Scores, summaries and evaluators stay in Salesforce.
- Family tree (Seth, Dec 28 2026: "so we can track the relation of all dogs in our program"; a tab on Dogs, `src/lib/dog-family.ts`, `src/components/FamilyTrees.tsx`): every family drawn from
  the litters, and how any two dogs are related. It goes only by recorded parents and says so. Never which dogs to breed. Staff only; parents are changed on a dog's page.
- Dog DNA (Seth and A.J., Dec 28 2026; `src/lib/dog-dna.ts`, `WCF_Dog_DNA__c`): one report for each dog, typed by staff on the dog's page, next to its parents' in the family tree. The handler
  sees the breeds, health markers and inbreeding number, never the report number or what it says about the parents. Never say what a marker means or which dogs to breed. No national
  or outside DNA list, and no access for other agencies: parked. The log gets the dog only.
- Dog food (same call; `/member/dog-food` from My dog, a tab on the staff Dogs page; `src/lib/dog-food.ts`, `worker/dog-food.ts`): off for handlers unless `DOG_FOOD` is "1", and not in Production before a
  vet reads it. Every line has a public source listed on the page. Never a brand to buy, an amount for one dog, or a dose. A barcode is read on the device; only its number goes to Open
  Pet Food Facts, from the Worker, never who asked. Anyone can edit that list, so the page says to go by the bag. Nothing looked up is kept.
- WCF's nutrition and feeding handbook (Seth, Dec 30 2026: "Get this on the live app.", "It's approved."; `src/components/DogHandbook.tsx`, `worker/dog-handbook.ts`, Apex `WCF_DogHandbook`): on Dog food for handlers and a
  tab on the staff Dogs page, with the PDF and the Excel tracker to download. It has no switch: it shows once its text is in that org. Unlike the food guide it names brands and amounts, because WCF wrote and approved it. Its
  words and numbers are WCF's: in Salesforce only, never in this repo (the sample is about a hike), and changed only when WCF sends a new version. Never add a line of our own, and never say a vet approved it: nobody told us
  so. Where it is loaded, the food guide leaves out its own ages (`ages`), because the two differ on how many meals. Never an agent tool.
- Feeding tracker (Seth, Dec 30 2026, WCF's tracker workbook; `/member/dog-feeding` from My dog and Dog food, `/service-dog/dogs/<id>/feeding` for staff; `src/lib/feeding.ts`, `worker/feeding.ts`, `src/components/feeding/`,
  Apex `WCF_DogFeeding`): a plan, a daily log, how it went over 7, 30 or 90 days, and cost and supply for each dog. The sums and limits are the workbook's and `test/feeding.test.ts` holds them against its numbers: change them only when WCF
  sends a new one. WCF's second workbook (Seth, Dec 31 2026) is stricter and wins: an amount is held back, never shown with a warning, for a newborn, for a nursing dog without a vet's own number, until someone says what else is
  fed, for raw food, and for a food whose label isn't complete for that life stage. From 10% extras on the amount shows, with what the handbook says about extras. Rewards out of the main food come off the meals. A blank stays blank and is never counted as zero, and a day keeps the target it was logged under. It is what someone typed, never a prescription. The app fills in one number: the energy factor WCF's handbook gives for the life stage and, for an adult, spayed or neutered, not, or gains weight easily (Seth, Dec 31 2026, on a card: "Yes, fill it in"; `handbookFactor`). It says where the number came from, and the person can type another. The handbook has none for weaning or for how much a dog works, so neither has the app. Never fill in any other number, name a brand or suggest a change.
  A handler keeps their own and the next handler never sees it. Staff read it all but what they pay (`FEEDING_READ_BY` and the privacy notice say so: change them together) and keep WCF's own for a dog in its care.
  A day worth a look alerts nobody. Never an agent tool. The one file is the dog's record as a PDF for a vet, for whoever keeps the tracker: never prices or a staff name. The log gets the step and the record: never a food, a number or a note.
- Nobody at WCF reviews, approves or answers a handler's feeding plan (Seth, Dec 31 2026, on a card: "No WCF review"): don't add that back without Seth. Nor does the app ask them to confirm a plan with a vet (Seth, same day: "We will just auto-calculate. Also drop the verbiage, asking them to confirm with a veterinarian. This has been reviewed and is the official position of WCF."): no vet's date, no "estimate", no "your vet's word comes first". Kept: calling a vet for a sick dog or a newborn that isn't nursing, and a nursing dog's number from a vet, because WCF's handbook has no formula for one (Seth, on a card). The handbook's own text and PDF stay as written (Seth, on a card). Staff only
  read it. A plan put right keeps what it said before ("Changes to this plan"). "Feeding plans" on Dogs lists what needs a look first; nothing logged is a reason to say hello, never a sign of how someone is.
- Food library (same workbook; Dogs > Food library, `src/lib/dog-foods.ts`, `worker/dog-foods.ts`, Apex `WCF_DogFoods`, `WCF_Dog_Food__c`): what each food's own label says, typed by staff. Handlers pick approved ones; being on the list is never a
  recommendation, and the app says so. A plan copies the numbers with the label's version, so a changed label never changes a plan. Recalled or On hold takes the amount off every plan that names the food. Nothing is deleted, only
  Retired. A real brand never goes in this repo (the samples are invented).
- Red here is only a main button, where you are, or late. Totals, week bars and done ticks are grey or black.

## Documents (Seth, Dec 31 2026: "Add and edit documents from the back office side for dogs and other programs", "Sync docs in salesforce for dogs")
- On a dog's staff page (`src/components/DogDocuments.tsx`) and `/documents` (`src/pages/DocumentsPage.tsx`: every dog, Resiliency, Service dog, Community relations; `src/lib/documents.ts`, `worker/documents.ts`,
  Apex `WCF_AppDocuments`, `WCF_Document__c`). A document is a Salesforce File and there is no other copy: what is on a dog in the app is what is under Files on that dog in Salesforce, so adding, renaming, replacing
  or taking off in either place is the same in both. Never keep a copy, or a job that syncs one. `WCF_Document__c` holds only what a File has no room for: what kind, its dates, a note, who took it off.
- `WCF_AppDocuments` alone decides who: a dog's are for whoever sees what handlers send, a program's for its track and leadership. A file added in the app hangs on the dog and on its own `WCF_Document__c`, so it follows the dog's access in Salesforce.
- Taking one off keeps the file and it can be put back; a newer version keeps the earlier ones. The app never deletes a file: that is done in Salesforce. Editing the words inside a file is done in Word or Excel, then added as a newer version.
- What handlers send stays apart, in its own lists on the dog's page. A dog's photo and handlers' receipts are never listed. A file on a shot, a vet visit, an evaluation or a training record shows on the dog's page and is changed on that record.
  "Shots and vet visits on record" is read only: they are typed in Salesforce.
- A paper about one person belongs on that person's record, never here, and the page says so. A file is known by its first bytes; one with macros is refused, and where a photo was taken is left out.
- Handlers and members never get this list. Never an agent tool. The audit log gets the step and the document: never its name, kind or note.

## Emergency patch (Seth and A.J., Dec 24 2026)
- `/member/dog-emergency` (`worker/dog-tag.ts`, `src/member/DogTagPage.tsx`, Apex `WCF_MemberDogTag`), reached from My dog: a page for each dog that opens at `/tag#<code>` when someone
  scans the vest patch (`src/tag/TagPage.tsx`, no sign-in). Off unless `DOG_EMERGENCY` is "1". Rules both share: `src/lib/dog-tag.ts`.
- Anyone can read that page, so nothing is ticked for the handler, and `WCF_MemberDogTag.shown` alone decides what leaves. Never an address, program or insurance.
  The handler's full name and own health are parts they tick (Seth, Dec 24 2026: "definitely include things such as blood type"), each disability with its own
  questions (`src/lib/about-you.ts`), and need the words that say so (`OWN_TERMS`). WCF writes no medical advice there. Staff never see it in the app. The preview uses the same card (`TagCard.tsx`). New words in `TAG_TERMS` need a new version.
- A code never made, one that ended, a page that is down and a dog no longer placed all give the same answer. Taking a page down never waits. "I lost the patch" ends that code for good.
- The code is after the # and in request bodies only: never in a log, a server address or the audit log. Openings are counted, never who or where.
- The training record PDF lists plain passes only: never another result, a note, a score, an incident or a staff name, and it says so. The practice numbers are the handler's word.
- The service dog card names nobody, says it isn't proof, and follows ada.gov (read Dec 24 2026): check there before changing its words. Never an agent tool.

## Volunteer and donor accounts (Seth, Dec 23 2026)
- "a volunteer and donor user experience that isn't necessarily resiliency program focused"; people in a program volunteer, give and
  see events from the same account. Anyone can create an account "after an emailed code" (`/signup`, `worker/signup.ts`, Apex
  `WCF_MemberSignup`). Off unless `SUPPORTER_SIGNUP` is "1"; with real email on it also needs Turnstile. Every address gets the same answer.
- The code proves an address, not a person: people share one. An account opens a new Contact, or the only Contact with that address and
  name that is in no program. An invited address opens the invited Contact only if the name typed is theirs. Anything else waits under
  Participants > Accounts to approve, and the page says only that WCF will finish it. "Any admin in the web app should be able to
  approve a donor account" (Seth, Dec 23 2026): every staff member sees these and can approve one, whatever their track.
- "In a program" is decided by `WCF_MemberEvents.inProgram` (`/api/member/me`). Supporters never see or reach program, class, dog or health
  content: a page is `programOnly` in `MEMBER_MENU`, and a route that would answer someone with no records takes the `programOnly` middleware.
- Events in the app (`worker/member-events.ts`; staff `/app-events`, `worker/app-events.ts`, Apex `WCF_AppPromote`, permission set
  `WCF_Website_Events`) are Salesforce campaigns. `App_Listing__c` decides: Show, Featured, Hidden or Private. A Private event never appears
  in the app or on `/app-events`: an invite-only event must be Private, and is never named in this repo.
- An event has its own page (`/member/events/<its day>`) with only what staff filled in on `/app-events`: cost, street address, who it's for,
  what to bring, good to know. Never fill a gap with a guess. One look for all of it: `src/components/events/EventFace.tsx`, which staff
  also see as a preview. Without a picture the day is the picture, in WCF's black or red by the kind of event (Seth, Dec 23 2026: "more pop").
- Members see only their own sign-ups, skills and hours: never who else is going or how many. The audit log never gets the event, its text or the skills.
- Giving happens on WCF's donation page, never in the app.
- Volunteering needs an agreement to WCF's volunteer policies and waiver, saved on the person's record ("Yes, we should save it to their
  record"): a `WCF_Volunteer_Agreement__c` with the day, version and words, never edited. The words and version are `VOLUNTEER_TERMS`
  (`src/lib/member-events.ts`), never the browser's: when WCF changes the policies page, change the version and everyone is asked again.
  Check-in marks someone with none saved "No agreement yet" and counts them (Seth, Dec 27 2026); it is a reminder, and never stops a check-in.
- Hours outside an event (`worker/hours.ts`, `hours-link.ts`, `hours-staff.ts`, `hours-pdf.ts`, Apex `WCF_VolunteerHours`, `WCF_MemberHours`, `WCF_AppHours`; Seth
  and A.J., Dec 23 2026): a volunteer logs them in the app or from their own link; only super admins and community relations approve, change,
  leave out or add them, never their own. On `/volunteers`, "To approve" is its own tab, and staff find a volunteer
  once for everything they do for them (`src/components/volunteers/OneVolunteer.tsx`). Nothing counts or reaches a certificate before that. The volunteer is told only that hours weren't
  counted, never why or by whom. The link (`/hours#…`, 90 days) opens those hours and nothing else, and never signs anyone in; its token
  stays after the # and in request bodies. The log gets whose record and the step only. Never an agent tool. Its emails never go to someone who opted out of
  email, is marked do not contact or has died: staff read "They asked not to be emailed" and can copy the link (Seth, Dec 27 2026).
- Signing for hours (Seth, Dec 24 2026: "anyone who has access to the community relations permission set can log, sign for, and approve"): whoever approves
  or adds hours signs by typed name (`Signature.tsx`), and "Sign for these hours" covers approved hours with no signature, such as an event's. A person's own
  sign-in fills in their name; the community relations track shares one sign-in, so it starts empty (`WCF_AppHours.signer`). The certificate shows who
  signed and for how many hours, never unsigned ones as signed. Salesforce keeps the account too. A signature is never replaced. The pages a volunteer sees never get the name, nor does the log.
- Event sign-ups, staff side (`/event-signups`, `worker/event-signups.ts`, Apex `WCF_AppEventSignups`, permission set `WCF_Volunteer_Staff`):
  who signed up for which events, and notes on how each person did and what to ask them first for (`WCF_Event_Note__c`). "Who should
  I ask?" has one place, the People list `/volunteers` opens on (`src/components/volunteers/PeopleList.tsx`, `WCF_AppEvents` people). A Private
  event never shows. Nobody sees or writes notes about themselves; the person never sees one in the app. A note is taken off, never
  deleted. No email or phone in the answers, no export, never an agent tool. The audit log gets whose record, never the rating, kinds or words.

- Outreach volunteers (Seth, Dec 31 2026: "high-level volunteers with their own account where they can record outreach and task completion without Salesforce"; `/member/outreach`, `worker/member-outreach.ts`,
  `src/member/OutreachPage.tsx`; staff `/volunteers?tab=outreach`, `worker/outreach-volunteers.ts`; rules `WCF_OutreachVolunteers`, `src/lib/volunteer-outreach.ts`): super admins and community relations name a volunteer, give
  tasks, read what they record and mark what they asked WCF to follow up on, never on their own record. The page and its menu line are there only while someone is named (`outreach` in `/api/member/me`), and after they agreed to the
  volunteer policies. No switch: with nobody named, nobody has it. No emails, no agent tool, no export. The log gets whose record and the step.
- Staff can hand them a website, partner or volunteer inquiry (Seth, same day, chose "Also inquiries staff hand to them"): the volunteer sees that person's name, phone, email and message until it is done, given back or taken back, asked
  of Salesforce each time. Never anyone WCF has in a program, never another kind of follow-up: `WCF_OutreachVolunteers.staysWithStaff` decides, and staff read only "This one stays with staff", never why. The follow-up stays open for staff,
  and what the volunteer did is a line in its history. Staff read the person's words in the hand-over form before they press the button, because they may hold something private; the form's tick for a veteran or first responder is
  left out of what the volunteer reads (`WCF_OutreachVolunteers.words`). In `/work` what they asked for is area `volunteerOutreach`: the volunteer's name only, never whom they met.

- Everyday events stay simple (Seth, Dec 23 2026): an event has Sign-ups, Check-in, and Costs and results (`/events/<id>/door`, `/costs`,
  `worker/event-plan.ts`, Apex `WCF_AppEventPlan`). Plans and tables are only for an event inside a large one; Salesforce refuses them elsewhere (`not_large`).
- Large events (`/large-events`, `worker/large-event.ts`, Apex `WCF_AppLargeEvent`; Seth, Dec 23 2026: "our annual gala, where we manage a full
  weekend of events"): several events under one plan, with who does what, who to call, tables for each event, and costs, receipts, pictures and
  results for all of it. Each event keeps its own sign-ups, tables and costs; a row for the whole hangs on the large event.
- The checklist on a large event (`/large-events/<id>/checklist`, `/summary` to print; A.J. and Seth, Dec 28 2026; `worker/event-checklist.ts`, `src/lib/event-checklist.ts`, Apex `WCF_AppEventChecklist`): each item
  with an owner, a day and what shows it's done, a go or no-go at each gate, open questions and a scorecard. The items are WCF's internal template: only in Salesforce (static resource
  `WCF_EventChecklist`), never in this repo (the samples are invented). Verified needs words that show it. No go over something blocked, and only a hold over a safety or legal item. It records a
  decision a person made and approves nothing. The log gets the kind of thing changed only. Everyday events have no checklist.
- All of these: permission set `WCF_Volunteer_Staff`. A Private event never shows. What came in is totals only, for the Development or Spending role, by
  `WCF_Giving`; nothing goes to QuickBooks. Never an agent tool. The audit log gets the event and which part changed: never names, words or amounts.
- A guest's card (`/api/member/table`, `worker/member-table.ts`, Apex `WCF_MemberTable`): the others at a table see someone's card only when
  that person said yes, and their photo is part of it: no separate yes (Seth, Dec 27 2026). A yes is for one event, and new words from staff need a new one. A no given in the app
  can't be changed by staff. Never say how many are at a table, or that someone chose not to share.
- A new event can go on the website in the same step, from the App events form. Until go-live that is the private test list.

## Donor pages (Seth, Dec 23 2026: "where the funds go and how we use them", "sponsor specific dogs or events or things")
- Donors: `/member/impact` and `/member/sponsor` (`worker/member-donor.ts`, Apex `WCF_MemberDonorPages`). Staff: `/donor-pages`
  (`worker/donor-pages.ts`, Apex `WCF_AppDonorPages`), super admins and the Donor pages role (`WCF_Donor_Pages`): they approve the
  figures, not any admin (Seth, Dec 23 2026). Rules both share: `WCF_DonorPages`. `/finance/use` adds the same two lists up, read only.
- Money figures are typed by staff from a final source (WCF's filed Form 990) and reach donors only once published with a note of who
  approved them. Never a sample or worked-out figure, never an amount for one program unless the accountant split it (QuickBooks isn't
  split by program), never "every dollar" or "100%". Published figures are taken down before they are changed.
- A dog can be sponsored only while nobody is matched with it: after that a gift would be for that person. Donors are told only that it
  closed, never why, and never anything about who a dog goes to. A Private event is never offered.
- Photos and videos of what gifts pay for (A.J. and Seth, Dec 23 2026; `worker/donor-media.ts`, `WCF_Sponsor_Media__c`) sit under each
  listing. Videos are MP4 or MOV up to 100 MB; the browser blanks where they were taken (`src/lib/mp4.ts`) and the Worker refuses one that still says.
  Never a person WCF serves, a child, or whoever a dog may go to. A program can be sponsored too: its figure is gifts given, never what it spent.
- A donor sees their own monthly gifts and what each goes to, on Home and Sponsor. Without a code it "goes where WCF needs it".
- Photos for sponsors (`/sponsor-share`, `src/lib/sponsor-caption.ts`): photos and a fill-in caption for a sponsor's marketing. All in the
  browser: nothing is saved, sent or given to an AI service. No claims about the sponsor, no guessed social media names.
- What a gift pays for, what happens if plans change, and which dog or event it is are locked once someone gives.
- A donor sees their own gifts and the total. Never who else gave, or how many did. Staff see totals only too.
- Paying stays on WCF's donation form: the app adds only the listing's code (`SPONSOR_FORM_DOG`, `SPONSOR_FORM_OTHER`; blank = an email
  button instead). `WCF_Donation__c.Sponsor_Code__c` carries it back.
- Never an agent tool. The audit log gets which report, listing or photo and what was done: never the words, captions or amounts.

## Member community rules (Seth, Dec 20 2026: the community moves here from Mighty Networks)
- The staff page (`/member-community`) has two rows of tabs, Posts and Setup, one block to a tab (Seth, Dec 28 2026; `FORUM_TABS` in `src/lib/router.ts`): a new block is a new tab. A tab's
  count is what needs a moderator. The tabs not open stay on the page, hidden, so nothing half-written is lost.
- Called "forum" in code (`worker/forum.ts`, `forum-staff.ts`, Apex `WCF_Forum`, `WCF_MemberForum`, `WCF_AppForum`); members read
  "Community", staff read "Member community". Off unless `MEMBER_COMMUNITY` is "1", and then still closed until a super
  admin opens it in its settings. Posts live in Salesforce (`WCF_Community_Post__c`), never D1.
- A space is a list the member is already on: their class, graduates once they finish, and groups a graduate joined. Salesforce decides the spaces
  from the session's Contact every time; the browser gets sealed refs, never an Id. Names as everywhere else: first name
  and last initial. A writer who is no longer on the list stops showing, and so does one whose record was deleted: a post is WCF's only when
  staff wrote it as WCF (Seth, Dec 27 2026). On the No names board both stay.
- Who moderates and how a worrying post is handled were open with A.J. when this was built: both are settings, not code.
  Moderators are whoever holds `WCF_Community_Moderator` (never a name here); nobody can post while no one holds it. The
  switches (read every post first, hold watch-phrase posts, support note, reports before a post waits) and the watch
  phrases live in `WCF_Community_Setting__c` and only a super admin changes them.
- Posts, replies, photos and No names posts go up at once (Seth, Dec 28 2026: "Every post should not be read first. They should just go up."). One that matches a
  watch phrase goes up too and is on the moderators' list and `/work` until one of them decides on it; its writer still sees the crisis lines. Holding is a setting, off unless WCF turns it on.
- Watch phrases only put a post in front of a moderator sooner. They never decide anything about a person, never create a
  follow-up, and never replace reading the posts (A.J., Dec 21 2026). The starter list (`WCF_Forum.STARTER_PHRASES`) is a draft for A.J. to
  review; sample data uses a made-up phrase.
- Posts work like Reddit's (Seth, Dec 24 2026: "a subject and then can open the post and see the full text and replies underneath, and you can further
  reply"): every new post has a subject, on the No names board and from WCF too, and opens on its own page (`/member/community/post/<ref>`,
  `src/member/ForumPost.tsx`). Any reply can be answered (`Reply_To__c`; `Parent__c` stays the post that started it). A list carries no reply's words, only how many
  there are. A reply that goes keeps an empty place while an answer to it shows. No votes, scores or ranking by them.
- Topics, groups, photos, private messages and reply notices (Seth, Dec 23 2026: "different topics and groups"): each is off until a super
  admin switches it on. A topic is a label on a Graduates post; a group is joined and left freely, and only moderators add or close either.
  Members see how many are in a group, never who. One photo a post: a Salesforce File, not R2, held for a moderator unless the setting says not to.
- Posting without a name (Seth, Dec 24 2026: "an anonymous submission board ... The back office should still be able to see who posts"): the "No names" space
  (`board` in code), for everyone in a class and every graduate, off until a super admin switches it on. Other members get the words and the day: never a name, photo,
  time, topic, workout or any handle to the writer. Blocking someone, or a writer leaving, changes nothing there: a post that went away would say whose it was.
  Moderators see these posts without the name; "Show who wrote it" gets it for one post, and each look is logged (the post, never the name). That WCF
  staff can see it is in the member terms and privacy notice (Seth, Dec 24 2026). Never call it anonymous, or say WCF can't see who wrote.
- Private messages (`/member/messages`, `worker/messages.ts`, Apex `WCF_MemberMessages`): two people in one class, or two graduates (Seth, Dec 24 2026: "Classmates too"), never volunteers or donors; both have to agree to
  `MESSAGE_TERMS` (`src/lib/messages.ts`; new words = a new version = asked again). One message until the other person answers. Nobody
  is told they were blocked. WCF reads a message only when someone in it reports it: that one and the five before it. Members
  are told so before they write. A watch phrase in a message only shows the writer the crisis lines; no moderator is told.
- "New for you" and its email (`worker/forum-news.ts`, hourly, 9 AM to 8 PM Eastern) never say who wrote or what: one email until they look.
- Member copy never says the community is watched or when anyone will read or answer; a waiting post says only that it is
  waiting. A member is never told why a post was held or taken down, or who reported what. WCF's posts read "Warriors
  Choice Foundation", never a staff name.
- A Google Chat notice (Seth, Dec 29 2026: "Let's add the Google Chat alert"; `worker/chat.ts`, `WCF_ChatAlerts.community`) goes to the safety space, and pings it, when a post matches a watch phrase or is
  reported, or a private message is reported: how many of each and a link, once for each. Never the words, the phrase, the reason, the space or who. It doesn't change what members are told: nobody watches the community.
  On a sandbox every notice, high-risk results and call requests too, says "Test site:" and pings nobody, because it lands in the same real space. This one also leaves out what was waiting at its first look.
- A moderator never decides on a post they wrote as a participant. Agents never get community posts. The audit log gets
  post, reply, report, show, hide and its picked reason: never the words, the watch phrases or who wrote to whom. It keeps who sent a report (Seth, Dec 27 2026:
  "let's keep it, but only visible to the appropriate staff"): Systems leaves that off unless the person looking is a community moderator.

- "Alumni" is what members and staff read for people who finished (A.J. and Seth, Dec 24 2026); the code, the routes to the Worker and Salesforce still say graduates.
- Open to contact (Seth and A.J., Dec 24 2026; `src/lib/contacts.ts`, `src/member/OpenContacts.tsx`, Apex `WCF_ForumContacts`): coaches and alumni who chose it, on Alumni and in Community. Starts off;
  nobody is listed by finishing or by being named a coach, and staff never switch it on for someone. Moderators name coaches. A private message is the only way to reach
  them. What they help with is ticked, never typed. Off means nobody new can write; talks already begun go on until someone blocks.
- "From WCF" (news, a dog or a person for the month, what someone earned) and "The standard" (how a dog should do each thing; Seth and A.J., Dec 24 2026): WCF writes, nobody else posts or replies
  (`worker/forum-staff.ts`, `forum-video.ts`, `src/components/WcfPostForm.tsx`, Apex `WCF_ForumFeatures`). Members see them once something is there. Never fill The standard with a method nobody at WCF wrote.
- A post about a person shows to that person first, whole, and to nobody else before their own yes (`answer`; under To do as well). They can take it back at any time; a moderator can't show
  it without a yes, and nobody writes one about themselves. Staff decide who earned something: never counted from a workout log, no trips. The log never gets who a post is about.
- "Health studies" (Seth, Dec 28 2026: "Send the live feed to members"; `worker/health-studies.ts`, `src/lib/health-studies.ts`, `src/member/HealthStudies.tsx`): a tab on Community with PubMed's newest
  studies on four fixed subjects. Off unless `HEALTH_STUDIES` is "1". Nobody at WCF reads them first and the page says so: never take that line or the disclaimer away while it is true. Titles, journal, day, sort
  of study and PubMed's link only: never an abstract, a summary, a dose, a seller or a WCF opinion. A sort of study is shown only when PubMed or the title says it. Titles naming suicide or self-harm are left out.
  People in a program only. Kept in memory for an hour, nowhere else, and nobody records who looked. Never an agent tool. PubMed's terms stay linked. A peptide calculator is not part of this.
- Their videos are MP4 or MOV in R2 by the same rules as a sponsorship's, saved in the same step as the post, and Salesforce is asked again each time one plays.

## Fitness page (Seth and A.J., Dec 23 2026: built in instead of connecting Fitbit or similar)
- Members: `/member/fitness` (`worker/fitness.ts`, Apex `WCF_MemberFitness`), for everyone with an account (Seth, Dec 24 2026; the community stays for classes and graduates). Off unless `MEMBER_FITNESS` is "1".
  Staff: `/fitness` (`worker/fitness-staff.ts`, Apex `WCF_AppFitness`). Rules both share: `WCF_Fitness`, `src/lib/fitness.ts`.
- A log is the member's own. "The member can choose to share": sharing starts off, the words they agree to are `SHARE_TERMS` (new words = a
  new version = staff see nobody who agreed to the old ones), and off takes it away at once. Then the Shared workout logs role
  (`WCF_Fitness_Viewer`) sees days and minutes a week from that day on: never a note, the kind of workout or how hard it felt, never their own.
  They get that tab first (Seth, Dec 23 2026).
- Any admin writes the workouts, challenges and recipes; nothing shows until an admin shows it. A challenge's goal and dates are locked once someone joins.
- Members see only their own progress: never who else joined, or how many. No calories, weight, streaks or rankings, except the leaderboard below.
- Lifting programs (Seth, Dec 23 2026: "a weekly warrior lifting program", with links in the tables to record "reps and weight", "explanations and a
  YouTube video"): `/member/fitness/programs/<name>/<week>/<day>/<line>`, `src/lib/lifting.ts`, `src/member/LiftingPage.tsx`. A program's tables are lines
  of text staff type (`PLAN_HELP`), and an exercise in them opens the exercise page with that name or one of its other names. Reps and weight are the
  member's only: never shown to staff, even when the log is shared. A video loads from YouTube only once someone presses play, and the notices say so.
  Programs staff bring stay in Salesforce, never in this repo; the ones in `worker/lifting-starter.ts` were written for it.
- Targets (Seth, Dec 24 2026: "auto-filled so people can see what weight they could be or should be targeting"; `src/lib/lift-targets.ts`): the gray weight on a program's line comes only from
  what that member lifted earlier in that program and what the program says: its percentages, or a step with "every rep" and "add 5 pounds". Never a guessed first weight, never one for a
  test of someone's best. Gray is never saved by itself: they type it, fill it in, or say yes when a set has reps and no weight.
- "Your weeks" on My log open (Seth, Dec 24 2026; `src/lib/lift-weeks.ts`, `src/member/FitnessWeeks.tsx`): each day's workouts, sets and how each lift changed. Weight there is what they
  lifted, never what they weigh. The member's own page only.
- "email wcf-admin if you want your specific workout uploaded" (Seth, Dec 23 2026): the Programs page says so. The address is the var `WORKOUT_MAIL`, never in this repo.
- WCF's programs and workouts among a member's own (Seth, Dec 25 2026: "click a button to move it to your workouts, and then it's tracked under that tab"): one press adds
  it on suggested weekdays, and My workouts opens on "Your week", each one's days and how far along they are (`src/lib/my-plans.ts`, `src/member/MyPlans.tsx`). Salesforce keeps
  the weekdays only (`WCF_Challenge_Entry__c.Week_Days__c`). A program waits for the member: a day that went by moves to their next day and is never called missed. Staff never see any of it.
- My workouts (Seth, Dec 23 2026: "a workout builder for each person where they can share it with other users or in posts"): `/member/fitness/mine` and
  `/build` (`worker/workouts.ts`, `src/lib/member-workouts.ts`, `src/member/MyWorkoutsPage.tsx`, Apex `WCF_MemberWorkouts`). Nobody else sees one until
  its owner puts it on a community post or a private message, one at a time. Salesforce copies the plan onto it (`Workout__c`): never reps or weight they
  logged, and only the writer's own workout. The rules of that post or message then decide who sees it, and watch phrases, holding, reports and
  moderators cover the workout too. A reader can save a copy as their own. Never a list of everyone's workouts, or a count of who saved one.
- A quiet or lighter log is a reason to say hello, never a sign of how someone is: no follow-up is made from it, and member copy never says WCF watches it.
- Leaderboard (Seth, Dec 24 2026: "a 1 rep max and leaderboard for squat, bench, deadlift, and time to run. Valid proof must be submitted to the
  Warriors Choice team before"): `/member/fitness/leaderboard`, `/fitness?tab=leaderboard` (`worker/leaderboard.ts`, `leaderboard-staff.ts`, `proof-store.ts`, Apex
  `WCF_Leaderboard`, `WCF_MemberLeaderboard`, `WCF_AppLeaderboard`). One leaderboard for everyone with an account, volunteers and donors
  included (Seth, Dec 24 2026: "our leaderboard are visible to everyone"; it replaced one for each class). It never says who is in a program. Someone taken out of
  the program isn't on it and doesn't see it (`WCF_Leaderboard.mayUse`). Whoever sees the name sees the photo (`isOn`). Nothing shows to anyone else until an admin has opened the
  proof and approved it, never their own. Others see first name, last initial, photo, result, day and list. The workout log never feeds it. The proof sits in R2
  until someone decides or the member takes it back. A result sent back carries a picked reason, never who decided.
- It has its own menu line and is the second tab of Fitness (Seth and A.J., Dec 24 2026: it was hard to find). A name opens that person's results page
  (`/member/fitness/leaderboard/<code>`); the code is made for each viewer, never an Id. Showing the video there is the member's own choice, for one result
  at a time, off unless they check it (`Show_Video__c`): then the file stays until they stop, the result comes off or a better one replaces it. Photos
  never show. Staff look for other people and private things before approving one. Videos shown share `SHOWN_VIDEO_BYTES` of the storage.
- Sending a result has its own page (Seth, Dec 31 2026: "Submit leaderboard workouts"; `/member/fitness/leaderboard/send/<event>`): a red button at the top of the Leaderboard opens it, and so do the
  workout cards and exercise pages with an event's name (`eventNamed`) and a log saved under one. Nothing from the log is ever filled in there. Every problem shows beside its box, and no list is picked for
  someone who hasn't picked one. One result waits at a time for each event, so a waiting one stands where the form was.
- Stretch and bands (Seth and A.J., Dec 24 2026; `/member/fitness/stretch`): exercises with an area (`EXERCISE_AREAS`, kept as `Activity__c`) are listed by
  Stretching, Range of motion or Bands. General exercise, never someone's therapy plan or a treatment. The starting set is `worker/stretch-exercises.ts`.
- Not built, only talked about: body scans, a 3D person. Don't add them without Seth. Blood work has its own page (below).
- Staff (Seth, Dec 28 2026: "different tabs for each different exercise and men or women"): what waits is one list for every exercise, never split up. What is up has a tab for each exercise, then Women or Men, best first.
- The events, limits and rules are `LEADER_EVENTS` (`src/lib/leaderboard.ts`); `WCF_Leaderboard` has the same list and a test compares them. Each service's test names
  its source and the day it was checked, and always says it isn't an official score. The workout cards for them are `worker/service-workouts.ts`.
- Never an agent tool, no export. The audit log gets the step only: never what was done, minutes, notes or whose log was looked at.

## Blood work (Seth and A.J., Dec 28 2026: dogs and people, a user side and a back office side)
- Members: `/member/blood-work` (`worker/labs.ts`, Apex `WCF_MemberLabs`), people in a program only, off unless `MEMBER_LABS` is "1". Staff: `/blood-work` (`worker/labs-staff.ts`, Apex `WCF_AppLabs`).
  Dogs: on the dog's record and a tab on Dogs. Shared by both: `src/lib/labs.ts`, `lab-ranges.ts`, `lab-read.ts`, `src/member/LabForm.tsx`, `src/components/LabLines.tsx`, `worker/labs-in.ts`, `WCF_Labs`.
- Seth, Dec 28 2026: a "Named role sees all of it". Whoever holds Blood work (`WCF_Lab_Viewer`) sees every member's results, view only, never their own. There is no sharing switch, so `LAB_READ_BY` stays
  at the top of the member's page and by Save, and the privacy notice says the same: change all of them together. In no track.
- The paper is read on the person's own device (Tesseract, pdf.js) and never sent; they check each row before saving. A row that isn't clear is left out, never guessed. No AI service.
  Tesseract drops decimal points, so each number in a picture is held against the print (`src/lib/number-points.ts`); one that doesn't match is named for the person to type.
- A result is only ever placed against the range on its own paper. A published range (Merck for dogs, ABIM for people) shows only where the paper prints none and the unit is the same, with its
  source, and is never compared with the result. Never say what a result means, suggest a treatment, or make a follow-up from one.
- Nobody's real paper, or a number from one, goes in this repo or in sample data. Never an agent tool, no export. The log gets the step, and whose results staff opened: never a day, test or result.

## Weekly checks, staff side (Seth, Dec 23 2026)
- `/weekly-checks` (`worker/weekly-checks.ts`, Apex `WCF_AppWeeklyChecks`): the Weekly checks role (`WCF_Weekly_Checks_Staff`)
  sees, edits, adds and removes the Resiliency questions, approves or hides a week, and sees participants' scores and answers.
  Any admin without it reads the questions and approves or hides a week, nothing else.
- Course quizzes only: assessment scores stay with the score viewer. Nobody sees their own scores as a participant.
- A change never touches a past try (each try keeps the questions as asked). Removed means switched off, never deleted.
- Never an agent tool, no export. The audit log gets the class, person, question or week: never the words, answers or scores.
- Question text is WCF's course material: in Salesforce only, never in this repo (sample questions are invented).

## Workbook in the lessons (Seth and A.J., Dec 24 2026: notes, questions and reactions right where people learn, gathered for the back office)
- Members: `/member/class/workbook/<week>` and beside each week's slides and dog module (`src/member/Workbook.tsx`, `worker/workbook.ts`, Apex `WCF_MemberWorkbook`).
  Off unless `MEMBER_WORKBOOK` is "1"; people in a program only. Staff: `/workbook` (`worker/workbook-staff.ts`, Apex `WCF_AppWorkbook`). Shared rules: `WCF_Workbook`, `src/lib/workbook.ts`.
- Staff can read all of it, notes too (Seth, Dec 24 2026: "The back office should be able to read private notes"). Members are told once, at the top of the workbook (`READ_BY`), and in
  the privacy notice: never take either away while staff can read notes. No explaining line under a box, and nothing that says WCF can't read something (Seth, same day).
  An entry written while notes were private (`Shared__c` off) stays closed for good, and a save from a page that still promised it is refused.
- Who reads notes (Seth, Dec 24 2026: "super admins, resiliency, program managers / facilitators, and moderators", and "service dogs staff should absolutely have dog lesson notes") is `WCF_AppWorkbook.noteSides` alone: super admins and community moderators, both sides; Class
  planning, the class only; Handler training, the dog lessons only. The privacy notice names them, so change both. Each look at the Notes tab is logged. A prompt's "Show the answers under What they said" only sorts them.
- Staff read the two sides on two pages, "Workbook questions" (the class) and "Handler questions" (`?side=dogs`). The class side is for the Class planning role, the dog side for the Handler training role, any admin keeps the prompts. Nobody sees or answers their own. A member never learns who answered.
- "Questions we get" is staff only: no member route may give it. Staff put questions together by hand and thoughts are counted by the topic tapped: no AI (Seth).
- Prompts are WCF's course material: in Salesforce only, never in this repo (the samples are invented). A prompt never asks someone to report that they need help now, because nobody is watching.
- The class workbook is also a reference guide (Seth, Dec 29 2026: "It should serve as a reference guide for resiliency program completers who can go back and review"): its own menu line for people in a class
  and people who finished, a front page (`/member/class/workbook`: "Find what fits right now", every week, what is for the whole program), what each week teaches, and all of it on one page to print
  (`/all`, with or without their own words; `src/member/WorkbookGuide.tsx`). Someone who finished gets what a week teaches first; in a running class the notes come first.
- What it teaches is `WCF_Workbook_Part__c` (staff tab Reading, any admin; new ones stay hidden until shown) and the Check-in page's short lessons, which stand in their week too: never write one twice. In
  Salesforce only, never in this repo. The text is plain with a few marks (`src/lib/plain-text.ts`): never a link or a tag. A part with "When to use it" is also on the front page, so give one only to a tool someone
  reaches for. Never treatment, advice about a score, or a summary of what someone wrote.
- Each class week is its own tool (Seth and A.J., Dec 29 2026: "the workbook will be pulled up right there"): "Open the Week N workbook" stands beside Join on Zoom, and the page opens with the note box ready.
  Words not saved yet stay in that browser tab for that member only (`src/member/book-drafts.ts`), because a phone drops the page while Zoom is open; the notices say so. Signing out clears them, a quiet sign-out keeps them.
- A class week has three parts (Seth, Dec 30 2026: "rework the workbook so it has the lessons from the week and guided reflections and notes"; `WeekThree` and `LessonCard` in `src/member/Workbook.tsx`): this week's
  lessons, the guided reflections and Your notes, with a row at the top that jumps to each. A lesson folds: its text, the questions WCF placed under it, and one note box. That note is an ordinary note with the lesson
  in its slide (`lessonSlide`), so staff read it like any other. Only Your notes moves: first in a running class, last for someone who finished. `QUESTIONS_UNDER_LESSONS` in `src/lib/workbook.ts` set to false puts
  every question back with the guided reflections. Dog modules keep their one page.
- A question stands under a lesson by `WCF_Workbook_Prompt__c.Lesson__c`: a part's title, or `lesson.<name>` for a Check-in lesson, picked from a list on the Prompts tab and never typed. `WCF_AppWorkbook` refuses any
  other name and takes a part's new title to its questions. Members get only that lesson's key on their own week's page (`lessonKeys` in `worker/workbook-data.ts`). Blank, hidden or gone means the guided reflections,
  and the Prompts tab says which (`placeOf`). Which question goes under which lesson is course material: in Salesforce only, never in this repo.
- The questions come from A.J.'s participant workbook of Dec 29 2026, except Week 4, which follows the slides (Seth: "Let's stick with the slides"). A prompt with `Carry__c` shows the member their own answer again in
  Week 7, where they write their own summary: nothing is written, summed up or suggested for them (Seth, Dec 29 2026, about a written overview with recommendations: "I'm not doing that").
- Service branch cues (`src/member/WeekParts.tsx`, `WCF_Workbook_Cue__c`; staff tab Branch cues, any admin) open on the branch in the member's record, every branch one press away, and Week 7 has the full lists. Which
  one they look at is kept nowhere. The page says they are WCF's own meanings, not official military definitions: never take that away. In Salesforce only, like the prompts.
- Staff read answers by week and by question (`byQuestion`), and `/resiliency/run` links to the week's.
- A watch phrase only shows the writer the crisis lines. Never an agent tool, no export. The audit log gets the step and record: never the words, the lesson or the topic.

## Classes: dates, the next class, notes, time on forms (Seth and A.J., Dec 23 2026)
- `/resiliency/next` (`worker/next-class.ts`, Apex `WCF_AppNextClass`): who is expected, who waits, who missed sessions. `WCF_CohortSeats` alone
  decides who is offered a seat: longest wait first, whose dates fit. Staff may go out of order with a reason. Taking someone out sends no email.
- `WCF_ClassRules` alone says what a missed session is, and who is flagged for review: 2 missed (how many, and in a row or not, is a setting a super admin changes,
  never code), or Week 1 missed and its make-up not finished. Nobody is ever moved or closed by itself (Seth, Dec 29 2026: "this should get flagged and moving them
  should be a manual step"): someone presses Move or Keep (`src/components/MissedSessions.tsx`, on Next class and the class dashboard; a line under Everything waiting for Class
  planning). The Class facilitator track may do both, there only. Keeping someone settles the weeks missed so far (`Misses_Reviewed__c`); another one flags them again.
  Being moved is never worded as a decline, and a member is never told they were flagged.
- `/resiliency/notes` (`worker/class-notes.ts`): how each person did. Staff only: never shown to the person, nobody sees notes about themselves.
- Members pick dates and answer a held place on My class (`worker/class-dates.ts`). They never see a class name, who else waits, or their place in line.
- Time on forms (`worker/form-time.ts`, `/resiliency/time`): seconds and part names only, never an answer, and the member privacy notice says so.
  Nothing worked out for fewer than 5 people. Time is a hint to talk to someone, never a score.
- The role is `WCF_Class_Staff`. Never an agent tool, no export. The audit log gets the step and record: never a note, a reason or a time.

## Running a class (Seth, Dec 23 2026: the instructor "can quickly and easily set up the Zoom, edit their uploaded slides for each week, all that")
- `/resiliency/run` (`worker/run-class.ts`, Apex `WCF_AppRunClass`, the `WCF_Class_Staff` role): tonight's class, its Zoom, the seven weeks and what's left after
  each. `/resiliency/slides?week=N` edits a week's slides, `/resiliency/present` shows them. One set a week, used by every class.
- Only Salesforce calls Zoom. "Set up Zoom" makes the meeting and Zoom emails each person their link: always say so first. The host link lets its holder run
  the meeting: asked for only on a class night, sent straight to Zoom, never logged or kept. A class's dates are changed under Set up a class (below).
- Slides are WCF's course material: in Salesforce only (`WCF_Class_Deck__c`), never in this repo (the samples are about a hike). A save adds a version, never changes one.
- Slides are read in the browser and the file is never uploaded. A PDF keeps its look (`src/lib/pdf-slides.ts`): each page is saved as one picture that is the whole slide (`whole`), its words kept for
  screen readers. A PowerPoint (`src/lib/pptx.ts`) brings only words, notes and one picture a slide. The window shared on Zoom never gets the speaker notes.
- Never an agent tool, nothing for members. The audit log gets the class or week and the step: never the words or the link.
- Class dashboard (Seth and A.J., Dec 28 2026; `/resiliency/people`, `worker/class-people.ts`, Apex `WCF_AppClassPeople`): a line on each person in a class that is planned or running, and a page on
  one: class nights, workbook questions and entries, class notes, and the intake. Read only: answering and notes stay on their own pages. A place in the class (the enrollment) names a person there, never a Contact.
- What the Class facilitator and Resiliency tracks see there (one resiliency account does both jobs, Dec 31 2026; Seth, Dec 28 2026: "That account should see all of those items"), for people in a class that is planned or running only: phone and email, every
  check-in's totals, the intake's answers, and where a high-risk follow-up stands (never its notes; working it and its notices stay with the safety lead and deputy). The score viewer gets the
  totals; Class planning alone gets none of it. Scores and answers load one person at a time on a button, never their own, not printed. No score, answer or high-risk field goes in either track's permission set:
  `WCF_AppClassPeople` alone reads them after its checks. Each look is logged, never what it showed. The staff and member privacy notices say so: change them together.

## Setting up a class (Seth, Dec 31 2026: "Full cohort set up in app")
- `/resiliency/setup`, `/new` and `/<class>` (`src/pages/ClassSetupPage.tsx`, `src/components/class-setup/`, `src/lib/class-setup.ts`, `worker/class-setup.ts`, Apex `WCF_AppClassSetup`, the `WCF_Class_Staff` role): name, seven dates, time,
  teacher, seats, Zoom, class emails and starting it, without opening Salesforce. `WCF_AppClassSetup` holds every rule and works out what is left each time; Zoom still goes through Run a class, and who sits in it through Next class.
- A class is 1 hour, not 90 minutes (Seth, Jan 1 2027): a new one starts at `CLASS_MINUTES`, whatever the last one was, and staff can pick another length.
- Making a class offers no seat and emails nobody. Each step that emails real people or makes a Zoom meeting is its own button, and says who gets what before the last press: keep that true. Saying yes to a seat sends the
  welcome email even while class emails are off.
- "Put everyone in the class" (Seth, same day, for January 4): from 7 days before the first class, the people waiting whose dates fit go in without being asked first, one after another, after the page names them. `WCF_CohortSeats.place` alone
  decides who may, and pressing it again never puts anyone in or emails them twice. The first person after a save to Salesforce took it 17 seconds, so these steps wait a minute and the page asks once more when no answer came (`lostAnswer`). Before that day nobody is placed or offered a seat here (`too_early`, `FIRST_WORD_DAYS` in both places). App invitations are not part of it: they are sent from Participants.
- New dates or a new time with people in the class: Zoom changes at once and everyone is emailed 30 minutes later. The page says so first and can stop that email until it goes out. A night that is over never changes.
- A holiday is named, never skipped by itself: WCF often meets on one all the same (A.J., Dec 29 2026). All seven are on one weekday, because Zoom makes one weekly meeting; after that one night can move.
- A class made in the app starts closed to seats. "Automatic" is the old way, which enrolls people unasked: the app never sets it, and says so where it finds it. A class with emails off never starts by itself, so the page has a button from its first day on.
- The page names only the class emails that really go out. Nobody hears about a class earlier than 7 days before it (Seth, Dec 31 2026: "we are only going to invite everyone 7 days before the first
  meeting"). The notices 7 days before and that morning (`WCF_CohortStartNotices`) show only while their daily job runs in Salesforce (`firstNotices`): scheduling it emails real people, so it needs Seth's yes. The reminder
  goes out at 5 PM on a class day whatever time the class is (`REMINDER_AT`), so one at 5 PM or earlier says it comes too late.
- No class email says a missed Week 1 loses someone their seat, because nobody is moved by itself: it says to reply. The workbook in them is the one in the app, never the old PDF (Seth, Dec 31 2026), and My class offers that PDF only where the app's workbook is off. The welcome
  email is a Salesforce flow (`WCF_Enrollment_Welcome_And_Zoom`), not in this repo; the notices are `WCF_CohortStartNotices`.
- Taken away for good only by whoever made it, while nobody has ever had a place in it. Never an agent tool, no export. The log gets the class and the step: never a name, a teacher or a date.

## Class records (Seth and A.J., Dec 29 2026: "an after class for each session")
- `/resiliency/records` and `/resiliency/record` (`worker/class-records.ts`, `src/lib/class-records.ts`, `src/pages/ClassRecordsPage.tsx`, `ClassRecordPage.tsx`, Apex `WCF_AppClassRecords`): whoever taught a
  class files what happened, by the next weekday: when it started and ended, what was covered, how many came, how it went in one of three colors with its word, and anything out of the ordinary. The Summary
  tab is the whole class on one page, to print.
- Two people check it, one against attendance and one for the whole: Class planning only, never whoever filed or last changed it, and by two sign-ins. A correction needs a reason, keeps what it said before
  and takes both checks off. Checking says the record is right. It never approves a rate, an invoice or a payment.
- Every class night has an ID for the instructor's invoice. A night that was cancelled is not a class that was taught; a week held again has its own ID.
- About the class, never a person in it: counts only, a name of someone in the class is refused, and a safety hand-off is a tick with nothing beside it. It never writes attendance.
- What waits is in `/work` (area `classRecords`), on Run a class and on the class dashboard. Never a rate or an amount here or in this repo. Never an agent tool. The log gets the record and the step only.

## The Zoom class inside the app (Seth, Dec 31 2026: "Zoom will run directly into the web app without leaving")
- Being tried on the dev site: off unless `ZOOM_IN_APP` is "1" with both Zoom keys. Not for real members before a real call has been tried, the member notices describe it and Seth says yes.
- `worker/class-call.ts`, `src/components/ClassCall.tsx`, `public/zoom-room/`: Zoom's own web screen in a frame of ours, beside the workbook or the presenter's slides. Only that frame may talk to Zoom; the app's own
  rules never open up for it. "Join on Zoom" in its own tab always stays.
- The Worker signs for one meeting: a member with their own registration only, on the day of a session; the host only through `WCF_AppRunClass.hostLink`. The secret, a link, a key or a signature is never logged, kept or sent anywhere else.
- Being in the call counts as being here (`BUSY_EVENT`), so nobody is signed out during a class. The crisis lines stay in view: a call never covers them.

## Battle buddies and the Mission Brief (Seth and A.J., Dec 24 2026; Seth: "integrated through all of the modules not just module six")
- Both run in every week of a Resiliency class. Buddies are two classmates (three when the number is odd) who talk for five minutes once a week; three weeks out of four is the goal. Staff pair them on
  `/resiliency/run` (`src/components/BattleBuddies.tsx`, `worker/buddies.ts`, Apex `WCF_AppBuddies`, the `WCF_Class_Staff` role), never themselves. Shared rules: `WCF_Buddies`, `src/lib/buddies.ts`.
- Members: `#buddy-h` on My class (`src/member/Buddies.tsx`, `worker/member-buddies.ts`, Apex `WCF_MemberBuddies`) and a line under To do each week the class runs. One press counts for the group; only who pressed can take it back.
- A buddy shows like any classmate. A phone number shows only when its owner types it for that buddy: never from their record, never to staff in the app, and a new pairing forgets it (the member privacy notice says so).
- Staff see that a pair talked: never who pressed or what was said. "Check in with them" is a reason to say hello, never a sign of how someone is, and makes no follow-up.
- The Mission Brief (`/resiliency/brief`) is a clock and a running order, first names and last initials because it may be on the shared screen. Nothing in it is saved. The questions for both are in the workbook only.
- Never an agent tool. The audit log gets the class or record and the step: never who is with whom, or a number.

## One person, one record (Seth, Dec 23 2026)
- Merging duplicates (`/merge/*`, `worker/merge.ts`, Apex `WCF_AppMerge` → `WCF_PersonMerge`): one pair at a time, never in bulk,
  only with an approved "Record merge" request (any admin, their own request included; Seth, Dec 31 2026), never one's own record. A shared name alone is never enough when either record
  came from the October 2026 import. The rules live in Salesforce; the Worker adds only who has an app account.
- A copy from before every merge is kept in `WCF_Merge__c`, which nobody can read in Salesforce, and undo works from it. Any new
  kind of record that can hang on a Contact must survive a merge and an undo: `WCF_PersonMergeTest` has one of each.
- Never an agent tool. The log gets the step and record Ids: never names, contact details, picks or reasons.
- The person timeline shows events and volunteer hours to staff who can read them, and gifts to `WCF_Development` holders only
  (`WCF_PersonActivity`, sorted by `WCF_Giving`); nobody else is told gifts were left out.
  A Private event and its hours are left off for everyone. A line opens its page in the app (the class, dog, application, one-on-one session or event; `src/lib/timeline-links.ts`), only for staff who have that page. Someone WCF only invited reads "Invited to", never "Signed up for".

## Approvals and board review rules
- Review is not authorization: the 7-day reviews (`/board/reviews`) have no approve, vote or sign button. Notes and read receipts are not
  votes; no response is not consent. Voting is in "Board meetings" below and nowhere else. Only the Secretary records an outcome, after the review closes, with a verified
  meeting or written action, its record link and the current wording (Salesforce triggers enforce this).
- Any admin approves basic things (Seth, Dec 23 2026); super admins keep only what is already theirs. `WCF_Admins` alone says who an
  admin is, and `Any_Admin__c` on a kind of request opens it to them. An admin approves their own request of every kind alone (Seth, Dec 31 2026: "We should not need a second approver
  for admin accounts", "It should cover all requests"); nobody else approves their own. Someone else's personal-data export still waits for one named person (Seth, Dec 23 2026). A cost over its limit, and the board's votes, stay the board's. The full list is in `salesforce/README.md`, "Who approves what".
- Named approvers and board members are in Salesforce only (`WCF_Decision_Authority__c`, `WCF_Board_Seat__c`), never
  in this repo. Payments are never a request type: all payments are final and never automated.
- Directors' own sign-in stays off until `BOARD_DIRECTOR_SIGNIN` is "1" and the Secretary's access check passes per seat.
- The audit log gets the operation and its code only: never request wording, notes, answers or disclosures.

## Board meetings (Seth, Dec 31 2026: "Board meeting tab at Zoom capability add board chat review items ability to assign review items voting privileges approval status front end board user accounts meeting records minutes review")
- Staff: `/board`, `/board/meeting/<id>`, `/board/item/<id>` (`src/pages/BoardHomePage.tsx`, `BoardMeetingPage.tsx`, `BoardItemPage.tsx`, `worker/board-meetings.ts`, Apex `WCF_AppBoardMeetings`), for the Board Secretary and Chair; the board
  responder reads. Board members: `/member/board` (`src/member/BoardPages.tsx`, `worker/member-board.ts`, Apex `WCF_MemberBoard`). Shared: `src/lib/board-meetings.ts`, `src/components/BoardParts.tsx`. `WCF_BoardMeetings` alone says what counts.
- Board members never need a Salesforce login (Seth, Dec 31 2026: "Board members will get a user side account without the Salesforce logins."), the Chair and the Secretary included, who run meetings from their own pages too (same day, on a card: "Chair and Secretary run them").
  Their seat's office decides, read by Salesforce on every call. They have every staff step except opening someone's pages and reaching Zoom (below), and nobody types in their own vote. The tools are one set, `src/components/board/`, and each side has its door (`door.ts`): never a second copy for
  one side. `/owners` is the one place a member's account reads staff names: the Secretary picks who carries out a decision.
- Two ways the board acts, and no other (Seth, same day: "Between meetings too"). In a meeting: moved and seconded, exact words, a quorum marked present, one vote at a time, and no closing until everyone present has answered. Between
  meetings: a written consent, in effect only when every voting director in office has signed. Chat, reviews, "Looks right" and silence are never a vote. A quorum is a majority of the directors in office unless someone types another number with its source.
- A vote and a signature are the director's own, from their own account: a staff login is shared, so no staff route casts one. The Secretary may type in a vote said out loud, marked as that, never over the director's own and never a signature.
  Nobody sees how anyone voted until the vote closes. Trustees and advisors read, review and chat; they never vote.
- An item says "Approved" only once the Secretary recorded it from filed minutes or a filed signed consent (`whereItStands` has the one set of words). Minutes are put together from what was written down: a gap says so and is never filled in.
  Sent minutes are a version; a change after that is a new one, and approved minutes are locked.
- `BOARD_ACCOUNTS` lets board members' pages be opened (on the live app since Seth's yes of Dec 31 2026 to the six directors, "Set them up, email later"). A seat opens only when the Secretary has verified it, picked the person's record and pressed Open. Closing it works at once.
  `BOARD_WRITTEN_CONSENT` is "0" on the live app until counsel has checked the bylaws and `CONSENT_WORDS`. New words there are a new `CONSENT_VERSION`.
- Personal to each of them (Seth, same day: "We should make each of the board members' accounts personalized.", "Check the website for their bios."; `src/member/BoardMine.tsx`): their name, photo and title at the top, My record (their own votes, meetings
  and tasks, nobody else's) and People. `Title__c` on a seat is what WCF calls someone; `Office__c` alone decides what they may do. Board members see each other's photo (`WCF_BoardMeetings.together`), title and bio, never an email address or a phone number.
  They change their own bio; whoever runs the board changes anyone's.
- Zoom is made by Salesforce, with nobody invited by email: the link is on the page. Only the Team Room can reach Zoom: from a board member's own page the Chair or the
  Secretary asks staff to set it up (`Zoom_Asked__c`, in `/work`), and nobody has to start the call, because the first to join opens it. The host link is asked for when staff press Start, never logged or kept. One thing here sends an email: the staff Secretary's invitation to an account (kind `board` in
  `worker/mail.ts`), one person at a time, after the page has shown the address it goes to. No reminders follow it. A real director is invited only after Seth's yes.
- WCF's directors, their bios, bylaws and real motions are in Salesforce only, never in this repo or a pull request (the samples are a walking club). No permission set opens the seven records. Nothing is deleted.
- Never an agent tool. The log gets the record and the step: never a motion, how anyone voted, a name, a title, a bio, a note or a message. A board member's answers carry sealed refs and "s1", "s2" for seats, never a Salesforce Id.

## Participant progress (Seth, Dec 23 2026)
- `/progress` (`worker/progress.ts`, Apex `WCF_AppProgress`): average check-in scores for everyone, by cohort and with or without a dog.
  `WCF_Participant_Progress` or the score viewer only. Salesforce adds the scores up; no person's score, name or Id leaves it.
- Nothing for a group under 5, nor where the rest could be worked out by subtraction. Averages are rounded in Salesforce. "Better" is
  the direction only: no clinical cut-off until a clinical reviewer signs off. Every look is logged. Never an agent tool.
- `/drop-off` (`worker/path.ts`, Apex `WCF_AppPath`): how many people get from the interest form to the end of a class, days between,
  follow-up speed, class seats, check-ins answered, dog application stages. Anyone with the staff app, as themselves (on a track:
  their own program's parts). "Where people drop off" is Resiliency's, "Where applicants drop off" (`?program=dogs`) the dog applications'. Counts and days only, nothing worked out for under 5; never scores, reasons, staff names, or the high-risk and check-in follow-ups. Not an agent tool.
- A panel that isn't the point of its page folds (`Section`'s `fold`: its one sentence stays in view); link to it with `JumpTo` or `#id`.
- Views of one page are tabs with a red bar (`src/components/PageTabs.tsx`); choices that narrow a list have the buttons' cut corners and a label (`Filter.tsx`).
- Staff charts share one set of parts: `src/components/charts/` with `src/styles/charts.css`. Use those before writing a new one.

## 3D dog lessons (Seth, Dec 23 2026)
- Staff `/dog-lessons`, handlers `/member/dog-lessons`, and the dog itself `/dog3d/*` (`worker/dog-lessons.ts`). Every lesson says it is a
  draft until a vet approves the text. "make it visible to the handler side as well, so I can see it from the shared login" (Seth, Dec 23
  2026): handlers see drafts only where members are made up (`handlersMayLook`: sample data or a Salesforce sandbox). Never open that to real
  members before a vet approves. The 3D app shows the crisis lines when `for=member` and keeps nothing in the browser. The 3D files live in `public/dog3d/` (gitignored) on the deploying computer:
  never commit them, the lesson text, or a bought dog model.

## Safety and scores (A.J.'s review, Dec 21 2026; working plan, may change)
- Roles by permission set only (`salesforce/README.md`, "Safety roles"), never names in code or this repo.
- High-risk flags: responders only. Scores: the score viewer only (what a class facilitator sees of both is under "Running a class"), view only (totals and categories, never answers,
  no export, no print), every look logged in the activity log without the scores. No staff member opens their own
  participant record, flags or scores.
- Salesforce also emails check-in results to staff mailboxes, and those emails stay as they are (Seth, Dec 29 2026: "we are going to keep the emails that contain scores going to the mailboxes
  that they are currently going to"). Both privacy notices say only that results are summarized and sent to appropriate personnel, never who or how (Seth, same day). So neither notice may
  say or suggest that nothing is sent, or that no AI service is used.
- Past results (Seth, Dec 29 2026: "We should be able to see the past summaries and progress under the check-in page", "It should have tabs and have deep links into lessons"; `worker/checkin-past.ts`,
  `src/member/PastCheckins.tsx`): tabs on `/member/checkin` with each check-in's results letter, whole and scores included (Seth, same day: "Show the whole letter"), one area at a time. It is the letter WCF emailed
  them and nothing else about the result. Only "What happens next" is left out, because its days are over. One still with staff shows as no letter. Never on the screen after a hand-in.
- "Since you started" is a tab there too, off unless `MEMBER_PROGRESS` is "1": not for real members before a clinical reviewer signs off. Still never a score or a decline.
- Each area links to its lessons (`/member/checkin/lessons/<name>`): short lessons on what the class teaches, in Salesforce only (`WCF_Form_Text__c`, `lesson.<name>.…`), never in this repo (the samples are about a
  hike). Written from the slides, Weeks 1 to 6. With none loaded there is no Lessons tab. Seth approved these for the live app (same day); a new or changed one needs a yes from Seth or A.J. first. Never treatment or advice about a score.
- After a check-in whose answers make a high-risk follow-up, the member reads `SupportWords` (`src/member/SupportWords.tsx`; Seth, Dec 29 2026: "approved as written"): never change a word without a new yes. `WCF_MemberCheckin.support`
  asks the same rule that makes the follow-up, so "someone from WCF will also reach out" stays true. The page never says which answers led to it, and the log never says it showed.
- Member-facing copy never calls WCF crisis care or monitored, and never promises a response time while
  `COVERAGE_VERIFIED` in `src/legal/coverage.ts` is false. Crisis lines show 988 press 1, text 838255 and 911.

## Home and everything waiting on staff (Seth, Dec 23 2026)
- Home opens on who needs a call today: high-risk results (responders only), people who asked for a call, and anything late (`needsToday`). Every one
  shows, never shortened. The list can be folded (Seth, Dec 29 2026): its count stays in view, and it opens by itself for anyone new, or who turned late or high-risk. The rest is one line for each kind of work, by track (`restByTrack`), linked to its page. My work has no menu line of its own.
- `/work` ("Everything waiting"; `worker/todo.ts`, `src/lib/todo.ts`, Apex `WCF_AppTodo`): everything waiting on the signed-in person, grouped by
  track (Resiliency, Service dog, Community relations, Fundraising, Leadership), not by named staff. `/work?filter=…` is the
  follow-ups alone. A new kind of work gets its area in both `todo.ts` files (with its words for Home) and `WCF_AppTodo`.
- A person's page (`/person/:id`; Seth, Dec 23 2026) opens on their open follow-ups, high-risk first, each with one button, "Record what happened".
  Then where they stand, said once (`src/lib/standing.ts`: the stage from the timeline, the steps folded), then the timeline. A panel with nothing
  in it isn't shown. Staff read plain words for Salesforce's values (`src/lib/followups.ts`), and the form says whether saving closes the follow-up: keep that true.
- Participants (`/people`; Seth, Dec 31 2026: "People to participants", "We also need to be able to see all participants in the Participants tab") lists everyone who is or was in a program, each once, with
  their step, class and app account (`src/lib/participants.ts`, `worker/participants.ts`, Apex `WCF_Participants`). Who counts is `WCF_MemberEvents.inProgram`; a test holds the two together, so change both. A new
  intake status needs a step in `stepOf`, or its people read "No step yet". `?stage=`, `?account=` and `?class=<Id>` narrow it. Leadership and the Resiliency track have it; what someone can't read is named. Agents keep the
  short intake lists (`WCF_AppViews.intake`). Someone WCF never put in Salesforce can't be on it.
- Each area keeps its own access rule. A list someone may not work in is left out; one that breaks is named on the page and
  never blanks the rest. Rows link to the page where the work is done and have no buttons of their own.
- Never in a row: scores, notes, answers, a request's or board item's wording, a post's words, a buyer's name or an amount.
- Never an agent tool: agents get follow-ups only.

## Team Room and Team chat (Seth and A.J., Dec 28 2026)
- The staff side is called the **Team Room**: on the sign-in page, beside the logo, in the browser's tab and wherever the app names it. Never "back office" or "dashboard" in words
  staff read. The address (`/login`) and names in code stay.
- `/team-chat` (`src/pages/TeamChatPage.tsx`, `ChatBell.tsx`, `src/lib/team-chat.ts`, `worker/team-chat.ts`, Apex `WCF_AppTeamChat`): staff write to everyone, to a responsibility (a track, or
  leadership) or to one person, with replies under it. Everyone with the staff app has it. `WCF_AppTeamChat` alone decides who sees a message: everyone; the track, leadership and
  the writer; or only the two of them. A responsibility nobody holds falls to leadership.
- Tabs (Seth, Dec 31 2026: "Team chat split into tabs one tab all staff other individual messages"; `CHAT_LISTS` in `src/lib/team-chat.ts`): **All staff** (the running board of what is written to everyone, with its
  Activity; it opens first), **Individual messages**, **Groups** (a responsibility) and **To do** (what was asked in any of them). Each writes only to its own kind, and a half-written message stays on its tab. How many are new, and how
  far someone has read, is kept for each: opening one never marks another as read. Salesforce gives Individual and Groups as one list; the Worker takes them apart (`team-chat-people.ts`), because one to a person under the same login is
  saved there as one to a track.
- A conversation can hold several tasks (Seth, Dec 28 2026: "a tracked history with open tasks where someone can check off tasks"): the message itself ("This is something to do") and lines
  added with "Add a task", never in one to everyone. Whoever sees one can check it off or open it again, and each time is kept with the name and time (`WCF_Team_Step__c`), under History. Between two people a task waits on the one who didn't ask.
- "This is something to do" makes it an ask, never to everyone. It waits under "Asked of you" on Home and `/work` (area `asks`) until someone who sees it marks it done: who asked, never the words.
- An ask emails whoever it is for, with a fixed text: never what was asked, by whom or about whom. An ordinary message emails nobody.
- Words can be taken back by their writer only, and then they are gone. Nothing is edited. The staff privacy notice says who can read them: change both together.
- It is not for urgent safety work: the page says nobody watches it, and the Google Chat notices stay apart. Private details about someone WCF serves belong on that person's page.
- Never an agent tool, no export. The activity log gets the record and the step: never the words, or who wrote to whom.

## Systems & Governance (Seth, Dec 28 2026)
- `/systems` has two rows of tabs, System and Governance, one block to a tab (`SYSTEMS_TABS` in `src/lib/router.ts`); a tab's count is what needs a look.
  A new block is a new tab there, never another panel under one.
- The quarterly access review is a tab of Staff access (`/staff-access?tab=review`), for Salesforce admins; Roles stays for super admins. It lists each person
  once with all they hold (`byPerson`, `src/lib/governance.ts`), never a list for every permission set. An account to check is always in view.

## State registrations (Seth and A.J., Dec 28 2026)
- `/state-registrations` (`src/pages/RegistrationsPage.tsx`, `RegistrationPage.tsx`, `src/lib/registrations.ts`, `worker/registrations.ts`, Apex `WCF_AppRegistrations`): every place where WCF
  registers to ask for gifts, and its corporate filings beside it: standing, due date, next step, fee, who signs, CPA review, and what was filed. Super admins only, which Salesforce decides.
- It records what people did. Nothing here files, signs, pays or talks to a state: don't add that without Seth.
- WCF's registration numbers, dates and answers are in Salesforce only, never in this repo (the samples are invented). There is no field for a user name or password, and text that holds one is refused.
- A place waits on Home and `/work` (area `registrations`) from 60 days before its due date until someone records a filing or changes the date, and again when a filing has had no answer for 60 days.
  `WCF_AppRegistrations` alone says when. "In good standing" after a filing needs the next due date, so the next reminder comes.
- The charity tab opens on a map (Seth, Dec 28 2026: "a map with color codes for the standing and then a number counting down until it expires"; `src/components/RegMap.tsx`, `src/lib/reg-map.ts`): a passed date
  or "Fix now" is red whatever else is true. Squares where there is no room for the drawn map, and the table stays under it. The colors were checked for color blindness: check a new one the same way.
- Each place links to its state's own pages (`src/lib/reg-links.ts`, public addresses only, with the day they were read). Never a link that signs someone in, and never say what a state's law asks of WCF.
- Never an agent tool, no export, no emails. The audit log gets the record and the step: never a number, a note or a place.

## Facts for grants (Seth, Dec 31 2026: "we don't need the grant tab to be filling out any. We just need the information ... to be stored there and constantly updating")
- `/development/grants` opens on "Facts for grants" (`src/components/grants/`, `src/lib/grant-answers.ts`, `src/lib/grant-live.ts`, `worker/grant-answers.ts`, `worker/grant-facts.ts`, Apex `WCF_AppGrantAnswers`, `WCF_GrantFacts`): what grant forms
  ask about the organization itself, each with a Copy button, for the Development role. The grants WCF asked for and won are the last tab (`/development/grants/asks`). It fills in no application: never a question about one grant.
- The list is only what one template form asks that fits any form (Seth, same day: "Let's just keep the generic information from that one template and add more as they become necessary"). Don't add a question to `GRANT_QUESTIONS` without Seth; staff add
  their own with "Add a question". A question that comes off keeps its answers in Salesforce: they just aren't shown.
- What WCF already records updates by itself, worked out each time the page opens and never saved: people and veterans served, results, and the revenue on the public copy of the tax returns (ProPublica, from the
  Worker, WCF's tax ID only). Each uses the rule its own page uses; a new count needs no rule of its own. Nothing for a group under 5. One that can't be read says so and never shows an old number.
  Where fewer than 5 of the people served have no military branch on their record, it says "At least" and a number: everyone served less 4, never the exact count (`WCF_GrantFacts.veteransAtLeast`).
- "Resiliency results" (`/development/grants/results`; Seth, same day: "a documentation or a section showing the real improvements of the resiliency program, as those are real measured results"; `src/lib/grant-results.ts`,
  `src/components/grants/ProgramResults.tsx`, `worker/grant-results-pdf.ts`): each score at intake and at the latest check-in, a Copy button for each, all of it or a short version, and a one-page PDF to attach. The numbers are the
  website's own (`WCF_PublicResults`, through `WCF_GrantFacts.measured`): never work them out a second way. Every area shows, also one that got worse, and a short version names them all. How it is measured and what the numbers don't
  show go along on the PDF and in "Copy all of it": never take them off, and never say a cause, a cure or a clinical cut-off. Groups only, nothing under 5. On a sandbox the page and the PDF say the people are made up. The PDF stays one page.
- Made-up records never count in a number for funders or the public (Seth, Jan 1 2027: "Yes, correct it now"): `WCF_TestRecords` alone says what is made up, ZZTEST anywhere in a person's, class's or dog's name and the dogs lent to testers
  (`test-1` and so on, also after a rename). `WCF_PublicResults` is in this repo since then. Name a new made-up record so that rule finds it.
- A typed answer needs where it came from and the day it was true, and says who last confirmed it. "It's right" saves the same words with today's day; it asks again after half a year (`CONFIRM_DAYS`), unless it never changes (`lasts`).
- Where two sources differ, both show with what differs, and a person settles it: never pick one. Never fill a gap with a guess: it says "No answer yet", and a note can say why.
- The questions are in this repo. WCF's answers are in Salesforce only, never here (the samples are a walking club that doesn't exist). A save adds a version and changes no earlier one; only a question someone added can come off the list.
- Never a story, a photo or a detail about someone WCF serves. A sign-in, a Social Security number or a bank account is refused.
- It applies for nothing and writes to no funder. Never an agent tool, no emails. The audit log gets the record and the step: never the question or a word of the answer.

## Executive roadmap (Seth, Dec 30 2026: "Make this a new tab underneath organization. Make it editable and updatable.")
- `/roadmap` (`src/pages/RoadmapPage.tsx`, `RoadmapItemPage.tsx`, `RoadmapWorkbookPage.tsx`, `src/components/RoadmapParts.tsx`, `worker/roadmap.ts`, Apex `WCF_AppRoadmap`): WCF's milestones, decisions, scorecard, projects,
  reviews and marketing calendar for the year, which were a workbook. Every kind and its fields are listed once, in `src/lib/roadmap.ts`: the tables, forms, checks and workbook reader all go by it, so a new field is one line there.
- It opens on the year as a timeline (Seth, same day: "It should display as a timeline."; `src/components/RoadTimeline.tsx`, `src/lib/roadmap-timeline.ts`): a bar for each milestone from the start of its quarter to its target date, by
  workstream, updated where it stands. A line without a date is counted in words, never drawn at a guess. The words beside a bar say all it shows. Its classes start with `rt-`: `.tl` is the person page's timeline.
- The rest mirrors the workbook (Seth, same day: "It should be built out to mirror that document."): a tab for each of its sheets, in its order and by its name, and every column with its own heading, worked-out ones too (`SHEET`
  in `RoadmapParts.tsx`). "The main ones" is the shorter table, and what a phone starts on. A column the workbook gains is a line in `SHEET` as well.
- Who (Seth, same day: "Leadership, plus people I pick"): super admins and the Executive roadmap role (`WCF_Executive_Roadmap`), in no track. Relationships, signals, private leads and leadership's own rules and
  links are super admins' alone (`LEADERSHIP`): nobody else gets them, or hears that they exist.
- What WCF wrote there is in Salesforce only, never in this repo or a pull request (the samples are a walking club that doesn't exist). No participant's record, health detail or bank figure belongs there, and text that holds a user name or password is refused.
- Complete counts only with the day, a link to the proof and the day someone checked it. Until then it reads "Needs proof". What needs a look stands first and is never folded away.
- A newer workbook is read in the browser (`src/lib/roadmap-workbook.ts`) and never sent; only the rows someone ticks are. Three things are compared: what the workbook said last time, the app, and the workbook now. So an edit made in the app is
  never undone by an older copy, and where both changed a person picks. What can't be read is named with its row, never guessed.
- Nothing is deleted: a line is taken off and can be put back, and each keeps every change with who and when. It approves, sends and posts nothing.
- With every column a list scrolls in its own frame (`.road-sheet`), its headings and first column staying put, and shows all its rows. The shorter table becomes blocks where its panel is narrow (`.road-box`). Real text is long: try a
  change with long words at 1100 pixels too.
- Never an agent tool, no export, no emails. The audit log gets the record and the step: never a word, a name or a number from a line.

## Booking a time, staff hours and WCF's calendar (Seth, Dec 31 2026: "Add scheduler function for users and Google calendar for back office")
- Members ask, staff set the time (Seth, same day: "Members should be able to request a booking with general times that work best for them, and then back office personnel can select if/when they're going to meet, and at that point the
  member will then see who they're booked with by the first name"). `/member/book` (`worker/member-booking.ts`, `src/member/BookPage.tsx`, Apex `WCF_MemberBookings`), for every account, volunteers and donors too. Off unless
  `MEMBER_BOOKING` is "1". They pick parts of the week (morning, afternoon, evening: `PARTS` in `src/lib/booking.ts`), never an open time.
- A member never sees anyone's hours, who else asked, why no time worked, or a promise of when WCF will answer: only which parts of the week usually have someone, and a first name once a time is set. That first name is the one exception
  to "never a staff name". One of each kind and three in all. A phone call needs a phone number on file.
- Staff: `/calendar` (`src/pages/CalendarPage.tsx`, `src/components/calendar/`), with tabs Calendar, Bookings, Meetings, My hours, Team hours, What can be booked and Google Calendar. Bookings: `worker/bookings.ts`, Apex `WCF_AppBookings`, shared rules
  `WCF_Bookings`. Who takes a call is picked there; the times offered (`freeTimes` in `src/lib/schedule.ts`) fit both, and are a suggestion, never a rule. A Zoom call needs a link that joins. The app makes no Zoom meetings here.
- A kind of call can be for several teams and several kinds of people, each a checkbox (Seth, Dec 31 2026: "Should be a checkbox selection so you can select multiple"). Every team ticked sees those bookings, also ones asked for before; a team comes
  off only when nobody waits and no time is set (`in_use`). Salesforce keeps one text, "resiliency;k9". Everyone covers the other choices, and a dog handler is someone in a program (`whoCovered`).
- A track works its own bookings, any admin leadership's and what can be booked; the Class facilitator track has Meetings and the two hours tabs only, and nobody gets their own booking. What someone wrote shows on Bookings only:
  never on the calendar, in `/work` (area `bookings`: waiting for a time, today's, and ones nobody said the outcome of), an email, Google or the log. A watch phrase only shows the writer the crisis lines. "They missed it" is not a
  sign of how someone is and makes no follow-up.
- Staff hours and meetings (Seth, same day: "the ability for team room individuals to set their availability for front-end users And also set their work availability only visible to other backend users, and set their time for meetings, and
  set recurring meetings"; `worker/schedules.ts`, `src/lib/schedule.ts`, Apex `WCF_AppSchedules`, `WCF_Schedules`): each person's work week, when they take calls and whose, time away, and meetings that can repeat. Everyone in the Team Room sees
  hours and time away. A meeting of picked people is theirs: anyone else, an admin too, sees only that they are busy. Hours are for planning and never compared with the time someone logs.
- Whose it is (`worker/schedule-people.ts`): Salesforce gets the login and a code that names nobody, never a profile or its name, and the Worker puts the name back. Never send that code to the browser, and never change how it is made: everyone's
  hours hang on it. Whose something is comes from who signed in, never from the page.
- A meeting of picked people waits on Home and `/work` (area `meetings`) until they say yes or no; one for everyone asks nobody. Moving one asks again. Meetings email nobody.
- Emails (a time set, moved, cancelled by WCF, no time found, a reminder the day before; `worker/booking-mail.ts`) have a switch of their own, `BOOKING_MAIL` (on with Seth's yes, Dec 31 2026: "Yes, with emails"). Never what kind of call, a
  program or who it is with. Nothing is sent for what the member did themselves.
- Google (Seth, same day, about a shared WCF calendar: "There isn't one yet"): the app makes one, "WCF Team Room" (`worker/google-calendar.ts`), in the WCF account an admin connects. It asks Google for `calendar.app.created` only, so
  it can't see anyone's own calendar: never ask for more. It uses the same Google app as our email, `GOOGLE_MAIL_CLIENT_ID`. What it puts there says what and when, never who, because people carry that calendar on their phones. Of staff
  meetings only the ones for everyone go there; hours and time away never do.
- Salesforce goes to Google, never back: something on Google never opens or closes a time ("Close booking during this" is a person's press), and a line of ours changed there is put right within the hour. What staff add stays theirs.
  It emails nobody. A Private event never goes on either calendar.
- Never an agent tool, no export. The log gets the record and the step: never a day, an hour, a note, a title or who is asked. The staff and member privacy notices say who sees what: change them together.

## Feedback (Seth, Dec 29 2026: "a feedback tab where people can submit a bug report, feedback, or suggestions", "for all users")
- One form (`src/components/FeedbackForm.tsx`, `src/lib/feedback.ts`) on `/member/feedback` (`worker/member-feedback.ts`, Apex `WCF_MemberFeedback`), for every account, volunteers and donors too, and on `/feedback` for all staff,
  whatever their track (`worker/feedback.ts`, Apex `WCF_AppFeedback`). Shared rules: `WCF_Feedback`. It has no switch. It starts with the name of the page they came from, never its address.
- Any admin reads it all under "What people sent", with the sender's name; the page and both privacy notices say so: change them together. What is new waits in `/work` (area `feedback`), a count only.
- The sender sees Sent, Being worked on or Closed: never who is on it. Closed never says something was fixed or turned down. Never a promise of an answer. The member page says it isn't for a crisis, and a watch phrase
  only shows the writer the crisis lines.
- Under a shared login, "What you sent" goes by the activity log, so the `feedback.send` line needs the record's Id. Nothing is deleted. Never an agent tool, no export. The log gets the record and the step: never the words.

## Social messages (A.J.'s plan, approved; Seth, Dec 30 2026: "Let's integrate this", "Connect Meta straight to our app")
- `/social` (`src/pages/SocialPage.tsx`, `SocialChatPage.tsx`, `src/lib/social.ts`, `worker/social.ts`, Apex `WCF_AppSocial`): what people write to WCF's Facebook Page and Instagram account, for staff to answer. `/hooks/meta`
  (`worker/social-hook.ts`, `social-meta.ts`, `social-menu.ts`, Apex `WCF_SocialService`) takes them in. Off unless `SOCIAL_INBOX` is "1". LinkedIn has no way in for WCF: staff add those by hand. Never anyone's personal messages.
- One chat is one person on one platform, by the platform's own number for them. A name is never proof of who it is: nobody is matched to a record, or made one, by itself. Staff link one by hand, and nobody opens one linked to their own record.
- Who sees which is by topic, in `WCF_AppSocial` alone: Resiliency (health too), Service dog and Community relations their own, leadership everything, class facilitators none. Something nobody has sorted is leadership's. No staff name is ever in this repo or told to
  the person.
- The menu's words are from the plan. A change to them, or to what someone agrees to about being contacted (`CONTACT_WORDS`, a new version), needs a yes from Seth or A.J. It never asks about health, never asks for records, never says someone is watching or when they
  will answer (`COVERAGE_VERIFIED`), and always gives the crisis lines. Once a person at WCF has answered, it stays out of the chat.
- Words on the community's watch list bring the crisis lines at once and put the chat with safety responders alone until one of them clears it: a Google Chat notice (counts only) and Home. This holds while Salesforce is down too.
- Saved first, answered after. A second delivery adds nothing and says nothing twice. Meta gives up on an address after an hour of failures, so what Salesforce can't take yet is held (`hold`, `socialHeld`): never answer Meta with an error for a message we could keep.
- An answer is sent once: Salesforce keeps it, `claim` guards the send. Meta takes one for 24 hours after someone's last message (7 days with `META_HUMAN_AGENT`): the page says so and never works around it.
- Files people send are counted, never opened or kept. Words go after a year, or when their writer takes them back.
- A row in a list says who, where from, what about and since when, never what was written. The numbers are counts by week, for leadership, and never say how fast one person answers.
- Never an agent tool, no export. The activity log gets the chat and the step: never the words, a name or the topic.

## Reaching someone from a follow-up (Seth, Dec 23 2026: "message the user directly and automatically log an outreach")
- Every open follow-up, wherever it is listed, shows the phone and email with Message and Log a call (`src/components/ReachOut.tsx`, `worker/reach.ts`,
  Apex `WCF_AppReach`). Only someone who may work that follow-up gets them. Five messages a person a day.
- A message or a missed call is a try: it is logged on the follow-up by itself and never changes its status. Reaching someone is still "Record what happened".
- Salesforce keeps the message (`WCF_Staff_Message__c`), then it goes out, then it is logged. The same press never sends twice (`claim` in
  `worker/reach.ts`), so pressing Send again after an error is always safe: it finishes what wasn't done. Only when a send was cut off midway are staff told to look.
- When the mail service says too many are going out at once, `worker/mail.ts` waits and asks again. An invitation from the interest form whose email failed goes on the accounts to approve.
- An email never says why: a fixed subject, no program, no staff name, answers to info@. Except on a public inquiry, one naming something in
  `privateWords` (`src/lib/reach.ts`) is refused. Someone marked do not contact, or who opted out of email, is never written to.
- In the app it is "Messages from WCF" (`/member/from-wcf`, `worker/member-from-wcf.ts`, Apex `WCF_MemberFromWcf`): one way, everyone with an
  account, no menu line; a new one is first under To do. Never who wrote it or what it was about. Its email says only that there is one.
- No texting: WCF has no texting service, and adding one is Seth's call. Never an agent tool: agents' lists leave out the phone and email.
  The activity log gets the follow-up, the way and the result: never the words, the address or a call's note.

## A participant's primary care doctor (Seth, Dec 24 2026: "stored on their profile and a way for us to send emails" or call "from their profile")
- On `/person/:id` (`src/components/DoctorPanel.tsx`, `worker/doctor.ts`, Apex `WCF_AppDoctor`): the Resiliency track and leadership only, never one's own. Offered for someone in the Resiliency Program.
- Participants sign a permission, handled outside the app (Seth). Here it is one tick, and a missing one is a reminder, never a stop. Don't build the signing.
- An email goes to the address on file only, never names who wrote it, and its subject never says whom it is about. Five a day about one person. Every email and call is listed on the page.
- Kept apart from the doctor a handler puts on the emergency page: that one is the handler's to show. Never shown to members, never an agent tool. The log gets the person and the step, nothing else.

## People staff couldn't reach (Seth, Dec 24 2026: "they should move to their own group, but not fall off reporting entirely. It should also trigger automatic emails. Every 2 days")
- A follow-up recorded as "Couldn't reach them" is still open work, high-risk included: Home, `/work?filter=unreached`, the person page and Summaries all show the
  group (`src/lib/trying.ts`, `src/components/TryingLine.tsx`, Apex `WCF_OutreachRetry`). `WCF_OutreachRetry.GROUP_WHERE` alone says who is in it. Older ones closed before this never rejoin by themselves.
- The emails: one every 2 days, 5 at most, then staff decide. They stop when someone reaches the person, on do not contact or an email opt-out, or when
  staff press Stop, which holds for the person, new follow-ups too, until someone presses Start (Seth, Dec 27 2026). Days and number are a setting (`WCF_Retry_Rule__c`), never code; with nothing saved there, no email goes out. One email a person, however many follow-ups.
- The email never says why, names no program, score, flag or staff member, and shows the crisis lines. The app can't see a reply to info@: staff record it.
- Agents get none of the high-risk ones. The audit log gets the follow-up and whether the emails were stopped or started, nothing else.

## Staff members' AI agents (Seth, Dec 21 2026: any agent a permitted staff member approves)
- `/mcp` (`worker/mcp.ts`, `agent-oauth.ts`, `agent-store.ts`, `agent-tools.ts`): who may connect is the `WCF_App_Agent`
  permission set only. An agent acts as its staff member with its own Salesforce keys, for 12 hours at most.
- The page that allows one starts with writing off, and Allow needs "I started connecting this agent myself" ticked; the Worker refuses without it.
- Agents never get scores, high-risk or check-in follow-ups, safety roles, Systems, member accounts, community posts or the outbox, even
  when the staff member holds those roles. A list or a search never has a phone, an email or a flag on it (Seth, Dec 27 2026): `get_person`
  has one person's contact details. A new tool filters its answer field by field and gets a test in
  `test/agents.test.ts`. Writes only with the `dashboard.write` scope, and only on open work the staff member can see.
- The notices say staff may use AI agents without naming a company; keep them true if what agents get changes.

## Staff access (Seth, Dec 22 2026)
- Super admins (`WCF_Super_Admin` permission set) give and take away WCF's own app roles at `/staff-access`. The rules live in
  `WCF_AppAccess` (Salesforce), not only in the app: listed roles only, never your own access, a reason every time, every
  change logged in `WCF_Access_Change__c`. A new app permission set goes in both role lists (a test compares them).
- A switched-off login is on no list or picker of staff (Seth, Dec 31 2026), the access review and hourly costs too: every new one asks for `IsActive = true`. Records keep the name of who did something.
- Several roles can be ticked, or a group at a time, and saved with one reason (Seth, Dec 23 2026): each is still checked, made and logged on its own.
  "Tick all" is by group: one for the everyday roles, one inside each private group. It never ticks super admin, safety lead or deputy, Board
  Secretary or Chair, or a track. Safety responder and Score viewer (`alone`) are given in a save of their own, with their own reason.
- One person's form asks for a track first, keeps the seven everyday roles in view and folds the rest by kind, with no descriptions beside
  the boxes (Seth, Dec 23 2026). A track and single roles save together; taking a track or app sign-in away stays a step of its own. A new
  role is `everyday` only if it opens nothing private. Roles marked `noTrack` are for staff on no track.
- Never an agent tool, never a way to change profiles, Salesforce admin powers or users. The reason stays out of the audit log.
- The Class facilitator track (Seth and A.J., Dec 28 2026) is for someone who runs classes and does no onboarding: the class dashboard is their Home, with Run a class, Workbook questions, Team chat, Calendar (their own hours and meetings) and My time. What is asked of them there shows at the top of that Home. No
  follow-up work, alerts, search or person page (`WCF_AppTracks.classesOnly`). They review missed sessions there (Seth, Dec 29 2026). Who may run a class is `WCF_AppNextClass.runs`; planning one stays `allowed`.
- Tracks (Seth, Dec 23 2026: management by track, not by named person): Resiliency, class facilitator, canine operations, community relations. Each is
  one permission set group, given or taken in one step, one per person, only on a Minimum Access profile. Leadership holds none.
  Never put a safety, score, money, board, agent or super admin role in a track. A new staff page, follow-up reason or
  program record says which track it belongs to: `src/lib/tracks.ts`, `WCF_AppTracks`, the `WCF_Track_*` permission sets.
  `WCF_App_User` opens no program records.
- A page opens only for whoever it is for, however they got to its address (Seth, Jan 1 2027: people without access "cannot access them from direct URL"; `src/lib/page-access.ts`,
  `src/components/NotYours.tsx`). Every Team Room page has its line there, or the app doesn't compile: the page in the menu it belongs to, and the roles that open it when a role alone does. A page that isn't
  someone's is never put on the screen, so it asks for nothing. While Salesforce hasn't said who someone is, only what everyone has is open. That is the page; Salesforce still decides the information.
- A staff route whose answer comes from anywhere else (D1, R2, another service) asks Salesforce who this is first: `onlyFor` or `trackNow` in `worker/my-track.ts`, never `myTrack`, which only lays out the menu. App accounts to approve
  are like that: sign-ups for every track, interest forms for Resiliency and leadership, none of it for the Class facilitator. `test/front-door.test.ts` asks every staff address as someone Salesforce refuses and fails on any that answers.

## People under a shared staff login (Seth, Dec 29 2026)
- One Salesforce login for each block of work, shared, and then "a separate screen where each individual signs in with a profile underneath that, so we can track individual usage": last name and a 6-digit
  PIN they set (`worker/staff-profiles.ts`, `src/pages/ProfilePage.tsx`; Seth chose it after hearing that Salesforce says logins aren't to be shared). Super admins add people on Staff access > Profiles. Off unless `STAFF_PROFILES` is "1".
- "These profiles will also be reflected in the team chat and logged everywhere": `displayName` in a staff session is the person, so every `audit` line has their name.
- Salesforce knows nothing of profiles (Seth, same day: "every account permission set should behave the same. Salesforce does not need to record the different login pins in the app. That is just for the app"):
  never send it a profile or build an Apex part for one. The app puts the names back: `team-chat-people.ts` (who wrote it, whom it is for), `staff-people.ts` (`timeOf`), and `staff-names.ts`, which reads the
  activity log for any `by` or `…By` in a staff answer. So a new change needs its `audit` line with the record's Id, and an answer needs that Id and a time beside the name. It never guesses: unsure keeps the login's name.
- A profile opens nothing: the login's permission sets do. Approvals, who a follow-up is assigned to and hourly cost go by login, so two people under one login count as one: they can't approve each other's request, unless it is an admin login.
- Nothing but `/api/session` and `/api/profile` answers before the PIN (`requireSession`; those two take `requireLogin`). A staff call carries the page's mark, so a page one person left open can't save as the next.
- A wrong name and a wrong PIN get the same answer, wrong tries slow down and never lock out, and the names under a login never reach the browser at the PIN screen. A PIN or start code is never logged, emailed or shown again.
- A person's own participant record is closed to them when a super admin links it on their profile (`worker/own-record.ts`, on every Salesforce call). Nobody relinks or turns off their own. Never an agent tool.

## Rules carried from the WCF project
- Salesforce changes go to the sandbox first, are tested end to end, and reach Production only
  with Seth's go-ahead and a verified-live checklist.
- Automatic releases (Seth, Dec 24 2026: LetterFix and the dev site, by themselves after a merge; README): the logs are public, so nothing in
  `release.yml` may print a setting, an address or an id. Its keys and `scripts/dev-site-config.mjs` allow only the dev site and LetterFix: never Production.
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
