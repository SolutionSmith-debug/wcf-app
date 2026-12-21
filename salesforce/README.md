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
- Resiliency check-ins in the app (the intake and every follow-up), writing the same Assessment Result as the
  website Forms 13 and 33:
  - `classes/WCF_MemberCheckin.cls` — `/services/apexrest/wcfmembercheckin/v1/*` for the member service user:
    `form` (the check-in open for that member now, its wording, their saved answers), `draft` (keep answers so
    far), `submit` (hand it in). Contact always from the app's session; the wave must be the one open for them.
  - `classes/WCF_CheckinScoring.cls` — every score and category, worked out as the website forms do (their
    calculation fields and connector formulas, read Dec 21 2026). Blank answers count 0, as there.
  - `classes/WCF_CheckinProcessor.cls` + `triggers/WCF_CheckinSubmitted.trigger` — turns a handed-in check-in
    into the Assessment Result (and, for the intake, the Contact's consent/veteran/branch answers and the
    Resiliency program record, as connector 20 does). A failure keeps the answers, marks the draft Failed and
    opens a `WCF_Form_Error__c`; `WCF_CheckinProcessor.retry(draftId)` hands it in again.
  - `objects/WCF_Form_Text__c` — the wording members read (questions, choices, instructions, consent), one
    record per key such as `checkin.pcl5.q1`. **The questionnaires are licensed: their wording is loaded into
    each org from a private file and never committed here.** Missing wording = no check-in offered.
  - `objects/WCF_Checkin_Draft__c` — answers so far (cleared once saved as an Assessment Result).
  - `objects/WCF_Checkin_Submitted__e` — platform event, published after commit.
  - `classes/WCF_CheckinTest.cls` — tests (made-up wording).
  - **Each org, after deploying:** a Platform Event Subscriber Configuration for the trigger
    `WCF_CheckinSubmitted`, batch size 1, running as the same user the website forms' Salesforce connector
    uses, so the high-risk alert, results letter and flows run as they do for a website form. Not kept here
    because it names a user. Then load the wording.
  - Deploy order: the three objects, `WCF_CheckinScoring`, `WCF_MemberCheckin`, `WCF_CheckinProcessor`, the
    trigger, `WCF_CheckinTest`, then the permission sets.
  - `permissionsets/WCF_Checkin_Staff` — for staff who look after check-ins: edit the wording, see drafts that
    are waiting or failed (not the answers in them). Also needed to load the wording, since new fields come
    with no field access.
- `permissionsets/WCF_Member_Service` — the member classes (`WCF_MemberApi`, `WCF_MemberHandler`,
  `WCF_MemberCheckin`) and nothing else. For the service user only.
- `permissionsets/WCF_App_User` — Apex class access, plus read on the anonymous session ratings
  (`Session_Feedback__c`: Cohort, Week, Overall Rating; never `Rater_Key__c`). Assign to every staff user of the app.

## Fields and values the app needs (add before deploying the classes)
Not in this repo as metadata; add them by hand (or Tooling API) in the sandbox, then in Production.
- `WCF_Outreach__c.Reason__c` (restricted picklist): add the value **Call Request** ("Ask WCF to call me" in the
  member app). It shows in staff My Work under "Asked for a call" and in the open-outreach lists.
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
