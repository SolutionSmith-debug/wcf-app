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
  `WCF_MemberKnowledge`, `WCF_MemberTraining`, `WCF_MemberPostClass`) and nothing else. For the service user only.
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

## Handler training (modules and quizzes)
For anyone matched with a dog (Recipient on a Placement that is Pending or Active).
- Objects: `WCF_Training_Module__c` (one per module: course, number, title, pass mark, which module opens it, the
  signed acknowledgment text and its version; the Resiliency weekly knowledge checks use the same objects with
  Course "Resiliency", and handler training never shows those), `WCF_Quiz_Question__c` (child of a module: multiple choice,
  true or false, or written answer with a marking guide), `WCF_Quiz_Attempt__c` ("Quiz Try": one per submit,
  answers as JSON, up to two written answers with their marks), `WCF_Module_Progress__c` (one per person and
  module: opened early by a trainer, passed on, acknowledgment signed). Progress key `<18-char Contact Id>-<18-char module Id>`.
- `classes/WCF_Training.cls` — the rules, shared by both endpoints and the trigger: who is a handler, which
  modules are open (Module 0 first always; then each module's "Unlock After", or opened by a trainer),
  pass marks rounded up, 24 hours between tries, marking. Choice questions are marked at once; a try with
  written answers stays "To mark" until a trainer gives points, unless the result is already certain.
- `triggers/WCF_QuizAttemptTrigger` — checks written points (whole number, 0 to the question's points),
  works out the total and result when a trainer marks a try (in the app or in Salesforce), and keeps
  each person's "Passed On" date right.
- `classes/WCF_MemberTraining.cls` — `/services/apexrest/wcftraining/v1/*` for the member side, through the
  service user (contact from the app's session): the module list, one module (its files, the quiz without
  answers, the latest tries with topics to review, the right answers only after passing), a file, submit a
  quiz, sign the acknowledgment.
- `classes/WCF_AppTraining.cls` — `/services/apexrest/wcftrain/v1/*` for staff, `with sharing` + USER_MODE:
  tries waiting to be marked, every handler's modules, one try with the marking guide, give marks, open a
  module early.
- `permissionsets/WCF_Training_Staff` — trainers: edit modules and questions, read every handler's progress
  and tries, give written marks, open a module early. Never delete. Tabs "Training Modules" and
  "Quiz Tries". Progress and tries are Public Read/Write so trainers can mark records the service user
  owns without Modify All (which would need Delete); only people with this permission set (or admins)
  can open those objects at all, so do not grant them in any other permission set.
- Tests: `WCF_MemberTrainingTest`, `WCF_AppTrainingTest`.

Deploy order: objects (module, question, progress, try), `WCF_Training`, trigger, `WCF_MemberTraining`,
`WCF_AppTraining`, the tests, then the permission sets and tabs. Then:
1. Assign `WCF_Training_Staff` to each trainer (and the admin who loads content).
2. Load the modules and questions as records (the quiz bank is WCF's licensed training material: never in this
   repo). Modules: Course "Handler Training", `Key__c` `HT-<number>`. Questions find their module through
   `Module__r.Key__c`; their `Key__c` is `<module>-<question>`, e.g. `0-24`.
3. Attach each module's handbook chapter, slides and handouts as Files on the module record (PDF, PNG or JPG,
   under 4 MB each). Handlers can open them once the module is open to them.
4. Module 0's acknowledgment: fill `Ack_Text__c` and `Ack_Version__c`. Changing the version asks everyone to
   sign again before Module 1 opens.
Trainers mark written answers in the app (Handler training page) or on the Quiz Try record in Salesforce.

## Resiliency weekly checks
3 to 5 questions after each of the seven sessions, with the right answer and why. Seth, Dec 21 2026: required to
finish the course; members see "3 of 4 right". Done = every question of the week answered once, any score;
another go is allowed any time.
- Built on the handler training records: each week is a `WCF_Training_Module__c` with Course "Resiliency",
  Number = week, Pass Mark 0, Key `R-1` to `R-7`, Title = the week's title as members see it (keep it the same as
  `WCF_SessionReminderJob.WEEK_TITLES`); its questions are `WCF_Quiz_Question__c` (multiple choice or
  true or false only, 1 point each, Key `R<week>-<n>`). Marked by `WCF_Training.mark`. A try is a
  `WCF_Quiz_Attempt__c` with Status "Done" and `Enrollment__c` set, so a person who takes the course again starts
  fresh. A week whose module is inactive or has no questions isn't offered and holds nobody back, so keep a
  week's module inactive until WCF has approved its questions.
- `classes/WCF_MemberKnowledge.cls` — `/services/apexrest/wcfknowledge/v1/*` through the service user: every
  week and where the member stands (`checks`), one week's questions without answers and their latest try with
  every right answer and why (`check`), send a check (POST `check`). A week opens on its session's date (Eastern
  time); every week is open once the class is finished. Keeps `Program_Enrollment__c.Knowledge_Checks_Done__c`.
  `WCF_MemberKnowledge.held(enrollmentIds)` = whose certificate waits for weekly checks.
- Fields: `Cohort__c.Knowledge_Checks_Required__c` (tick only for cohorts whose members use the app; classes
  run by website and email are never held up), `Program_Enrollment__c.Knowledge_Checks_Done__c`,
  `WCF_Quiz_Attempt__c.Enrollment__c`, and the "Done" value of `WCF_Quiz_Attempt__c.Status__c`.
