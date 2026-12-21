# Salesforce side

Sandbox (LetterFix) first; Production only after sign-off.

## Pieces
- `classes/WCF_AppApi.cls` — Apex REST endpoint `/services/apexrest/wcfapp/v1/*`, `with sharing`,
  USER_MODE queries. Writes reuse `WCF_Outreach.setStatus`. Depends on `WCF_Outreach` and
  `WCF_TrackChecklist` (deploy those first).
- `classes/WCF_AppViews.cls` — the section pages. `classes/WCF_AppStaff.cls` — who can be assigned work.
- `classes/WCF_AppReports.cls` — the Summaries pages (daily and weekly report emails as live lists). Takes
  only constants and helpers from `WCF_Inquiry`, `WCF_ServiceDogReport`, `WCF_DogFollowUpReport`,
  `WCF_EventSignups`, `WCF_VolunteerSkills` and `WCF_FormErrors`; all data is read as the signed-in user.
  Deploy order: `WCF_AppViews`, `WCF_AppReports`, `WCF_AppApi`, then the tests.
- `classes/WCF_AppApiTest.cls`, `WCF_AppViewsTest.cls`, `WCF_AppReportsTest.cls` — tests.
- `classes/WCF_MemberApi.cls` + `WCF_MemberApiTest.cls` — `/services/apexrest/wcfmember/v1/*` for the member
  side: one member's plain steps (`home`), their own class (`class`: dates, meeting time, their own Zoom link,
  their team and team chat, check-in due dates), the course (`course`: week titles and workbook), the rest of
  their class (`classmates`) and, once they have finished, every other graduate (`graduates`), both as first name
  and last initial only, and new interest forms. Reads `npsp__Deceased__c` and `Contact.Interest_Status__c`. Uses `WCF_AppApi`, `WCF_TrackChecklist`, `WCF_Outreach`, and the week titles and workbook
  link from `WCF_SessionReminderJob` and `WCF_ParticipantEmail`, so the app says what the emails say.
  Its only writes: `POST call` (a "Call Request" outreach, one waiting per person) and `POST rate` (an anonymous
  session rating in `Session_Feedback__c`).
