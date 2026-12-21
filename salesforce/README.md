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
- `classes/WCF_MemberApplication.cls` + `WCF_MemberApplicationTest.cls` — `/services/apexrest/wcfmemberapply/v1/*`:
  a member's own service dog application (draft, files, waiver code, payment, sending). Same triggers after that as
  the web form's applications.
- `classes/WCF_MemberApplicationReports.cls` — sends the full PDF report for those applications every 15 minutes.
  An administrator starts it once: `WCF_MemberApplicationReports.start();`
- `objects/` — `WCF_App_Draft__c` (unsent applications), `WCF_Application_Health__c` (health and disability answers,
  apart from the application) and new fields on `WCF_Program__c` and `WCF_Reference__c`.
- `permissionsets/WCF_Service_Dog_Health` — read the health answers. Service dog staff only.
- Static resource `WCF_DogApplicationForm` (JSON) — the questions and agreements. Kept in Salesforce, not in this
  repository. `src/lib/form.ts` describes its shape.
- `permissionsets/WCF_Member_Service` — the two member classes and nothing else. For the service user only.
- `permissionsets/WCF_App_User` — Apex class access. Assign to every staff user of the app.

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