- Test: `WCF_MemberKnowledgeTest`.
- Certificates: the certificate sender (`WCF_CertificateSender`, kept with the post-class certificate code, not in
  this repo) skips `held()` enrollments without stamping them. A daily scheduled job, `WCF_CertificateSweep` (kept
  with it), sends the ones no longer held, for Completed cohorts with the box ticked only. It is a schedule run as a
  staff admin, not a trigger: a trigger would run as the member service user, which can't build the certificate
  (found in the sandbox test). Deploy those after this class, then schedule the sweep once.
- `permissionsets/WCF_Weekly_Checks_Staff` — staff who tick `Knowledge_Checks_Required__c` on a cohort and read
  `Knowledge_Checks_Done__c`. Reading the tries and answers needs `WCF_Training_Staff` (which now also reads
  `WCF_Quiz_Attempt__c.Enrollment__c`).
Deploy after the handler training pieces: the three fields, `WCF_MemberKnowledge`, the test, then the
`WCF_Member_Service` and `WCF_Weekly_Checks_Staff` permission sets. The question text is WCF's course material:
load it as records, never in this repo.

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

## Staff approvals and board review
From WCF's Asynchronous Board Review template and the Dec 21 2026 leadership review. Review is not authorization:
nothing here approves, votes or signs for the board. The rules live in triggers, so they hold for the app and for
anyone editing records in Salesforce.
- Staff approvals:
  - `objects/WCF_Decision_Authority__c` — who decides each kind of request (group message, program or marketing
    claim, service dog operating cost, personal-data export, record merge, system change): approver, alternate,
    second person, staff limit, how long an approval lasts, status (Recommended or Ratified). One active row per kind.
    **Names are entered in Salesforce only, never in this repo.** Leave a kind's approver empty until leadership
    names one: its requests wait "approver not named". Payments are not a kind: all payments are final and the
    app never releases or refunds one.
  - `objects/WCF_Approval_Request__c` — one exact action asked for. What was asked can't change once sent; the
    asker can't approve it; over the limit it can only go to the board ("Awaiting board" makes a draft board item).
  - `classes/WCF_Approvals.cls` (trigger rules), `WCF_AppApprovals.cls` (`/services/apexrest/wcfapprovals/v1/*`,
    with sharing, USER_MODE), `WCF_AppApprovalsTest.cls`; triggers `WCF_ApprovalRequestTrigger`,
    `WCF_DecisionAuthorityTrigger`.
  - `permissionsets/WCF_App_User` now also grants the two classes, asking for approvals and reading the authority
    table. `WCF_Approvals_Admin` edits the authority table (leadership or an admin).
- Board and committee review:
  - Objects: `WCF_Board_Seat__c` (the verified roster), `WCF_Board_Cycle__c` (one review, Board or Committee,
    dates in UTC, release checks, Chair sign-off, frozen packet fingerprint and PDF file id), `WCF_Board_Item__c`,
    `WCF_Board_Revision__c` (every wording kept), `WCF_Board_Recipient__c`, `WCF_Board_Note__c` (private to the
    director who wrote it, the Secretary, the Chair and the staff contact), `WCF_Board_Disclosure__c` (that a
    conflict exists and its disposition, never the details), `WCF_Governance_Doc__c` and
    `WCF_Governance_Execution__c` (the register: D01–D15, S01–S05 and policies, and each seat's receipt,
    acknowledgment and signature).
  - `classes/WCF_Board.cls` (trigger rules), `WCF_BoardShare.cls` (the few steps that need system access: Chair
    sign-off, read receipts, note status, sharing a review with its recipients, director access checks),
    `WCF_AppBoard.cls` (`/services/apexrest/wcfboard/v1/*`), `WCF_AppBoardTest.cls`; triggers `WCF_Board*Trigger`
    and `WCF_Governance*Trigger`.
  - Permission sets (each with its custom permission): `WCF_Board_Secretary`, `WCF_Board_Chair`,
    `WCF_Board_Responder` (the staff contact who answers questions), `WCF_Board_Director` (board-only; for
    directors' own logins later).
  - The Worker builds the attendee PDF, its SHA-256 fingerprint and the wording versions at issue; Salesforce keeps
    the PDF as a File and refuses an issue whose fingerprint doesn't match. Official minutes and signed consents stay
    where WCF keeps them; items only link to them.
  - Director sign-in is off twice: the Worker's `BOARD_DIRECTOR_SIGNIN` var (`"0"` in `wrangler.jsonc`) and, per
    seat, the Secretary's access check (`Access_Verified_On__c`), which passes only for a login that reaches the
    board area and nothing else. Open it only when board-only permissions and licenses are verified.
- Deploy order (LetterFix first): custom permissions, the objects and fields, `WCF_Approvals`, `WCF_Board`,
  `WCF_BoardShare`, the triggers, `WCF_AppApprovals`, `WCF_AppBoard`, the tests, then the permission sets
  (`WCF_App_User` last). Then, in Salesforce: authority rows for each kind (approvers only once named), the roster
  seats, and assign the Secretary, Chair and responder permission sets to the people in those roles.