- Dog handlers' uploads (training photos and videos, dog expense receipts, dog records):
  - `objects/WCF_Handler_Upload__c` — one record per upload: handler (Contact), dog, placement, kind,
    category, date, amount, store, the handler's note, file name/type/size, where it is stored, whether
    staff have seen it, and whether the receipt details were filled in by the reader and then changed.
    Private sharing. Receipts and dog records are Salesforce Files on the record, linked to the
    handler's Contact and the dog. Photos and videos are in the app's R2 bucket (`Storage_Key__c`).
  - `classes/WCF_MemberHandler.cls` + `WCF_MemberHandlerTest.cls` — `/services/apexrest/wcfmemberhandler/v1/*`
    for the member service user (`without sharing`, Contact always from the app's session). A handler is
    the Recipient on a Pending or Active Placement that has a dog.
  - `classes/WCF_AppHandler.cls` + `WCF_AppHandlerTest.cls` — `/services/apexrest/wcfapphandler/v1/*` for the
    staff "Handler uploads" page (`with sharing`, USER_MODE).
  - `permissionsets/WCF_Handler_Uploads` — read the uploads and mark them seen. Assign to staff who work with
    handlers (with `WCF_App_User`).
  - Deploy order: the object and its fields, `WCF_MemberHandler`, `WCF_AppHandler`, the tests, then the
    permission sets. Cloudflare: create the bucket once (`wrangler r2 bucket create wcf-app-handler-media`)
    and keep the `MEDIA` binding in `wrangler.local.jsonc`.
- `classes/WCF_MemberPostClass.cls` + `WCF_MemberPostClassTest.cls` — `/services/apexrest/wcfmember/v1/postclass/*`
  (a longer mapping, so it wins over `WCF_MemberApi`'s): after the course, one member's certificate (`certificate`:
  name, class, dates, binder status and, until mailed, their own address), each later check-in against their start
  (`progress`: improved areas or a supportive category, never a score or a slipped area) and the binder address
  (`POST binder-address`: the same checks and save as the emailed `WCF_AddressEndpoint` page). Runs without sharing
  for the service user, like `WCF_MemberApi`. Needs the post-class build in the org first: the Program_Enrollment__c
  certificate and binder fields, `Contact.Mailing_Address_Confirmed_On__c` and `WCF_BaselineComparison`.
- `classes/WCF_AppPostClass.cls` + `WCF_AppPostClassTest.cls` — `/services/apexrest/wcfapp/v1/postclass/*` for staff,
  with sharing and USER_MODE: the certificate binders to mail (`binders`), mark one mailed or undo (`POST binder`,
  needs edit access to the enrollment), and one person's certificate and comparison categories (`person`).
  `WCF_AppApi` sorts the "Check-in Follow-up" outreach that `WCF_BaselineComparison` opens into Resiliency work.
  Deploy order: `WCF_BaselineComparison` (with the Reason__c value "Check-in Follow-up"), `WCF_AppApi`, then these.
- `permissionsets/WCF_Member_Service` — the member classes (`WCF_MemberApi`, `WCF_MemberHandler`,
  `WCF_MemberPostClass`) and nothing else. For the service user only.
- `permissionsets/WCF_App_User` — Apex class access, plus read on the anonymous session ratings
  (`Session_Feedback__c`: Cohort, Week, Overall Rating; never `Rater_Key__c`). Assign to every staff user of the app.

## Fields and values the app needs (add before deploying the classes)
Not in this repo as metadata; add them by hand (or Tooling API) in the sandbox, then in Production.
- `WCF_Outreach__c.Reason__c` (restricted picklist): add the value **Call Request** ("Ask WCF to call me" in the
  member app). It shows in staff My Work under "Asked for a call" and in the open-outreach lists.
- `WCF_Outreach__c.Reason__c`: also add **Check-in Follow-up**, after Call Request. `WCF_BaselineComparison` opens
  one for staff when a later check-in comes back "Reach out"; it shows in My Work under Resiliency.
- `Session_Feedback__c` (the anonymous FormAssembly Form 18 object): add
  - `Cohort__c`: Lookup(Cohort__c), delete constraint Set Null, child relationship `Session_Feedback`.
  - `Rater_Key__c`: Text(64). The app's one-way key per member (HMAC), so one member keeps one rating per
    session. Give it no field access for anyone: only `WCF_MemberApi` (system mode) reads or writes it.
  - Field access: Cohort__c read for staff who see the Resiliency page (`WCF_App_User` carries it).
  App ratings use the same 1 to 5 scale as Form 18's "Overall, how was today's session?" and the same
  `Week__c` labels, with no Contact.

## Member service user (sandbox first)
Members have no Salesforce login, so the app reads their steps as one integration user.
1. User "WCF App Member Service": license Salesforce Integration, profile "Minimum Access - API Only
   Integrations", permission set `WCF_Member_Service`. No other access. (The profile also lists classes
   from installed packages, as Salesforce sets it up. It must list none of WCF's own.)
2. A second External Client App "WCF App Member Service": client credentials flow only, scope `api`.
   Policies: admin-approved users only, permission set `WCF_Member_Service`, run as that user. The
   callback address is required but not used.
3. Cloudflare: `SF_MEMBER_URL` (the org's My Domain address, in `wrangler.local.jsonc`) and the secrets
   `SF_MEMBER_CLIENT_ID` and `SF_MEMBER_CLIENT_SECRET`. Then `INTEREST_INVITES="1"` when form
   invitations should start; earlier forms are never emailed.
Until then members can sign in and see "Your program steps will show here soon."

## External Client App ("Log in with Salesforce")
Setup > External Client App Manager > New:
- Name: WCF Web App. Contact email: WCF Admin.
- OAuth: enable; callback URLs `https://app.warriorschoice.org/auth/callback` and
  `http://localhost:5173/auth/callback`; scopes `api`, `refresh_token`, `id` (openid not needed).
- Require PKCE; require secret for web server flow; no client credentials flow.
- Policies: permitted users = admin-approved, add profiles/permission set WCF App User;
  refresh token valid until revoked or 12 hours; IP relaxation per WCF policy.
- Put the consumer key/secret in Cloudflare secrets SF_CLIENT_ID / SF_CLIENT_SECRET.
  Never in this repo.
