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
  and last initial only (plus the File Id of their profile photo, see below), new interest forms marked for the app (`interest`, with the results page's numbers
  from `WCF_PublicResults` for the reply), and whether someone still has the first questions to answer and may be emailed (`intake`, `newcomers`). Reads `npsp__Deceased__c` and `Contact.Interest_Status__c`. Uses `WCF_AppApi`, `WCF_TrackChecklist`, `WCF_Outreach`, and the week titles and workbook
  link from `WCF_SessionReminderJob` and `WCF_ParticipantEmail`, so the app says what the emails say.
  Its only writes: `POST call` (a "Call Request" outreach, one waiting per person, with an optional note), `POST phone` (their own
  number, on `Contact.MobilePhone`; a different one that was there moves to Other Phone when that is empty, and a yes to texts ends),
  `POST zoom-tested`, `POST accounts` and `POST rate` (an anonymous session rating in `Session_Feedback__c`).
- `WCF_Outreach__c.App_Invite_On__c` is when `WCF_Outreach` (not in this repo) handed an interest form to the app, in place of its own questionnaire email. It does so
  only while the custom label `WCF_Intake_In_App` is exactly `on`, never for someone the service dog process added, who opted out of email or has no address.
  The label, that class and the flow `WCF_Intake_Reminders` (which reads the same label) must be in the org before this class is useful.
- `Contact.App_Account_On__c` is the day someone made their app account, told by the app (`POST accounts`, up to 50 at a time, saved once and never changed). `newcomers` lists who of them
  came into Resiliency since a day. Three parts that aren't in this repo read the field while the label is `on`: `WCF_ServiceDogResiliencyBridge` (the email after a service dog application),
  `WCF_ResiliencyPrereqReminder` (the weekly one, with its own label `WCF_Weekly_Intake_Reminder`, `off` stops it) and the flow `WCF_Intake_Reminders`. Save the field and `WCF_MemberApi` before them. The field
  needs no access in any permission set: those parts and `WCF_MemberApi` run in system mode. A merge keeps it, because the record with the account is the one that stays.
- The note on a call request is `WCF_Outreach__c.Member_Note__c`, never `Details__c` or `Log__c`: those go into staff emails and to agents.
  `WCF_AppApi` reads it as the signed-in user, so the field, its read access in `WCF_App_User`, and the classes `WCF_AppApi` and
  `WCF_MemberApi` go in one deploy. Without the access, staff Home and Participants fail.
- Saving once: `classes/WCF_SaveOnce.cls` and `Save_Key__c` (unique) on `WCF_Practice_Session__c`, `WCF_Handler_Upload__c`,
  `WCF_Workout_Log__c`, `WCF_Workbook_Entry__c`, `WCF_Time_Entry__c`,
  `WCF_Approval_Request__c`, `WCF_Board_Note__c` and `WCF_Board_Disclosure__c`, and `Last_Try_Key__c` on `WCF_Outreach__c`. The app sends a random key with a
  save; when the answer was lost and it is sent again, the record made the first time comes back. The key starts with the
  person's own Id. Only Apex reads these fields, past field access, so no permission set names them. Deploy the fields and the
  class first, then `WCF_AppApi`, `WCF_AppReach`, `WCF_MemberHandler`, `WCF_MemberFitness`, `WCF_MemberWorkbook`, `WCF_TimeEntries`, `WCF_AppTime`,
  `WCF_AppApprovals`, `WCF_AppBoard`, and only then the Worker.
  `GET wcfmemberhandler/v1/stored?key=` says whether any record names a file in the app's storage: the daily run asks before
  it deletes one whose record nobody could confirm.
- Dog handlers' uploads (training photos and videos, dog expense receipts, dog records):
  - `objects/WCF_Handler_Upload__c` — one record per upload: handler (Contact), dog, placement, kind,
    category, date, amount, store, the handler's note, file name/type/size, where it is stored, whether
    staff have seen it, and whether the receipt details were filled in by the reader and then changed.
    Private sharing. Receipts and dog records are Salesforce Files on the record, linked to the
    handler's Contact and the dog. Photos and videos are in the app's R2 bucket (`Storage_Key__c`).
  - `classes/WCF_MemberHandler.cls` + `WCF_MemberHandlerTest.cls` — `/services/apexrest/wcfmemberhandler/v1/*`
    for the member service user (`without sharing`, Contact always from the app's session). A handler is
    the Recipient on a Pending or Active Placement that has a dog.
    `expenses` gives every receipt dated in a year or quarter for the handler's own tax report; it needs no open
    Placement, and says `more` instead of sending a short list. Deploy it before the Worker that asks for it.
  - `classes/WCF_AppHandler.cls` + `WCF_AppHandlerTest.cls` — `/services/apexrest/wcfapphandler/v1/*` for the
    staff "Handler uploads" page (`with sharing`, USER_MODE; only the "seen" mark and deleting a photo
    or video (`POST remove`, the same role) are made past sharing, because uploads are Private and staff own none).
  - `permissionsets/WCF_Handler_Uploads` — read the uploads, mark them seen, and delete a photo or video in the app. Assign to staff who work with
    handlers (with `WCF_App_User`).
  - Deploy order: the object and its fields, `WCF_MemberHandler`, `WCF_AppHandler`, the tests, then the
    permission sets. Cloudflare: create the bucket once (`wrangler r2 bucket create wcf-app-handler-media`)
    and keep the `MEDIA` binding in `wrangler.local.jsonc`.
  - Dog record reminders: `Due_On__c` ("Next Due", Date) and `Due_For__c` ("What Is Due", Text 80) on
    `WCF_Handler_Upload__c`, set only on dog records. The member's `me` answer carries their dog records
    (`records`) so the app shows reminders 30 days before and after a record falls due; a newer record of the
    same kind (category and what is due) for the same dog ends it. `GET due?day=` (member service user) lists
    handlers with a record falling due 30 or 7 days after that day, or the day before, with the Contact's
    Email; the app's daily run checks each one again and emails only when that address is the one the
    member signs in with. Staff: `GET due` on `WCF_AppHandler` (the "Dog records coming due" list on
    Handler uploads).
  - Training log: `objects/WCF_Practice_Session__c` — handler (Contact), dog, placement, day, minutes (1 to
    300), skills (restricted multi-select; edit the values in Setup to change the list handlers pick from),
    the handler's note. Private sharing. Member routes `GET practice`, `POST practice`, `POST practice/remove`
    (the handler's own, for 14 days); staff `GET practice?weeks=1..26` (the "Handler training logs" page).
    `WCF_Handler_Uploads` gives staff read and View All on it.
  - Where they trained and the weather there (Seth and A.J., Dec 28 2026): 16 optional fields on `WCF_Practice_Session__c`, from Start Time and
    Place to Weather Reading Taken. The app looks the weather up at the National Weather Service and sends it with `POST practice`;
    `WCF_PracticePlace` checks every value and reads it back. Staff see the fields in Salesforce only. `GET record?from=&to=&notes=1` on
    `WCF_MemberDogTag` gives the same for the training history PDF. Deploy order: the fields, `WCF_PracticePlace` together with
    `WCF_MemberHandler`, `WCF_MemberDogTag`, their two tests, then the permission set `WCF_Handler_Uploads`. No new class access: the
    member service user already runs both. Deploy Salesforce before the app, or a practice saves without its place.
  - Commands on the practice log (Seth, Dec 23 2026): `objects/WCF_Command_Level__c` holds how often a handler says a dog does
    a command when asked (0 to 100, 100 is proficient), one record for each handler, dog and command, with history on the
    number. `POST practice/level` sets it; staff see it on "Handler training logs". `objects/WCF_Command_Lesson__c` is what a
    command's name links to: a record named exactly as the command, with its lesson (the same JSON as a module's), Show to
    Handlers once it's approved, and the module and part that are about it. A command with no record still opens a page that
    says the lesson isn't there yet. `WCF_Training_Staff` adds and edits these. After a deploy, add Crate (module 0, part 20),
    Public places (3, 11) and Handling and grooming (6, 2). Lesson text never goes in this repo.
    About, and the YouTube video's id, title and maker, are what a command's page opens with; handlers see them once About and
    Video Approved is ticked, and in a sandbox before that, marked as a draft.
  - A dog's photo: `classes/WCF_DogPhoto.cls` (no route; `WCF_MemberHandler` and `WCF_AppHandler` call it at `dog-photo`). A File titled
    "Dog photo (WCF app)" on the Dog. Deploy it before those two classes. Delete the File to take a photo down.
  - A dog's name (Seth, Dec 30 2026): its handler changes it (`WCF_MemberHandler` `POST dog-name`). `Dog__c.Earlier_Names__c` keeps each name before with its last
    day, and the dog's staff page shows it. Deploy the field first, then `WCF_MemberHandler`, `WCF_AppDogs`, their tests and `WCF_Handler_Uploads`.
  - Heats, lab results and family (Seth and A.J., Dec 24 2026): `objects/WCF_Dog_Heat__c` is one heat a handler or staff marked: the dog,
    who marked it, the day of the first signs, what was seen, a note, and whether staff have seen it. `objects/WCF_Dog_Test__c` is one
    line of a lab result, under its upload: what was tested for and what the paper says, with its unit and range
    (Dec 28 2026). Two new values in `Category__c`: Lab result and Travel form. `classes/WCF_DogHealth.cls` holds the rules both sides share (one heat
    in six weeks, none for a male dog). `WCF_MemberDogHealth` (`/services/apexrest/wcfmemberdoghealth/v1/*`) is the member service user's:
    a handler's own dogs, heats and papers. `WCF_AppDogs` (`/services/apexrest/wcfappdogs/v1/*`) is the staff Dogs pages: every dog, one
    dog with its handlers, heats, papers and family. The family comes from the litters: a dog's parents are its litter's Sire and Dam, so
    setting them sets them for the whole litter. The list carries each dog's litter and parents, which the Family tree tab draws. Whoever may mark a heat seen (`WCF_Handler_Uploads`) may add heats and set parents.
    Deploy order: the two objects and the Category values, `WCF_MemberHandler`, `WCF_DogHealth`, `WCF_MemberDogHealth`, `WCF_AppDogs`,
    `WCF_AppTodo`, `WCF_BoardShare`, the tests, `WCF_Handler_Uploads`, then class access for the two routes.
  - DNA reports (Seth and A.J., Dec 28 2026): `objects/WCF_Dog_DNA__c` is one report for each dog, typed by staff (`WCF_Handler_Uploads`): breeds and
    health markers as lines of text, the inbreeding number, and whether it confirms the parents on record. `WCF_DogHealth` holds the rules, `WCF_AppDogs`
    saves and removes it, `WCF_MemberDogHealth` gives the handler the breeds, markers and inbreeding number. New `Category__c` value: DNA report.
    Deploy order: the object, the fields on `WCF_Dog_Test__c` and the Category value, `WCF_Labs`, then the dog classes, tests and `WCF_Handler_Uploads`.
  - Nutrition handbook (Seth, Dec 30 2026): `classes/WCF_DogHandbook.cls` reads three static resources: `WCF_DogHandbook` (JSON, the text in the lesson format: `v`, and `steps` with `kicker`, `title` and
    `notes`), `WCF_DogHandbookPdf` (PDF) and `WCF_DogFeedingWorkbook` (Excel). They are WCF's own, so they are in Salesforce and the project files, never in this repository. Added by hand in each org (Setup, Static
    Resources, private cache); a new version replaces the file under the same name. `WCF_MemberHandler` `GET handbook` and `handbook/file` answer for someone with a dog placed with them, `WCF_AppDogs` the same for
    whoever can see dogs. No fields and no permission set: the class runs without its own access rule because the two routes check who asks. Without the text the app shows no handbook.
    Deploy order: `WCF_DogHandbook`, then `WCF_MemberHandler`, `WCF_AppDogs` and their tests; the three resources before or after, in any order.
  - Feeding tracker (Seth, Dec 30 2026): `objects/WCF_Feeding_Plan__c` is a dog's feeding plan from the day it starts (`Details__c` and `Supplies__c` are JSON the app wrote and checked) and
    `objects/WCF_Feeding_Day__c` one day of the log, with the target and the food's calories of the plan in force on that day. `Handler__c` is who kept it, and blank means WCF did, for a dog in its care.
    `classes/WCF_DogFeeding.cls` holds the rules for both sides: one plan for each start day, one line for each day, 120 days back at most, never a day to come. `WCF_MemberDogHealth` `feeding` is a handler's own for the
    dogs placed with them; `WCF_AppDogs` `feeding` gives staff WCF's own to change and each handler's to read, never what a handler pays. `WCF_Handler_Uploads` can read both objects and edits neither; the class saves.
    Deploy order: the two objects, `WCF_DogHealth`, `WCF_DogFeeding`, `WCF_MemberDogHealth`, `WCF_AppDogs`, `WCF_BoardShare`, their tests with `WCF_PersonMergeTest`, then `WCF_Handler_Uploads`. No new class
    access, no records to load.
  - Feeding tracker, the next part (WCF's second workbook, Dec 31 2026): `WCF_Feeding_Plan__c` gets `Revision__c` (what a page has to name before it can change a plan) and `Steps__c` (JSON: what the plan
    said before each time it was put right). `WCF_Feeding_Day__c` gets `Entries__c` (JSON: each feeding) and `Open__c` (the day
    isn't over). `objects/WCF_Dog_Food__c` is the library of foods: the label's numbers in `Details__c`, a new `Version__c` when they change, and `History__c`. `classes/WCF_DogFoods.cls` keeps it. `WCF_AppDogs` gets
    `feedings` (where every plan stands) and `foods`. Nobody at WCF answers a handler's plan (Seth, Dec 31 2026: "No WCF review"): the fields `Review__c` and `Asked_On__c`, which held that for a day, are still in LetterFix and
    Production, empty of use, and can be deleted in Setup.
    Deploy order: `WCF_Dog_Food__c`, the four fields, `WCF_DogFoods`, `WCF_DogFeeding`, `WCF_MemberDogHealth`, `WCF_AppDogs`, `WCF_BoardShare`, their tests, then `WCF_Handler_Uploads`. No new class
    access. The library starts empty: staff add foods on Dogs > Food library. Plans made before this read "Still to fill in" until someone adds the kind of food and whether it is complete.
  - Training record on a dog's page (Seth, Dec 28 2026): `WCF_AppDogs` `/training` reads `Evaluation__c` (every result), `Training_Record__c`, command
    levels, the training log and, for whoever holds `WCF_Training_Staff`, the modules its handlers passed. `WCF_Handler_Uploads` now reads the two
    older objects, without scores or notes. Deploy: `WCF_AppDogs`, its test and `WCF_Handler_Uploads` together. No new objects or class access.
  - Deploy order for these: the two fields and the Practice Session, Command Level and Command Lesson objects, the classes, the tests, then
    `WCF_Handler_Uploads`.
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
- `classes/WCF_AppTools.cls` + `WCF_AppToolsTest.cls` — `/services/apexrest/wcfapp/v1/tools/*` for staff, with sharing
  and USER_MODE: the quick search key (`POST find`: people, cohorts, dogs), "since you were last here" (`since?at=`,
  counts and a few names; the app keeps the time), one person's timeline (`timeline?id=`: forms, check-ins handed in
  and due, class, certificate, service dog, follow-up log lines, emails sent, and through `WCF_PersonActivity` event
  sign-ups, volunteer hours and, for `WCF_Development` holders only, gifts as `WCF_Giving` sorts them; never scores,
  answers or removal reasons), service dog stage moves from the board (`GET`/`POST stage`: only into Interview, Board Review or Approved/Placed, only
  from a submitted application in review, reason required and kept on a completed Task on the Contact; needs edit on
  the program's stage and create on Task) and a ready-to-mail binder's address for the app's USPS check
  (`address?id=`, read only). Same safety rules as `WCF_AppApi` (flags for responders only, never one's own record).
  Deploy order: after `WCF_AppSafety`, `WCF_AppViews`, `WCF_AppPostClass`, `WCF_AppEvents`, `WCF_Giving` and
  `WCF_PersonActivity`; then add `WCF_AppTools` to the WCF App User permission set.
- `classes/WCF_Participants.cls` + `WCF_ParticipantsTest.cls` — `GET /services/apexrest/wcfapp/v1/participants` (routed by `WCF_AppApi`, no
  parameters) for the staff Participants page: everyone in a program by the rule of `WCF_MemberEvents.inProgram`, each once, with their interest
  status and dates, classes and service dog stage. With sharing, USER_MODE, each part on its own: one this person can't read is named in
  `closed`. Resiliency track and leadership only. Never a score, answer, note or flag. Deploy order: with `WCF_AppApi`, after `WCF_AppViews`.
- `classes/WCF_AppPath.cls` + `WCF_AppPathTest.cls` — `GET /services/apexrest/wcfapp/v1/path/steps`, no parameters, for the
  staff "Where people drop off" page (with sharing, USER_MODE, read only): how many people get from the interest form to
  an invitation, the intake, a class and the end of it, the days between, how long until staff first reached or tried
  each request, seats per class, check-ins answered, and the same steps for service dog applications. Counts and days
  only: no names, Ids of people, staff names, scores or reasons, nothing worked out for fewer than 5, and the high-risk and
  check-in follow-ups are never read. The first try comes from the `Log__c` lines of `WCF_Outreach__c`; how far a closed dog
  application got comes from the stage-move Tasks of `WCF_AppTools` and `WCF_Program_Removal__c.Prior_Status__c`. A part the
  signed-in person can't read comes back as `available: false`. Never reads `WCF_Seat_Offer__c`.
  Deploy order: after `WCF_AppTools`; the class, its test, then add it to the WCF App User permission set.
- `classes/WCF_AppAttendance.cls` + `WCF_AppAttendanceTest.cls` — `/services/apexrest/wcfapp/v1/attendance/cohort?id=`
  for staff (Resiliency page), with sharing and USER_MODE: each night of one cohort from `Attendance__c`
  (present / part / missed, as `ZoomEventProcessor` filed them from Zoom), each make-up's progress (`WCF_Makeup`) and
  each week's `Makeup_Video__c` (not uploaded / waiting for approval / approved / links sent). A past night with no
  rows at all is "no data", never "missed" (a silent Zoom feed). Never reads the worksheet answers, the make-up token,
  watched segments, Zoom participant ids or `Zoom_Event__c`. Needs the org's existing Zoom/make-up objects only.
  `POST attendance/recording {"id","approved"}` ticks or unticks Approved on a `Makeup_Video__c`, until its links are
  out, for whoever may edit Approved there; only they are told the recording's address. `WCF_App_User` opens the class
  and nothing it reads: the fields come with `WCF_Track_Resiliency` (see "Staff access by track"). Before Production,
  check the sharing setting of `Attendance__c` and `Makeup_Video__c`: rows the processor creates belong to the site's
  automated user, so a staff member without View All sees them only if the sharing setting allows it.
- `classes/WCF_MemberAttendance.cls` + `WCF_MemberAttendanceTest.cls` — `/services/apexrest/wcfmember/v1/attendance/mine?contact=`
  (a longer mapping, so it wins over `WCF_MemberApi`'s) for the member service user, read only: one member's own
  nights in the class My class shows (there / joined part / missed / nothing recorded) and, for Weeks 1 to 6, where
  their make-up stands (done / open / coming / closed). The same "no rows for anyone that night is no data, never
  missed" rule as `WCF_AppAttendance`; tonight's session is left out until they are marked present. Runs without
  sharing, like `WCF_MemberApi`. Never minutes, join or leave times, the worksheet, the make-up token, the outcome
  wording, or anyone else's rows: the one thing read about the rest of the class is which nights have any row.
  Needs the org's existing Zoom/make-up objects and `WCF_Makeup` only. Deploy the class and its test, then add the
  class to `WCF_Member_Service`.
- `classes/WCF_MemberMakeupLink.cls` + `WCF_MemberMakeupLinkTest.cls` — `POST /services/apexrest/wcfmember/v1/makeup-link/send`: "Email me my
  link" on My steps. Sends a member's own open make-up email again through `WCF_Makeup.email` (which lives in the org, not here), with leadership
  copied as the first time. The link never comes back to the app, and nothing on the make-up changes.
- Resiliency check-ins in the app (the intake and every follow-up), writing the same Assessment Result as the
  website Forms 13 and 33:
  - `classes/WCF_MemberCheckin.cls` — `/services/apexrest/wcfmembercheckin/v1/*` for the member service user:
    `form` (the check-in open for that member now, its wording, their saved answers), `draft` (keep answers so
    far), `submit` (hand it in). Contact always from the app's session; the wave must be the one open for them.
    `submit` also answers `support`: true when the answers meet `AssessmentInterpretationService.checkHighRiskProfile`, the
    rule `WCF_Outreach` makes a high-risk follow-up with, and the app then shows the approved support words. The same check-in
    sent again within the hour (its first answer was lost) gets the same answer and changes nothing. `past` gives the person's
    own past check-ins with the results letter emailed for each (`Participant_Interpretation__c`, only once `Interpretation_Status__c`
    is Success) and the short course lessons: `WCF_Form_Text__c` records `lesson.<name>.title`, `.week` (1 to 7), `.areas` (the
    letters' area names, commas between them) and `.body` ("## " starts a heading, "- " a list line). The lessons are WCF's course
    material, kept outside this repo; with none loaded the app shows no Lessons tab.
  - `classes/WCF_CheckinScoring.cls` — every score and category, worked out as the website forms do (their
    calculation fields and connector formulas, read Dec 21 2026). Blank answers count 0, as there.
  - `classes/WCF_CheckinProcessor.cls` + `triggers/WCF_CheckinSubmitted.trigger` — turns a handed-in check-in
    into the Assessment Result (and, for the intake, the Contact's consent/veteran/branch answers and the
    Resiliency program record, as connector 20 does). A failure keeps the answers, marks the draft Failed and
    opens a `WCF_Form_Error__c`; `WCF_CheckinProcessor.retry(draftId)` hands it in again. A batch stops at 60% of any
    Salesforce limit and hands the rest in again, because passing one loses the whole batch (30 fit and 31 didn't, Dec 25 2026).
    `again()` hands in whatever is still Submitted after 15 minutes: the app's hourly check asks for it through
    `WCF_ChatAlerts`, so there is no job to schedule.
  - `objects/WCF_Form_Text__c` — the wording members read (questions, choices, instructions, consent), one
    record per key such as `checkin.pcl5.q1`. **The questionnaires are licensed: their wording is loaded into
    each org from a private file and never committed here.** Missing wording = no check-in offered.
  - `objects/WCF_Checkin_Draft__c` — answers so far (cleared once saved as an Assessment Result).
  - `objects/WCF_Checkin_Submitted__e` — platform event, published after commit.
  - `classes/WCF_CheckinTest.cls` — tests (made-up wording).
  - **Each org, after deploying:** a Platform Event Subscriber Configuration for the trigger
    `WCF_CheckinSubmitted`, batch size 1, running as the same user the website forms' Salesforce connector
    uses, so the high-risk alert, results letter and flows run as they do for a website form. Not kept here
    because it names a user. **Then suspend and resume the subscription** (Setup > Platform Events > Check-In
    Submitted > Subscriptions > Manage): a trigger that was already subscribed keeps running as Automated
    Process until then, and the results letter fails as that user. Check the first Assessment Result shows the
    configured user as Created By. Then load the wording.
  - Deploy order: the three objects, `WCF_CheckinScoring`, `WCF_MemberCheckin`, `WCF_CheckinProcessor`, the
    trigger, `WCF_CheckinTest`, then the permission sets.
  - Going live: the app refuses a check-in once its wave is done, but the website forms do not check. Switch
    the check-in invitation and reminder emails to the app's Check-in page when members start using it, so
    nobody hands in the same check-in twice.
  - `permissionsets/WCF_Checkin_Staff` — for staff who look after check-ins: edit the wording, see drafts that
    are waiting or failed (not the answers in them). Also needed to load the wording, since new fields come
    with no field access.
- Members' profile photos (Seth, Dec 23 2026: no account opens without one, so the app saves the photo first;
  staff see it, and so do the people who see the member's name: classmates, and graduates once both have finished):
  - `classes/WCF_MemberPhoto.cls` + `WCF_MemberPhotoTest.cls` — `/services/apexrest/wcfmemberphoto/v1/*` for the
    member service user (`without sharing`, Contact always from the app's session): `me` (has a photo?), `photo`
    (their own; `POST` replaces it), `remove` (not used by the app since Dec 23 2026), and `peer` (another member's
    photo, only while `WCF_MemberApi.canSee` says that person is on one of their lists).
  - The photo is a Salesforce File titled **Profile photo (WCF app)**, a JPEG of about 50 KB, linked to the
    Contact (shows in the Contact's Files). No new object or field. Replacing or removing one deletes the old File
    for good. **Staff take a photo off the app** by deleting the File, or by removing it from the Contact
    (only a File still linked to the Contact counts). A File staff add with that exact title becomes the photo if
    it is a JPEG of 1 MB or less.
  - `WCF_MemberApi`'s `classmates` and `graduates` lists carry each person's photo File Id (`photo`); the app
    swaps it for a ref of its own before any browser sees the list, and checks the picture again on the way out.
  - Deploy order: a stub `WCF_MemberPhoto` (it and `WCF_MemberApi` use each other), then `WCF_MemberApi`,
    `WCF_MemberPhoto`, both tests, then `WCF_Member_Service`.
- Journey bar, "Test your Zoom", WCF events and "Give back" (Seth, Dec 21 2026: every free item from the research doc):
  - `WCF_MemberApi`'s `home` carries a `stage` per program for the journey bar on My steps (Resiliency from
    `WCF_TrackChecklist`'s state: interest, invited, waiting, class, finished; service dog from the four plain steps:
    applying, review, interview, decision, where a decline reads as review, like the steps) and, for Resiliency, the
    30-Day and 60-Day check-ins (`followUps`: wave and done/open/later/closed only). `intakeOpen` is true for anyone coming into
    Resiliency whose intake can be filled in now, also before `Intake_Invited_On__c` is set: To do and the bar go by it.
  - `POST zoom-tested` on `WCF_MemberApi`: the member says Zoom's test meeting worked. Stamps the new field
    `Program_Enrollment__c.Zoom_Tested_On__c` (Date) on their current, unfinished enrollment, first day only.
    `WCF_AppViews` shows it on the Resiliency roster (its own query, so staff without the field still get the roster).
  - Graduates' events and "Give back" moved to `WCF_MemberEvents` (below), which is for every account.
  - Deploy order: the field (with read for `WCF_App_User`; no access needed for the service user, which runs the class
    in system mode), `WCF_MemberApi` + test, `WCF_AppViews` + test, then both permission sets.
    Check the org's flows on Program Enrollment first: the service user now updates it.
- `classes/WCF_MemberApplication.cls` + `WCF_MemberApplicationTest.cls` — `/services/apexrest/wcfmemberapply/v1/*`:
  a member's own service dog application (draft, files, waiver code, payment, sending). Same triggers after that as
  the web form's applications.
  - `POST try` saves the whole application and takes it back, before the card page opens: 409 `cant_save` names the questions.
    It stays at "Registration Started", so no email, outreach or job starts from it. `POST stuck` marks a paid one that won't
    save (`WCF_App_Draft__c.Stuck_Since__c`, `Stuck_Why__c`); going in clears it. `WCF_AppTodo` lists those for service dog staff.
    `POST refused` marks one nobody paid for in the same two fields, still a draft: sent with a waiver code, or tried before the card page, and refused over no question the app can name.
  - Two windows on one application: each change names its window and the newest copy it knew (`tab`, `seen`), kept as `WCF_App_Draft__c.Revision__c`.
    An older window gets 409 `changed`. A call that names no window is taken as before.
- `classes/WCF_FeeWaiverService.cls` + `WCF_FeeWaiverServiceTest.cls` — spends a waiver code when an application is saved, from the app or a web form (called by
  the org's `WCF_ProgramTrigger`, which isn't in this repo). It runs in system mode, written out: at API version 67 and later Apex works as the signed-in user
  unless told otherwise, and the app's service user can open no record, so every application sent from the app with a code was refused (found Dec 31 2026).
  Check any class or trigger on `WCF_Program__c` that is saved at 67 or later the same way. Deploy it with or before `WCF_MemberApplication`, whose test sends one as that user.
- No report is emailed to staff for those applications (Seth, Dec 31 2026: "They will just need to be reviewed in the team room"): `WCF_AppTodo` lists each
  one until someone moves its stage (`dogReviews`). `WCF_MemberApplicationReports` and `WCF_ApplicationReportSchedule` were taken out of this repo then. A deploy
  never deletes a class, so they can still be in an org: never start that job, and stop it where it runs ("WCF app: application reports …").
- `triggers/WCF_ContentVersionTrigger.trigger` — the website form's emailed report starts when a file lands on an application. This trigger leaves out an
  application sent from the app, so a file staff add to one in Salesforce emails nobody. It calls the org's `WCF_ServiceDogApplicationReportService`, which isn't
  in this repo, so it deploys only where that class is.
- `classes/WCF_AppDogReview.cls` + `WCF_AppDogReviewTest.cls` — `/wcfapp/v1/dog-review/*`, the app's application review
  page (Seth, Dec 23 2026). `one` gives the answers without health, the references with their contact log, and the files;
  `health` gives the health answers to people who can read those fields, with the provider's letter and the VA letter
  (`WCF_AppDogReview.HEALTH_FILES`, by the title the form gives them; `one` only counts those two, and `health-file` checks again
  before the app opens one). Salesforce's own sharing still decides who can open a file there. `POST contact` adds one entry to a reference's
  log. Runs as the staff member, and nobody opens their own application. `WCF_AppViews` counts contacted references for the board.
- `objects/WCF_Reference_Contact__c` — one call, email or text with a reference. `WCF_ReferenceContactTrigger` +
  `WCF_ReferenceLog` copy the newest entry to `Contact_Status__c` and `Contact_Status_On__c` on the reference.
  `WCF_Service_Dog_Reviewer` has read and create on this object, read and edit on `Note__c`, and read on those two
  status fields. `WCF_App_User` needs the class.
- `objects/` — `WCF_App_Draft__c` (unsent applications), `WCF_Application_Health__c` (health and disability answers,
  apart from the application) and new fields on `WCF_Program__c` and `WCF_Reference__c`.
- `permissionsets/WCF_Service_Dog_Health` — read the health answers. Service dog staff only.
- `permissionsets/WCF_Service_Dog_Reviewer` — opens the Service Dog page and the application review, health answers included
  (Seth, Dec 23 2026). For staff on no track. Kept here since Dec 23 2026: the version made by hand in the org could also read
  participants' assessment scores on service dog records, which only the score viewer may see. This one can't, and
  `test/staff-access.test.ts` checks it. Deploying it replaces the org's version, so compare the two first.
- `objects/*/fieldSets/PDF_*` — which answers the staff report PDF prints. Deploying a field set replaces its list, so
  compare with the org first. Never add a health field: the PDF is emailed.
- `layouts/` — the health record and reference pages. The program page also needs the 15 new fields (two "Service Dog
  Application" sections) and the health, reference and dog lists; it isn't kept here because deploying a page layout
  replaces the whole page. Field access still decides who sees an answer.
- Static resource `WCF_DogApplicationForm` (JSON) — the questions and agreements. Kept in Salesforce, not in this
  repository. `src/lib/form.ts` describes its shape. The app keeps the application closed until the Worker variable
  `MEMBER_APPLY` is "1"; set it only after all of the above is in that org.
- `permissionsets/WCF_Member_Service` — the member classes (`WCF_MemberApi`, `WCF_MemberApplication`, `WCF_MemberAttendance`, `WCF_MemberDogHealth`, `WCF_MemberMakeupLink`, `WCF_MemberFromWcf`, `WCF_MemberCheckin`, `WCF_MemberEvents`,
  `WCF_MemberForum`, `WCF_MemberHandler`, `WCF_MemberKnowledge`, `WCF_MemberPhoto`, `WCF_MemberPostClass`, `WCF_MemberSignup`,
  `WCF_MemberTraining`) and nothing else. For the
  service user only.
- `permissionsets/WCF_App_User` — Apex class access and a person's own time log and alerts. No program records: those come
  with a track or the person's own profile. Every staff user of the app holds it, by itself or through a track.

## Safety roles and assessment scores (A.J.'s review, Dec 21 2026)
Roles come from permission sets, never names in code. Sandbox first; Production only with Seth's go.
- `customPermissions/` — `WCF_Safety_Lead`, `WCF_Safety_Deputy`, `WCF_Safety_Responder`, `WCF_View_Scores`.
- `permissionsets/WCF_Safety_Lead` (lead + responder), `WCF_Safety_Deputy` (deputy + responder),
  `WCF_Safety_Responder` (staff with a response duty: the high-risk flag and status only, never scores),
  `WCF_Score_Viewer` (view scores in the app: read-only on `Assessment_Result__c` wave, date and the 16 score
  fields; no answers, no edit, no export). Each also needs `WCF_App_User`. The first three also carry View All on
  `WCF_Outreach__c`, which is what lets a responder who is on a track see flagged follow-ups past the track's
  restriction rule (tested Dec 23 2026); the app then still hides the other tracks' ordinary follow-ups.
- `objects/Contact/fields/WCF_Staff_User__c` — Lookup(User) on a participant Contact who is also staff. With the
  Contact's Email matching the User's, this is how the app knows a staff member's own record: they can't open it,
  its flags or its scores, and its high-risk outreach is never routed or assigned to them.
- `classes/WCF_AppSafety.cls` — the rules: who sees high-risk flags (responders and the score viewer), who sees
  scores (the score viewer only, never their own record), `GET scores` (totals and categories only, as the user,
  USER_MODE), routing and the 24-hour backstop. `WCF_AppApi`, `WCF_AppViews`, `WCF_AppReports`, `WCF_AppPostClass`
  and `WCF_AppStaff` call it; staff without a responder role see no high-risk items, tiles, reasons or comparisons.
- `triggers/WCF_SafetyRoutingTrigger.trigger` — before insert on `WCF_Outreach__c`: a new, unassigned, open
  "High-Risk Result" goes to the safety lead (to the deputy when there is no lead or it is the lead's own record),
  with a line in the outreach log. Nothing else is routed.
- `classes/WCF_SafetyBackstop.cls` — Schedulable. A high-risk outreach still "Pending Outreach" 24 hours after it
  opened goes to the deputy once, with a log line, and the lead, deputy and assignee get a "[WCF Internal]" email
  with no name or score, only a button to the app. A backstop, never a response promise. Schedule it hourly:
  `System.schedule('WCF_Safety_Backstop', '0 5 * * * ?', new WCF_SafetyBackstop());`
- `classes/WCF_AppTestRoles.cls` (test helper: synthetic role holders, real holders removed inside tests) and
  `WCF_AppSafetyTest.cls` (routing, hand-off, backstop, claim and log without scores, score viewer only,
  staff-member participant).
- Deploy order: the field, the custom permissions, `WCF_AppSafety`, `WCF_SafetyBackstop`, the trigger, then
  `WCF_AppStaff`, `WCF_AppViews`, `WCF_AppReports`, `WCF_AppPostClass`, `WCF_AppApi`, `WCF_AppTestRoles`, the tests,
  then the permission sets. Needs `WCF_EmailLayout` (staff email shell) in the org.
- After deploy: assign `WCF_Safety_Lead` to the safety lead (needs a Salesforce user first; until then alerts go to
  the deputy), `WCF_Safety_Deputy` + `WCF_Score_Viewer` to the deputy, `WCF_Safety_Responder` to anyone else with a
  response duty. Set `WCF_Staff_User__c` on any staff member's own participant Contact. Schedule the backstop.
- Not done by the app (Salesforce setup, Production with Seth's go): remove score field access and "Export
  Reports" from profiles that shouldn't have them, and field history tracking on the score fields. The existing
  emails that send scores or answers to staff (assessment summary, high-risk alert PDF attachment, weekly
  Resiliency progress summary) stay as they are (Seth, Dec 29 2026), and the app's privacy notices say so in general words.

## Resiliency teams (Dec 22 2026)
Staff build Team Alpha, Bravo and Charlie by drag and drop in the app (Resiliency > a cohort > Build teams). The app only
changes Team on Program Enrollments; the Google side is what Salesforce already does (Oct 2026, built before this app):
`WCF_TeamMidpoint` places Week 1 attendees on the smallest team, and the hourly `WCF_TeamChat` run creates each team's
external Google Chat space (via `WCF_GoogleChat` and the named credential `WCF_Google_Chat`), then adds, moves, removes
and emails people when Team changes. Nothing touches Google unless the `WCF_Team_Chat__c` custom setting has Enabled ticked
(it has no record in LetterFix, so the sandbox never calls Google).
- `classes/WCF_AppTeams.cls` + `WCF_AppTeamsTest.cls` — `/services/apexrest/wcfapp/v1/teams/<Cohort Id>`, with sharing and
  USER_MODE: `GET` (the teams, who isn't on one, where each person stands in Google Chat as a short code, each team's space
  link), `POST` `{"moves":[{"id","from","to"}]}` (all or nothing; 409 `changed` with the current teams when someone's team is no
  longer `from`), and `POST .../sync` (queues `WCF_TeamChat` for that cohort now; 409 `chat_off` while the setting is off).
  Never returns email addresses or the Chat Status text. A staff member can't move their own enrollment; the shared staff
  mailboxes' test enrollments are left out, as `WCF_Teams` leaves them out. A finished cohort is read only.
- Needs `WCF_Teams`, `WCF_TeamChat` and `WCF_AppSafety` in the org. Access: `WCF_App_User` (class access), read on cohorts
  and enrollments, and edit on `Program_Enrollment__c.Team__c` (plus record edit) to change teams. The chat fields
  (`Chat_Team__c`, `Chat_Status__c`, `Chat_Membership__c`, the cohort's `Chat_Space_*` fields) are optional: without read on
  them the page simply doesn't show where people stand in Google Chat.
  Without read on `Team__c` the routes answer 403 `no_team_access` and the app says which field is missing. In LetterFix
  only the `WCF_Resiliency_Zoom` permission set grants Team and the chat fields (the System Administrator profile doesn't).
- "Update Google Chat now" runs `WCF_TeamChat` as the staff member who presses it, so they need access to the
  `WCF_Google_Chat` credential's principal (as whoever runs the hourly job does). Before switching the setting on in any
  org, check which Google account that credential is signed in as.
- Deploy order: `WCF_AppTeams`, `WCF_AppTeamsTest`, then the `WCF_App_User` permission set.

## Development: gifts, donors, grants, funder report (Dec 22 2026)
Sandbox first; Production only with Seth's go. Read only: nothing in this class changes a record or writes to Mailchimp.
- `classes/WCF_AppDevelopment.cls` — `/services/apexrest/wcfapp/v1/development/*` (a longer mapping, so it wins
  over `WCF_AppApi`'s), `with sharing`, USER_MODE. Only staff with the `WCF_Development` custom permission get an
  answer (403 `not_allowed` otherwise). `GET overview` (gifts received, sorted by `WCF_Giving`: totals, months, kinds,
  campaigns and recent gifts; who gave in the last 12 months: new and returning donors, gift sizes, the ten who gave the
  most; every payment to sort, whatever its year, apart from every total; how many wait on the Thank-yous list; recurring donations; lapsed donors), `GET signups` (newsletter sign-ups as
  counts from Mailchimp's daily list totals, `/lists/{id}/activity`, through the existing `WCF_MailchimpApi` and
  `MailChimp_API` named credential; reads no member records, so never an address),
  `GET geography?months=12|24` (donors by state, and by 5-digit ZIP for the app's server to turn into counties),
  `GET grants` (Grant record type: open asks by stage, awards, deliverables due; never the requirements text),
  `GET outcomes?period=ytd|last-year|12m|all` (the funder report: whole-number counts only, read without sharing
  so development staff never need access to program records), `GET access` (the app asks before reading the shop).
- Never for marketing (Seth, Dec 21 2026): the October 2026 Contact import (created Oct 23-27 2026, no Lead
  Source). The lapsed-donor list leaves those Contacts out, with deceased and do-not-contact donors, and says how many.
  A donor with a payment from the last 12 months still under Payments to sort isn't counted or listed as lapsed until it is
  sorted (Seth, Dec 28 2026); `lapsed.waiting` says how many.
- `classes/WCF_AppDevelopmentTest.cls` — permission gate, gifts vs fees, lapsed list rules, recurring, map, grants,
  funder report counts, Mailchimp sign-ups (mocked) without addresses.
- `customPermissions/WCF_Development` + `permissionsets/WCF_Development` — the class, the custom permission and
  read on the gift, donor, recurring donation and grant deliverable fields it reads. Assign with `WCF_App_User` to
  development staff only.
- Deploy order: the custom permission, `WCF_AppDevelopment`, the permission set, then the test. Needs NPSP,
  `WCF_MailchimpApi`, `WCF_ServiceDogPipeline` and `WCF_ServiceDogReport` in the org. If the newsletter block says
  "not available" for staff but works for admins, give the permission set access to the Mailchimp credential.
- LetterFix (Dec 22 2026): deployed by Metadata deploy, tests 11/11, class 92% covered. Production: not yet.
- Since Dec 23 2026 this class needs `WCF_Giving` (see "Giving histories and donor thank-yous") in the org first: a gift
  is what `WCF_Giving` says it is, on the day it was paid and less refunds, not any won Opportunity.

## Finances: money received (Dec 23 2026)
Seth, Dec 23 2026: "We should also have a data display for financials". Read only, sandbox first, Production only with Seth's go.
- `classes/WCF_AppFinance.cls` — `/services/apexrest/wcfapp/v1/finance/received`: money received since January 1 of last
  year, by month and by where it came from (gifts, grants, events, service dog application fees, not sorted yet), by
  campaign, last year up to the same day, and what was left out and why (refunded, disputed, won with no payment, won
  with no amount, goods). For holders of `WCF_Development` or `WCF_Spending_Admin`; 403 for everyone else.
- Totals are read in system mode, because the Spending role has no access to gift records and doesn't need it. Nothing
  else leaves the class: never a donor's name, a record Id or one payment.
- `WCF_Giving` sorts the money. A part gift is split: what the donor got back counts with events, the rest with gifts.
- A service dog application fee that was given back comes off (Seth, Dec 28 2026). Nothing tells Salesforce about a fee given back in
  Stripe: the donation tracker follows the donation forms only. Staff record it on the fee, as a paid payment with the amount below zero.
- The website shop's sales are added by the app (`worker/finance.ts`) and are not in Salesforce.
- `classes/WCF_AppFinanceTest.cls` — both roles, refunds, the split, fees, and refusals.
- Deploy order: `WCF_Giving` and its fields, `WCF_AppDevelopment`, `WCF_AppFinance`, then the permission sets
  `WCF_Development` and `WCF_Spending_Admin` (each gets the class), then the tests.

## Website donations: commitment, payment, receipt (Seth, Dec 23 2026)
One record per gift payment from FormAssembly Forms 10 (general) and 9 (Service Dog Program), from the moment the donor
sends the form to the emailed receipt. Works without the web app; the app does not read it yet.
- `objects/WCF_Donation__c` ("Website Donations" tab) — donor, amount, one-time or monthly, form, **Committed On**,
  **Processed On**, failed/refunded, **Receipt Sent On**, Stripe ids (no card details), and the gift (Opportunity),
  recurring donation and Contact it belongs to. `Gift_Key__c` keeps one record per gift: `FA-<form response id>` for
  the form's own payment, `INV-<Stripe invoice id>` for each later monthly charge.
- **Committed:** a Salesforce connector on each form, before the Stripe one, *updates* `WCF_Donation__c` by
  `Gift_Key__c` and creates it when there is none (a donor whose card is declined sends the same response again). It
  never maps Status, Processed On or anything about the receipt. Because it runs first, a donor sees an error and is
  **not** charged when Salesforce is down or refuses the record (rehearsed on a copy of the form, Dec 23 2026). The
  form's later Salesforce connector also needs `FA_Response_ID__c` on the Opportunity, so the hourly job can find a
  gift the form saved as paid when Stripe's notification never came.
- **Processed:** `classes/WCF_StripeWebhook.cls` — `/services/apexrest/stripewebhook` on the WCF Engine Hooks site.
  Checks Stripe's signature, keeps a short list of facts in `objects/WCF_Stripe_Event__c` (never the whole message) and
  publishes `objects/WCF_Donation_Work__e`. Payments that did not come from the donation forms are not saved.
  `classes/WCF_Donations.cls` (trigger `WCF_DonationWork`) writes them into the tracker, ties the payment to its gift,
  closes a monthly gift's installment as paid, and closes the recurring donation when it ends in Stripe. It never
  charges, refunds or cancels anything.
- **Receipt:** `classes/WCF_DonationReceipt.cls` — from info@, once per payment, only after the payment went through.
  Also sets the gift's NPSP acknowledgment status and date. To send one again, set Receipt Status back to Waiting.
- `classes/WCF_DonationScheduler.cls` — hourly: retries, late gifts, "Not paid" after two hours, waiting receipts.
  A gift the form saved as paid that Stripe never confirmed becomes **Check Stripe**: no processed date and no receipt,
  and the staff report lists it until someone settles it. Only Stripe's signed notification makes a gift Processed,
  because a form linked to the wrong Stripe account would also save a charge number.
- `classes/WCF_DonationReport.cls` — the section for the community relations daily and weekly (`WCF_Inquiry`, not kept
  here). Uses `WCF_EmailLayout` and `WCF_Outreach`, which must be in the org.
- `objects/WCF_Donation_Config__c` (custom setting, one org-wide row): the signing secret, Send Receipts, Send Receipts
  From, and the form numbers (blank means 10 and 9). **The secret is typed in Setup by an administrator, never kept
  here.** While it is blank every notification is refused. (Visibility is Public because Production refuses a Protected
  setting; Salesforce still shows it only to administrators and Apex.)
- `permissionsets/WCF_Donation_Tracker` — see the tracker, correct a donor's name or email, send a receipt again. Not an
  app role. `permissionsets/WCF_Donation_Forms` — for the forms' connector user only: write a commitment (new fields
  come with no field access, even for an administrator, so the connector needs it).
- `classes/WCF_DonationTest.cls` — tests (made-up donors).
- Deploy order: the objects, tab and permission set, then all the classes, the trigger and the test together.
- **Each org, after deploying:** (1) a Platform Event Subscriber Configuration for `WCF_DonationWork`, batch size 5,
  running as the user the website forms' connector uses, then suspend and resume the subscription (see the check-ins
  above); (2) schedule `WCF_DonationScheduler`; (3) let the hooks site's guest profile use the class
  `WCF_StripeWebhook`, nothing else; (4) in Stripe, an event destination to that address on the account's own API
  version, with `payment_intent.succeeded`, `payment_intent.payment_failed`, `invoice.paid`, `invoice.payment_failed`,
  `charge.refunded`, `charge.dispute.created` and `customer.subscription.deleted`; (5) its signing secret into the
  setting; (6) receipts on, last, together with switching off Form 10's own auto-reply, so nobody gets two.

## Giving histories and donor thank-yous (Seth, Dec 23 2026)
A donor's gifts by calendar year, for the donor (My giving) and for staff, and thank-yous that are made by rules. Sandbox
first; Production only with Seth's go. Needs NPSP, `WCF_AppDevelopment`, `WCF_AppApi` and `WCF_EmailLayout` in the org.
- `classes/WCF_Giving.cls` — what counts as a gift, worked out in one place. Money received, never promised: each paid
  payment on the day it was paid, less refunds and disputes from `WCF_Donation__c` where the org has it. Many records saved
  as donations are event tickets, so it never guesses for the donor: staff's answer wins, then what is certain (WCF's own
  donation forms, recurring, major, matching and in-kind gifts, grants, a record named "Donation" that doesn't point at an
  event). Anything else waits for staff, and is neither shown to the donor nor thanked. An organization's gift is never
  shown to the person who sent it.
- New Opportunity fields: `Giving_History__c` (Gift, Part gift, Not a gift: staff's answer) and `Value_In_Return__c` (what the
  donor got back, for a part gift). NPSP's Fair Market Value is for in-kind gifts, so it isn't used for this.
- `classes/WCF_MemberGiving.cls` — `/wcfmember/v1/giving/mine?contact=`, as the member service user: that person's own
  gifts, never a record Id, a campaign or a payment that waits for an answer.
- `classes/WCF_AppGiving.cls` — `/wcfapp/v1/giving/*` for `WCF_Development` holders: donors by year, one donor, the answer
  to "is this a gift?", the thank-you list, and the rules (changed by `WCF_Super_Admin` only). Other classes can ask it by
  name how many payments wait for an answer, whatever their year (`Callable`, action `toCheck`).
  Each list holds 500 at most and comes with how many there are in all, so the page says how many it leaves out (Seth, Dec 28
  2026). To sort and to do keep what has waited longest.
- `classes/WCF_Thanks.cls` + `WCF_ThanksScheduler.cls` — once a day, looks at new gifts against `objects/WCF_Thanks_Rule__c` and
  makes `objects/WCF_Donor_Thanks__c`: something to mail, a call or a note, or an email from info@. A rule looks only at
  gifts received after it was switched on, or since its amount, kind or "when" was last changed, and there are no rules until a super admin adds one, so deploying sends nothing.
  It never emails for a payment the website receipt already thanks. Donors who are deceased or do-not-contact are left out
  altogether. Donors who opted out of email, have no address or came in with the October 2026 import, and organizations, are
  never emailed by it: they go on the list with the reason, for a person to decide.
  It never promises an item: a promised item lowers what the donor can deduct.
- Staff's own words (Seth, Dec 28 2026: "can we create our own unique thank yous?"): anyone with `WCF_Development` can write one email to one
  donor (`note`; the subject and words stay on the `WCF_Donor_Thanks__c`) and keep thank-yous to use again (`objects/WCF_Saved_Thanks__c`).
  A note has no tax wording, so it is never a second receipt. It never goes to someone who opted out of email, is
  marked do not contact, has died, came with the October 2026 import or has no gift WCF is sure of (`WCF_Thanks.cantEmail`). Picking a saved one for a
  rule copies its words, so only a super admin ever changes what goes out by itself.
- Naming the gift (Seth, Dec 31 2026: "Connect donation amounts and auto search to thank you feature"): `find` answers for what someone has typed of a
  donor's name, email or phone, looking among payments on record and not the Contacts, so people who never gave don't come up. A note can name one of that
  donor's gifts, never one marked Do Not Acknowledge. `WCF_Thanks.says` writes the sentence and `NOT_A_RECEIPT` closes the email. The app shows the sentence and sends it
  back as it was shown; if Salesforce would say something else by then, nothing goes (`gift_changed`). The gift gets its acknowledgment date, and a line on the
  list about that same gift is settled by it. Donated goods are named without a value.
- `Save_Key__c` on `WCF_Donor_Thanks__c` keeps a press of "Add to the list" or Send that was sent twice from adding or emailing twice. `Thanks_Key__c` is the rules' own. `Save_Key__c` on `WCF_Thanks_Rule__c` does the same for a new rule; only Apex reads it, so no permission set names it.
- The tax paragraph and the Florida statement are the ones on `WCF_DonationReceipt`. They are also in the app
  (`src/lib/giving.ts`, on the yearly PDF); a test compares all three. The tax paragraph came from WCF's attorney.
- `classes/WCF_GivingTest.cls` — tests (made-up donors).
- Deploy order: the three objects and the two Opportunity fields, all the classes together, then `WCF_Development` and
  `WCF_Member_Service` (from the newest main: deploying it replaces its whole class list).
- **Each org, after deploying:** `System.schedule('WCF Donor Thank-Yous', '0 0 10 * * ?', new WCF_ThanksScheduler());`
  as a user who may send from info@. The rules page says so when the job hasn't run for over a day.

## Donor pages: where the money goes, and sponsorships (Seth, Dec 23 2026)
Donors signed in to the member side read published money figures and can sponsor one dog, program, event or item. Staff keep both on
the app's Donor pages page, and see it added up at Finances > Use of funds.
- `objects/WCF_Fund_Report__c` + `WCF_Fund_Line__c` — one period's spending in the three groups of WCF's tax return (Programs,
  Administration, Fundraising), with a sentence and named lines for each. Draft or Published. Publishing needs a note of who
  approved the figures; a published report is taken down before it is changed, and one donors have read is never deleted.
- `objects/WCF_Sponsor_Listing__c` — one dog, program, event or item. Its number (`SP-0001`) is the code a gift carries. Draft, Open or
  Closed. Once someone has given, what the gift pays for, what happens if plans change, and which dog or event it is can't change.
- `objects/WCF_Sponsor_Media__c` — one photo or video of what a listing's gifts pay for (at most 24 photos and 4 videos each). The
  picture, or a video's still, is a File on the record. A video itself is in the app's storage (R2), so take it off in the app: deleting
  the record here leaves the file behind.
- `objects/WCF_Donation__c/fields/Sponsor_Code__c` — the listing's code on a website donation. A form's connector fills it from a
  hidden field once WCF adds one to the donation form (`WCF_Donation_Forms` can write it). Later monthly charges of the same gift are
  found through their Stripe subscription.
- `classes/WCF_DonorPages.cls` — the rules both sides share. A dog can be sponsored only while it is in WCF's care and nobody is
  matched with it (no recipient, no Pending or Active placement); an event only while `WCF_MemberEvents.upcoming` lists it. Raised =
  donations with the code that were charged, less refunds and the added processing fee, plus the checks and cash staff typed in.
  `titles(codes)` turns codes into the names donors read, for a giving history.
- `classes/WCF_AppDonorPages.cls` — `/services/apexrest/wcfdonorpages/v1/*`, as the signed-in person. Needs the custom permission
  `WCF_Donor_Pages` or `WCF_Super_Admin` (Seth, Dec 23 2026: super admins and that role approve the figures, not any admin). Never
  says who gave or how many did. Finances > Use of funds reads it too.
- `classes/WCF_MemberDonorPages.cls` — `/services/apexrest/wcfmemberdonor/v1/*`, read only, for the member service user. A closed or
  stopped listing goes only to a Contact who gave to it, and never with the reason. Also says which monthly gifts that Contact has
  running: charged in the last 45 days, and not closed in Salesforce.
- `customPermissions/WCF_Donor_Pages` + `permissionsets/WCF_Donor_Pages` — the "Donor pages" role in Staff access.
- `classes/WCF_DonorPagesTest.cls` — tests (made-up donors, dogs and figures).
- Deploy order: `WCF_MemberEvents` and the website donation tracker first; then the four objects, the field and the custom permission;
  then the classes and the test together with `WCF_AppAccess`; then permission sets `WCF_Donor_Pages`, `WCF_Donation_Forms`,
  `WCF_Donation_Tracker`, `WCF_Super_Admin` and (from the newest main only) `WCF_Member_Service`.
- The app's settings `SPONSOR_FORM_DOG` and `SPONSOR_FORM_OTHER` (`wrangler.jsonc`) are the donation form's address ending in the hidden
  field, like `https://warriorschoice.tfaforms.net/f/donate?tfa_0000=`. Blank = the Sponsor page offers an email to WCF instead.
- Turning it on, per form (rehearsed Dec 23 2026 on a copy that saves to the sandbox: a code, no code and an over-long code all went
  through). `Sponsor_Code__c` must be in that org first, or the connector fails and stops the donor's gift.
  1. Builder: add a Hidden Field named "Sponsorship code" and note its id.
  2. Custom code: add `website/donation-form-sponsor-code.html` after what is there, with that id as `FIELD`. The donor then sees the code.
  3. The donation tracker's Salesforce connector (the first one): Get New Salesforce Objects, then map Sponsor Code to the formula
     `@LEFT(%%tfa_0000%%,20)` with that id. The cut to 20 keeps a badly pasted link from stopping a gift. Change nothing else there.
  4. Put the address in the setting, then check one gift from the Sponsor page to Salesforce.

## Store orders (Dec 22 2026)
Shop orders live in WooCommerce, not Salesforce. Salesforce only decides who may see them:
- **WCF_AppStore**: `/wcfapp/v1/store/access` answers whether the signed-in person has the custom permission
  `WCF_Store_Orders`. The Worker asks on every call, before it reads the shop or marks an order printed.
- **WCF_Store_Orders** (permission set): that custom permission and the class. Give it to staff who print or ship orders;
  they see buyers' names, cities and order notes. It reads no Salesforce records.
- **WCF_Shop_Manager** (permission set and custom permission; Seth, Dec 23 2026): `/store/manage`, asked before anyone sees or
  changes the shop's products. A role of its own because it sets real prices: Store orders doesn't include it, and it is in no track.
- **WCF_AppStoreTest**: runs as test users with and without each permission set.

## My work: everything waiting on one person (Seth, Dec 23 2026)
- **WCF_AppTodo**: `GET /wcfapp/v1/todo/list` (a longer mapping, so it wins over `WCF_AppApi`). Approvals to decide, your
  approved requests, board actions and questions, website form problems, binders, make-up recordings, quizzes to mark, handler
  uploads, community posts, volunteer hours, grant reports, recurring gifts, thank-yous and payments to sort. Read only. Names,
  kinds, dates and counts: never wording, answers, scores, notes or amounts, and never a person's own participant record.
- Each area follows its own rule (the area's custom permission, or edit access to the field that takes a row off the list).
  An area someone may not work in is left out; one that breaks is named in `failed` and the rest still answers.
- Tracks: the class reads four custom permissions, `WCF_Track_Resiliency`, `WCF_Track_K9`, `WCF_Track_Community` and
  `WCF_Track_Fundraising` (not made: fundraising goes with `WCF_Development`). They open nothing here: what someone sees is
  what their track's permission sets and any role on top let them work in. The app uses them to leave app accounts, its own
  list, to Resiliency and leadership.
- `WCF_Donor_Thanks__c` and `WCF_AppGiving` are looked up by name, so the class deploys before or without them.
- Recordings to approve show to whoever can edit `Makeup_Video__c.Approved__c` (administrators, and the Resiliency track's
  permission set); form problems to whoever can edit `WCF_Form_Error__c.Status__c` (permission set `WCF_Form_Errors`).
- **WCF_AppTodoTest**. Deploy order: `WCF_AppTodo`, the test, then the class access in `permissionsets/WCF_App_User`.

## Team chat: staff to staff (Seth and A.J., Dec 28 2026)
- **WCF_AppTeamChat**: `/wcfapp/v1/team-chat/*` (a longer mapping, so it wins over `WCF_AppApi`). GET `list` (`show=board` is the All staff board, never part of `all`), `news`; POST `post`, `reply`, `task`, `done`, `remove`, `read`.
  It alone decides who sees a message, from the person's track (`WCF_AppTracks`). `waiting()` gives `WCF_AppTodo` the area `asks`.
- **WCF_Team_Post__c**: a message, or under it (`Parent__c`) a reply or, with `To_Do__c`, a task. **WCF_Team_Step__c**: each time a task was checked off or opened again.
  **WCF_Team_Read__c**: how far each person has read, the board (`Board_Read_On__c`) and the rest apart. All are private with no object or field access for
  anyone, so they are reached only through the class. A Salesforce administrator can still read them.
- `Save_Key__c` keeps a press that was sent twice from being saved twice. Taking words back deletes the record; a message with replies stays, empty, until the last reply goes.
- Deploy order: the three objects, `WCF_AppTeamChat` with `WCF_AppTodo`, `WCF_AppTeamChatTest` and `WCF_AppTodoTest`, then the class access in `permissionsets/WCF_App_User`.

## Feedback (Seth, Dec 29 2026)
- **WCF_AppFeedback**: `/wcfapp/v1/feedback/*`. GET `mine`, `all?show=open|closed`; POST `send`, `state`. Everyone with the app sends and sees their own; `all` and `state` are for any admin (`WCF_Admins`), checked on every call.
- **WCF_MemberFeedback**: `/wcfmemberfeedback/v1/*`. GET `mine`; POST `send`. The member service user only. **WCF_Feedback** holds what both share: the kinds, the lengths and the day's limit (10 a member, 50 a staff login).
- **WCF_App_Feedback__c**: private, and no permission set opens it, so it is reached through the classes only. `Member__c` follows a record merge and its undo (`WCF_PersonMergeTest`).
- `WCF_AppTodo` shows admins how many are new (area `feedback`).
- Deploy order: the object, the three classes with `WCF_AppTodo`, `WCF_FeedbackTest`, `WCF_AppTodoTest` and `WCF_PersonMergeTest`, then the class access in `permissionsets/WCF_App_User` and `permissionsets/WCF_Member_Service`.

## Booking a time, staff hours and the Calendar page (Seth, Dec 31 2026)
- **WCF_MemberBookings**: `/wcfmemberbookings/v1/*`, the member service user only. GET `mine` (with when calls are usually taken, for the Worker to sum up); POST `ask`, `again`, `cancel`. For the app itself: GET `google` (what goes on
  WCF's Google calendar, naming nobody) and POST `remind` (the day-before reminders, each given out once).
- **WCF_AppBookings**: `/wcfapp/v1/bookings/*`. GET `calendar?from=&to=`, `list`, `setup`; POST `set`, `settle`, `cancel`, `kind`, `close`, `reopen`. A track gets its own bookings, any admin (`WCF_Admins`) leadership's and `kind`, a class
  facilitator none, and nobody their own. `waiting()` gives `WCF_AppTodo` the area `bookings`. `tell` in an answer says which email the change calls for; the Worker sends it.
- **WCF_AppSchedules**: `/wcfapp/v1/schedules/*`, for everyone with the app. GET `all?from=&to=`; POST `hours`, `away`, `back`, `meeting`, `skip`, `drop`, `answer`. Only whoever set a meeting up, or an admin, changes it. It gives `WCF_AppTodo` the area
  `meetings`. Its answer holds every meeting: the Worker keeps one from whoever isn't in it, because Salesforce can't tell apart the people under one login.
- **WCF_Bookings** and **WCF_Schedules** hold what the classes share.
- **WCF_Booking_Kind__c**: something to ask for. `Track__c` (whose) and `Who__c` (who can ask) hold one or several, "resiliency;k9", always in the order of `WCF_Bookings.TRACKS` and `WHO`. **WCF_Booking__c**: one booking, with the parts of the week that suit the person and, once it is set, its time and host (`Contact__c` follows a record merge and its undo). **WCF_Booking_Closed__c**: a time
  closed to calls. **WCF_Staff_Schedule__c**: one person's hours. **WCF_Staff_Away__c**: time away. **WCF_Staff_Meeting__c**: a meeting, once however often it repeats. All are private with no object or field access for anyone, so they are reached only
  through the classes. A Salesforce administrator can still read them.
- Whose hours or meeting something is: `Key__c` and `Host_Key__c` hold a code the Worker makes from who signed in, next to the login. Salesforce never learns which person under a shared login it is.
- A change says what the page last saw, so two people can't undo each other. `Save_Key__c` keeps a press that was sent twice from saving twice.
- Deploy order: the objects, the classes with `WCF_AppTodo`, then `WCF_BookingsTest`, `WCF_SchedulesTest`, `WCF_AppTodoTest`, `WCF_AppTracksTest` and `WCF_PersonMergeTest`, then the class access in `permissionsets/WCF_App_User` and
  `permissionsets/WCF_Member_Service`.

## Documents for dogs and programs (Seth, Dec 31 2026)
- **WCF_AppDocuments**: `/wcfappdocs/v1/*`. GET `list?place=` (dogs, resiliency, k9 or community), `dog?place=`, `file?place=&doc=&version=`; POST `add` and `newer` (the file is the body), `save`, `off`, `back`. Every answer to a
  change is the whole list. A dog's documents need what `WCF_Handler_Uploads` gives; a program's need its track, or no track and that program's records (`WCF_AppTracks.opens`). Checked on every call; then files are read
  and written in system mode, because a File follows its record and not whoever added it.
- The document is the Salesforce File. On a dog it is linked to the `Dog__c` record, so it is the same one as in that record's Files. **WCF_Document__c** has one record for each document staff added or changed in the app
  (`File_Id__c`), with its kind, dates and note, and who took it off. It is private and no permission set opens it, so it is reached only through the class. A Salesforce administrator can still read it.
- Taking a document off removes its link to the dog; the File stays on `WCF_Document__c`. A File deleted in Salesforce is gone from the app too. `Save_Key__c` keeps a press that was sent twice from being saved twice.
- `WCF_Handler_Uploads` now reads vaccinations and vet visits (dates, what and why only), for "Shots and vet visits on record".
- Deploy order: the object, `WCF_AppDocuments` with `WCF_AppDocumentsTest` and `WCF_BoardShare` with `WCF_AppBoardTest`, then `WCF_Handler_Uploads` and the class access in `permissionsets/WCF_App_User`. No records to load.

## App invitations and the daily reminder (Seth, Dec 31 2026)
- `WCF_AppInvites` (`/wcfapp/v1/invites/*`, in `WCF_App_User`), for admins (`WCF_Admins`) and the Resiliency track: `check` {ids}, up to 5, says who may be
  invited just before several invitations go out (a participant by `WCF_MemberEvents.inProgram`, do not contact, deceased, an email opt-out, another Contact
  with the same address); `who` {ids}, up to 50, gives the name and phone number of whoever still has no account after the last reminder. It changes nothing.
- `WCF_MemberApi` POST `invited` {contacts}, up to 50, for the app's service user: each person's address today, or that there must be no email. Never a name.
- Order: `WCF_AppInvites` with `WCF_MemberApi`, then the `WCF_App_User` permission set. No new fields or objects. Test: `WCF_AppInvitesTest`.

## State registrations (Seth and A.J., Dec 28 2026)
- **WCF_AppRegistrations**: `/wcfapp/v1/registrations/*`. GET `list`, `one?id=`; POST `save`, `filed`, `unfile`. Super admins only (`WCF_Admins.SUPER_PERM`), checked on every call.
  `waiting()` gives `WCF_AppTodo` the area `registrations`, and is null for everyone else.
- **WCF_State_Registration__c**: one for each kind (charity or corporate) and place (`Place_Key__c` is unique). **WCF_State_Filing__c**: one for each time someone filed. Both are private with no
  object or field access for anyone, so they are reached only through the class. A Salesforce administrator can still read them. Neither has a field for a user name or password.
- A change needs the time the record was last changed (`seen`), so two people can't undo each other. `Save_Key__c` keeps a press that was sent twice from being saved twice.
- Deploy order: the two objects, `WCF_AppRegistrations` with `WCF_AppTodo`, `WCF_AppRegistrationsTest` and `WCF_AppTodoTest`, then the class access in `permissionsets/WCF_Super_Admin`.

## Grant answers (Seth, Dec 31 2026)
- **WCF_AppGrantAnswers**: `/wcfapp/v1/grant-answers/*`. GET `list`, `now`, `results`, `earlier?key=`; POST `save`, `off`. The Development role (`WCF_AppDevelopment.allowed()`), checked on every call.
- **WCF_Grant_Answer__c**: one for each version of an answer. `Current_Key__c` is on the newest one only and is unique, so two people can't both save the newest. An earlier version is never changed and nothing is deleted.
  The object is private with no object or field access for anyone, so it is reached only through the class. A Salesforce administrator can still read it.
- **WCF_GrantFacts**: what `now` answers. Counts only, worked out each time and never saved: the Funder report's own (`WCF_AppDevelopment.Outcomes`) with how many are veterans (never when they, or everyone else served, are 1 to 4;
  when only everyone else is, `veteransAtLeast` is how many were served less 4, the same whichever of the four it is),
  and the results on the website (`WCF_PublicResults`, below). A part that can't be read is null and the rest still answers.
  `results` is the second part alone: for each area how many people, the averages at intake and at the latest check-in and the share who improved, with how many started, how many also have a dog, the first and last month
  and the median weeks between the two. Nothing for a group under 5, and never one person's score.
- **WCF_PublicResults** (in this repo since Jan 1 2027; on the website since Dec 14 2026): the group numbers on warriorschoice.org's results page, read by the site through the public site "WCF Engine Hooks", whose guest profile
  has the class. Its answer has no names, Ids or single scores, and nothing for a group under 5. The website keeps an answer for up to 12 hours.
- **WCF_TestRecords** (Seth, Jan 1 2027): the one rule for what is made up: ZZTEST anywhere in the name of a person, class or dog, and the dogs lent to testers (`test-1` and so on, also after a tester renamed theirs). The website's
  results, the Funder report, Facts for grants and Participant progress leave those out. A new count for funders or the public asks it too. No class access: only other classes call it.
- `Confirmed__c` is on a version once someone said it is right. A save with it and no answer, or with "check first", is refused.
- A save names the version that was on the screen (`seen`), so two people can't undo each other. `Save_Key__c` keeps a press that was sent twice from being saved twice.
- `WCF_BoardShare.SENSITIVE` lists the object, so a director's own sign-in is checked for it.
- Deploy order: the object, `WCF_TestRecords`, `WCF_PublicResults`, `WCF_AppDevelopment`, `WCF_GrantFacts`, `WCF_AppGrantAnswers` and `WCF_BoardShare` with `WCF_GrantFactsTest`, `WCF_AppGrantAnswersTest` and `WCF_AppDevelopmentTest`, then the class access in `permissionsets/WCF_Development`.

## Executive roadmap (Seth, Dec 30 2026)
- **WCF_AppRoadmap**: `/wcfapp/v1/roadmap/*`. GET `list`, `one?id=`, `lines`; POST `save`, `off`, `workbook`. Super admins (`WCF_Admins.SUPER_PERM`) and the `WCF_Executive_Roadmap` role, checked on every call.
  `lines` and `workbook` are for super admins, and so are the kinds in `LEADERSHIP`: for anyone else a line of those kinds answers like one that doesn't exist.
- **WCF_Roadmap_Item__c**: one for each line. `Item_Key__c` (its kind and ID) is unique whatever the case. Title, lead, status and date have columns of their own; the other fields are together in `Details__c`, by the names in
  the app's `src/lib/roadmap.ts`. `From_Workbook__c` is what the workbook last said, so the next one can tell what changed there. **WCF_Roadmap_Change__c**: one for each change, with each field before and after. Both are private
  with no object or field access for anyone, so they are reached only through the class. A Salesforce administrator can still read them.
- A change needs the time the line was last changed (`seen`), so two people can't undo each other. `Save_Key__c` keeps a press that was sent twice from being saved twice. Nothing is deleted.
- `customPermissions/WCF_Executive_Roadmap` + `permissionsets/WCF_Executive_Roadmap`: the "Executive roadmap" role in Staff access, on no track.
- Deploy order: the two objects and the custom permission, `WCF_AppRoadmap` with `WCF_AppRoadmapTest`, `WCF_AppAccess`, `WCF_AppApi` and `WCF_BoardShare`, then the permission set and the class access in `permissionsets/WCF_Super_Admin`.

## Social messages (A.J.'s plan, approved; Seth, Dec 30 2026)
- **WCF_SocialService**: `/wcfsocial/v1/*`, the member service user only. POST `in` saves a message once and says where the chat stands and whether it matched the watch list; `after` keeps what the menu did with it; `echo` keeps what WCF
  answered in Meta's own inbox; `gone` blanks a message its writer took back; `tidy` (daily) blanks words older than a year. No answer has a person's words in it, only the address they
  gave, which the menu reads back to them.
- **WCF_AppSocial**: `/wcfapp/v1/social/*`. GET `list?show=waiting|open|closed`, `chat?id=`, `numbers`; POST `start`, `done`, `topic`, `link`, `close`, `again`, `clear`, `add`, `log`. A track sees its own topics, leadership all of them, a
  class facilitator none. One whose words matched the watch list is the safety responders' alone until one of them clears it. Nobody opens one linked to their own record. `waiting()` gives `WCF_AppTodo` the area `social`.
- **WCF_Social** holds what both share: platforms, topics and whose each is, outcomes, and how long words are kept. The same lists are in the app's `src/lib/social.ts`; a test compares them.
- **WCF_Social_Chat__c**: one person on one platform (`Key__c` is unique), and the inquiry with it. **WCF_Social_Message__c**: each message (`Key__c` is unique, so a second delivery adds nothing). Both are private with no object
  or field access for anyone, so they are reached only through the classes. A Salesforce administrator can still read them. `Contact__c` is set by a person, never by a match, and follows a record merge and its undo.
- `WCF_ChatAlerts` adds `social` to `urgent`: messages from the last 8 days that wait for a safety responder (Id, kind, time, space). The words, the platform and who wrote aren't in it.
- The watch list is the community's (`WCF_Community_Setting__c`). With none saved, `WCF_Forum.STARTER_PHRASES` is used.
- Deploy order: the two objects, the three classes with `WCF_ChatAlerts`, `WCF_AppTodo` and `WCF_BoardShare`, then `WCF_SocialTest`, `WCF_ChatAlertsTest`, `WCF_AppTodoTest`, `WCF_AppTracksTest` and `WCF_PersonMergeTest`, then the class
  access in `permissionsets/WCF_App_User` and `permissionsets/WCF_Member_Service`.

## Card statements (Seth, Dec 29 2026)
- **WCF_AppCards**: `/wcfapp/v1/cards/*`. GET `list`; POST `save`, `paid`, `remove`. The Spending role only (`WCF_Spending_Admin`), checked on every call. Every answer is the whole list.
  `waiting()` gives `WCF_AppTodo` the area `cards` (a payment due, or a statement that should have come; never an amount), and is null for everyone else.
- **WCF_Card_Statement__c**: one for each card and closing date (`Statement_Key__c` is unique). Private, with no object or field access for anyone, so it is reached only through the class. A Salesforce
  administrator can still read it. It keeps a card's name and last four digits, never the whole number, a charge or the PDF.
- A change needs the time the record was last changed (`seen`), so two people can't undo each other. `Save_Key__c` keeps a press that was sent twice from being saved twice.
- Deploy order: the object, `WCF_AppCards` with `WCF_AppTodo`, `WCF_AppCardsTest` and `WCF_AppTodoTest`, then the class access in `permissionsets/WCF_Spending_Admin`.

## Instructor invoices (A.J. and Seth, Dec 29 2026)
- **WCF_AppInvoices**: `/wcfapp/v1/invoices/*`. GET `list`; POST `save`, `check`, `reopen`, `paid`, `remove`, `rate`, `rate-end`, `rate-remove`. The Spending role only (`WCF_Spending_Admin`), checked on every call.
  Every answer is the whole list. `waiting()` gives `WCF_AppTodo` the area `invoices` (an invoice's number and class, never an amount or who it is from), and is null for everyone else.
- What doesn't agree is worked out each time from `WCF_AppClassRecords.forInvoices` and the rates, and never kept. While something in `STOPS` is found an invoice can't be found to agree, and never by the sign-in that filed
  a class record on it. Two people adding the same invoice at once are stopped by `Invoice_Key__c`.
- **WCF_Class_Invoice__c** (one for each instructor and invoice number, unless one was sent back), **WCF_Class_Invoice_Line__c** (one for each class it bills for) and **WCF_Class_Rate__c** (what was approved for one
  instructor, from when, and where). Private, with no object or field access for anyone, so they are reached only through the class. A Salesforce administrator can still read them.
- It approves no rate and no payment. A payment is a day someone types after it was made elsewhere.
- Deploy order: the three objects; `WCF_AppInvoices`, `WCF_AppClassRecords`, `WCF_AppTodo` and `WCF_BoardShare` together; the class access in `permissionsets/WCF_Spending_Admin`; then `WCF_AppInvoicesTest`,
  `WCF_AppClassRecordsTest`, `WCF_AppTodoTest` and `WCF_AppBoardTest`. No records to load.

## Reaching someone from a follow-up (Seth, Dec 23 2026)
- `WCF_AppReach` (`/wcfappreach/v1/*`, in `WCF_App_User`): `ways` (phone, email, what stops a message), `start` (keeps the message before it goes),
  `done` (what became of it, and the line in the follow-up's log), `call` (voicemail or no answer). Runs as the signed-in staff member; the
  follow-up must be open and one they may edit. None of them changes a status. `WCF_AppApi` items carry the phone and email the person may read.
- `WCF_MemberFromWcf` (`/wcfmember/v1/from-wcf`, in `WCF_Member_Service`): one person's own messages, and marking them read.
- `WCF_Staff_Message__c` is Private with no permission set access: only these two classes read it. It follows the person through a merge and an undo.
- Order: the object, then the classes (`WCF_AppApi` with `WCF_AppReach`), then the two permission sets. Tests: `WCF_AppReachTest`, and the
  lines added to `WCF_PersonMergeTest` and `WCF_AppTracksWorkTest`.

## A participant's primary care doctor (Seth, Dec 24 2026)
- `WCF_AppDoctor` (`/wcfapp/v1/doctor/*`, in `WCF_App_User`): `of`, `save`, `remove`, `start` and `done` (an email, kept before it goes), `call`. Answers only the Resiliency
  track and leadership who can read program enrollments (`WCF_AppTracks.opens`), about someone they can open, never themselves.
- `WCF_Doctor__c` (the details; the newest one counts) and `WCF_Doctor_Contact__c` (each email and call) have no permission set access: only this class reads them.
  Both follow the person through a merge and an undo, and go when the person's record is deleted.
- Order: the two objects, the class, then `WCF_App_User`. Tests: `WCF_AppDoctorTest`, and the lines added to `WCF_PersonMergeTest`.

## People staff couldn't reach (Seth, Dec 24 2026)
- A follow-up recorded as Unable to Reach joins a group of its own: `WCF_OutreachRetryTrigger` sets `Retry_State__c` and five more fields on
  `WCF_Outreach__c`, and clears them when the status changes. So it is the same from the app, the one-tap page and Salesforce. One
  closed that way before this was built has no state: it stays closed and gets no email.
- Stop holds for the person until staff press Start (Seth, Dec 27 2026). The hold is `Retry_Why__c` = `staff`: it stays on a follow-up that
  leaves the group, and the next one of theirs joins the group stopped.
- `WCF_OutreachRetry` sends the emails, once a day (`WCF_OutreachRetryScheduler`), needs none of the web app's classes (nor does its own test), and is the only place that says who
  is in the group (`WORK_WHERE`, `inGroup`). Its header says what ends the emails. `WCF_AppReach` `emails` lets staff stop or start them.
- The rule is the custom setting `WCF_Retry_Rule__c` (Setup, Custom Settings, Manage): On, Really Send, Days Between Emails (2), Most Emails (5).
  Nothing saved = nothing is sent. On without Really Send logs every email as not delivered: use that in a sandbox.
- **Order matters**: the fields and the setting, then `permissionsets/WCF_App_User` (the app's lists read the new fields as the staff member, so
  without it every list is refused), then `WCF_OutreachRetry`, the trigger, the scheduler, `WCF_AppApi`, `WCF_AppReach`, `WCF_AppReports`, `WCF_AppViews`.
  Tests: `WCF_OutreachRetryTest`, `WCF_OutreachRetryAppTest`, `WCF_AppReachTest`, `WCF_AppApiTest`, `WCF_AppReportsTest`, `WCF_AppViewsTest`, `WCF_AppTracksWorkTest`, `WCF_PersonMergeTest`.
- **Each org, after deploying:** `System.schedule('WCF Could Not Reach Emails', '0 0 10 * * ?', new WCF_OutreachRetryScheduler());`
- The daily report emails (`WCF_ProgramReport`, `WCF_ServiceDogReport`, `WCF_Inquiry`, not in this repo) list the group too, in a section of their own
  that `WCF_OutreachDigest` writes from the same `GROUP_WHERE`. The one-tap page in those emails says what Unable to Reach does.

## Staff members' own AI agents (MCP)
A staff member may connect a personal AI agent (any MCP client) to the app's staff dashboard at `/mcp`; it acts as
them. Who may: the `WCF_App_Agent` custom permission, from `permissionsets/WCF_App_Agent` (assign with `WCF_App_User`).
- `GET me` in `WCF_AppApi` answers `{"agents": true|false}` for the signed-in user. The app asks at approval and again
  every 5 minutes while the agent works; taking the permission set away ends the connection at the next check.
- The agent gets its own Salesforce sign-in through the same External Client App (refresh tokens rotate, so the
  browser's can't be shared), which is why a connection lasts at most 12 hours (the app's refresh token policy).
  Salesforce's login history shows it as another "WCF Web App" sign-in; the app's activity log names the agent.
- Agents never get scores, high-risk or check-in follow-ups, safety roles, the Systems page or member accounts,
  even when the staff member holds those roles. Record changes (outreach status, assign, follow-up date) only if
  the staff member ticks the box when approving.
- Deploy order: the custom permission, the permission set, then `WCF_AppApi` and `WCF_AppApiTest`.

## Google Chat notices and the Systems watchdog (Dec 22 2026)
- `classes/WCF_ChatAlerts.cls` + `WCF_ChatAlertsTest.cls` — `/services/apexrest/wcfchatalerts/v1/*`, run by the
  member service user (system mode). It returns no names, emails, answers, scores, notes or record details:
  - `GET urgent?since=<ISO time>` — open "High-Risk Result" and "Call Request" follow-ups opened since then (at most
    8 days back, oldest first, 50 a page): the outreach Id (the app keeps only a one-way hash of it, to announce each
    once), kind, time, the safety ROLE it was routed to (lead or deputy, from `WCF_AppSafety.roleOf`) and the Chat
    space chosen for that kind. The app posts one content-free notice per space: counts, roles and a link.
    With them comes `community`: every post that matched a watch phrase and nobody decided on, and every post or private
    message with an open report, from the last 8 days (Id, kind, time and space, 100 of each; Seth, Dec 29 2026).
  - `GET feeds` — the health of each feed into Salesforce, for the hourly watchdog: Zoom attendance (quiet when a
    class met in the last week and no `Zoom_Event__c` arrived since; problem when events wait over 2 hours), the
    Resiliency interest form (quiet after 14 days), check-ins (quiet when some were due in the last 14 days and none
    came), check-ins handed in on the app and not saved after 15 minutes, service dog applications (quiet after 30 days), new form errors in the last day, scheduled jobs (late,
    paused or in error) and failed background jobs in the last day. Times, counts and job names only.
  - `POST checkins-again` — hands those check-ins in again (`WCF_CheckinProcessor.again`). No input; answers how many.
  - The space for each alert kind comes from the dashboard alerts' settings (`WCF_AlertSettings`, loaded by name, so
    this class deploys without it). Defaults: high-risk, call requests and community posts (`community_post`) to the safety space, the watchdog to the
    systems space. High-risk can only ever go to the safety space, or nowhere.
- `permissionsets/WCF_Alert_Service` — Apex class access to `WCF_ChatAlerts` only. Assign it to the member service
  user ("WCF App Member Service") beside `WCF_Member_Service`. Nobody else.
- Deploy order (after the safety roles build): `WCF_ChatAlerts`, `WCF_ChatAlertsTest`, then `WCF_Alert_Service`.
- Cloudflare (Seth adds these himself; never in this repo): `wrangler secret put CHAT_URGENT_WEBHOOK` (the safety
  space's incoming webhook address) and, if wanted, `CHAT_SYSTEMS_WEBHOOK` (a systems space for watchdog notices).
  Without them no Chat notice is sent and the watchdog only emails `STAFF_ALERT_TO`. The hourly cron
  `7 * * * *` must be in `wrangler.local.jsonc` too (crons: `0 9 * * *`, `7 * * * *`, `* * * * *`).
- Google Workspace: incoming webhooks need Business or Enterprise and the admin setting "Allow users to add and use
  incoming webhooks" (Admin console > Apps > Google Workspace > Google Chat > Chat apps).

## Systems & Governance: limits and the quarterly access review (Seth, Dec 21 2026)
For Salesforce admins only (users with "Modify All Data", the same line as background jobs and the activity log; "View Setup"
is not enough, because office staff and read-only profiles have it). Read-only towards access: nobody is given or refused anything here; changes are made in Setup.
- `classes/WCF_AppGovernance.cls` — `/services/apexrest/wcfapp/v1/governance/*` (longer mapping, wins over
  `WCF_AppApi`'s). `GET limits`: Salesforce's own org limits as numbers only (API calls in 24 hours, data and file
  storage, background Apex runs, emails from Apex and from flows). `GET access`: every assigned permission set and
  permission set group, plus each profile that gives Modify All Data, View All Data, Manage Users or View Setup, or
  a WCF safety, score, spending or approvals custom permission; who holds each (name, profile, active, last
  sign-in) and flags (no sign-in for 90 days, never signed in), switched-on logins only; this quarter (Eastern time) and the
  last 8 reviews. The app shows it under Staff access, as one line for each person, with all they hold (`byPerson` in
  `src/lib/governance.ts`; Seth, Dec 28 2026). `POST access {note?, key?}`: records a review, once for each
  press (`Save_Key__c`, `WCF_SaveOnce`). Answers 403 to anyone else.
- `objects/WCF_Access_Review__c` — one record per review: who, when, quarter, counts, the note, and a plain-text
  snapshot of the list at that moment. Public Read Only; written and read by the class in system mode after the
  admin check, so admins see each other's reviews. To read these in Salesforce itself, give your profile field
  access first (the app shows the last 8).
- `classes/WCF_AppGovernanceTest.cls` — limits, holders and flags, a review with its snapshot, bad input, refused
  for a non-admin profile, Eastern quarters, one press sent twice.
- Deploy order: the object and its fields, `WCF_SaveOnce`, `WCF_AppGovernance`, the test, then `WCF_App_User` (class access).
- The app adds its own storage beside Salesforce's numbers (dog handlers' photos and videos in R2, and the D1
  database size), only after Salesforce has answered for an admin.

## Participant progress: average check-in scores (Seth, Dec 23 2026)
The app's Participant progress page: how scores change after people start, for everyone, by cohort, and with or without a
placed service dog, at each check-in point.
- `classes/WCF_AppProgress.cls` — `GET /wcfapp/v1/progress/averages`, no parameters. Reads scores in system mode, adds them
  up and answers with group averages only: never a name, an Id of a person or one person's score. 403 without the permission.
- **Who:** `customPermissions/WCF_Participant_Progress` + `permissionsets/WCF_Participant_Progress` (custom permission and the
  class, no score fields), or the score viewer. On the Staff access page as "Participant progress". Assign with `WCF_App_User`.
- **Small groups:** nothing for fewer than 5 people. When the people left out add up to fewer than 5, the smallest cohort
  still shown is left out with them, so nobody can be found by subtraction. With/without a dog only when both reach 5.
- **Method:** a person's first Baseline against their newest result at each later wave; the same people in both averages;
  their cohort is the last one that had begun by their latest check-in; everyone counts (as on the website's results page).
  ZZTEST people are left out, except in a sandbox, where the answer says so and the page shows a notice.
- `classes/WCF_AppProgressTest.cls` — the sums and the small-group rules on made-up rows in memory, then access and real rows.
- Deploy order: the custom permission, `WCF_AppProgress`, the permission set, `WCF_AppProgressTest`, then the changed
  `WCF_AppAccess` (its role list) with `WCF_AppAccessTest`.

## Fitness page: workout log, workouts, challenges, recipes, lifting programs (Seth and A.J., Dec 23 2026)

- `objects/WCF_Workout_Log__c`: one workout a member logged. `WCF_Challenge_Entry__c`: a member joined a challenge, or added a
  WCF workout or program to their own workouts (`Week_Days__c`, such as "135" for Monday, Wednesday and Friday; Seth, Dec 25 2026).
  `WCF_Fitness_Choice__c`: whether they share their log, from which day, and the version of the words they agreed to.
  `WCF_Fitness_Item__c`: a workout, challenge, recipe, lifting program (its tables are lines of text in `Plan__c`) or exercise page (`Video__c` is a
  YouTube video id). `WCF_Lift_Log__c`: the sets a member logged for one line of a program (`Sets__c` is "8x95,8x95,7x": reps x pounds, no pounds =
  no weight; `Past__c` = from before they started the program over). All Private, and no profile or permission set opens them.
- The activities a member can pick are the active values of `WCF_Workout_Log__c.Activity__c`: change them there.
- `classes/WCF_Fitness.cls`: shared rules. Not a REST class, so it needs no class access.
- `classes/WCF_MemberFitness.cls`: `/services/apexrest/wcfmemberfitness/v1/*`, run by the member service user (`WCF_Member_Service`).
- `classes/WCF_AppFitness.cls`: `/services/apexrest/wcffitness/v1/*`, run as the staff member (class access in `WCF_App_User`). `items`, `save`, `show`,
  `hide` and `remove` are for any admin (`WCF_Admins`). `shared` is only for the `WCF_Fitness_Viewer` custom permission
  (permission set `WCF_Fitness_Viewer`): days and minutes of members who share, from the day they turned it on.
- `objects/WCF_Member_Workout__c`: a workout a member built (`Plan__c`: one line an exercise, "name | sets | reps | rest | note"). Sets logged for one are
  `WCF_Lift_Log__c` rows with `Workout__c` filled in and no program. `classes/WCF_MemberWorkouts.cls`: `/services/apexrest/wcfmemberworkouts/v1/*`, run by
  the member service user (class access in `WCF_Member_Service`). `WCF_Community_Post__c.Workout__c` and `WCF_Community_Message__c.Workout__c` hold the copy
  that was shared. Deploy the object and the four fields first, then `WCF_Fitness`, `WCF_MemberWorkouts`, `WCF_Forum`, `WCF_MemberForum`,
  `WCF_MemberMessages`, `WCF_AppForum` together, then run `WCF_MemberWorkoutsTest`, `WCF_ForumTest`, `WCF_MessagesTest`, `WCF_FitnessTest` and `WCF_PersonMergeTest`.
- Nobody on staff gets a member's sets from these classes, shared log or not. A program or exercise that is hidden is out of the member's answer; their sets stay.
- Leaderboard (Seth, Dec 24 2026): `objects/WCF_Leader_Result__c` is one result a member sent: Waiting, Posted or Sent back. Private, opened by no profile or permission
  set. `Proof_Key__c` names the proof file in the app's storage, and is emptied when someone decides, unless the member chose to show the video of a posted result (`Show_Video__c`). `classes/WCF_Leaderboard.cls` has the events and who shows (not a REST
  class). `WCF_MemberLeaderboard` (`/wcfmemberleaders/v1/*`, class access in `WCF_Member_Service`): one leaderboard for everyone with an account, except someone
  taken out of the program (Seth, Dec 24 2026). `WCF_AppLeaderboard` (`/wcfleaders/v1/*`, class access
  in `WCF_App_User`): any admin, never for their own result. `WCF_LeaderboardTest` covers all three.
- Merging two records keeps both logs. If the two disagree about sharing, the log is not shared until the member turns it on again.
- To turn it on in an org: deploy all of the above with `WCF_AppAccess`, `WCF_AppApi` and the newest `WCF_Member_Service`, run `WCF_FitnessTest`,
  `WCF_LeaderboardTest` and `WCF_PersonMergeTest`, then set `MEMBER_FITNESS` to "1" on the Worker, and `WORKOUT_MAIL` to the address members send their own workouts to.

## Blood work (Seth and A.J., Dec 28 2026)
- `objects/WCF_Lab_Report__c` is one blood test a member saved (day, lab, how many lines, how many outside the paper's own range), `WCF_Lab_Line__c` one line of it. Private, opened by no
  profile or permission set. There is no field for the paper: it is read on the member's device and never sent.
- `classes/WCF_Labs.cls` has the rules both sides and the dogs' lab results share (not a REST class). `WCF_MemberLabs` (`/wcfmemberlabs/v1/*`, class access in `WCF_Member_Service`) answers for the
  signed-in member. `WCF_AppLabs` (`/wcfapplabs/v1/*`, class access in `WCF_App_User`) answers only holders of `WCF_Lab_Viewer` ("Blood work" on Staff access), never about themselves. View only. `WCF_LabsTest` covers them.
- To turn it on in an org: deploy the objects, the custom permission and `WCF_Lab_Viewer`, the classes with `WCF_AppAccess` and `WCF_AppApi`, give the two REST classes their class access, run
  `WCF_LabsTest`, `WCF_AppAccessTest`, `WCF_AppDogsTest`, `WCF_MemberDogHealthTest` and `WCF_PersonMergeTest`, then set `MEMBER_LABS` to "1" on the Worker. No records to load.

## The workbook in the lessons (Seth and A.J., Dec 24 2026)
- `objects/WCF_Workbook_Entry__c` is one thing a member wrote: Note, Question, Thought or Answer. Private, opened by no profile or permission set. `Shared__c` says the member was told that staff can read it, and
  never changes once written: off means it was written while notes were private, and staff never get it. `WCF_AppWorkbook.noteSides` says who reads notes: super admins and community moderators (both sides), `WCF_Class_Staff` (the class side), the Handler training role (the dogs' side). `WCF_Workbook_Prompt__c` is a question or exercise WCF puts in a lesson; `WCF_Workbook_Faq__c` a question WCF keeps getting, for staff only.
- `Carry__c` on a prompt (one class week, 1 to 6) shows the member's own answer to it again in Week 7. `objects/WCF_Workbook_Cue__c` is one service branch cue for the class workbook (A.J.'s participant workbook,
  Dec 29 2026): for one week, or with no week as part of the branch's full list. Members see a branch's cues once an admin shows them, opened on the branch in their own `Contact.Branch_or_Service__c`.
- `objects/WCF_Workbook_Part__c` is one thing a week of the class workbook teaches, or with no week the whole program (Seth, Dec 29 2026): a title, when to use it, the text and its place. Private, opened by no
  profile or permission set. Members in a class, and those who finished, read a part once an admin shows it. The Check-in page's lessons (`WCF_Form_Text__c`, `lesson.<name>.title`, `.week` and `.body`) stand in
  their week too; `lesson.<name>.when` and `.place` (1 to 999; 500 without one) are read by the workbook only. `GET book` on `WCF_MemberWorkbook` is all of it with the member's own entries.
- `Lesson__c` on a prompt (Seth, Dec 30 2026: a week is its lessons, the guided reflections and the member's notes) names the lesson of its class week that the question stands under: a part by its
  `Title__c`, a Check-in lesson by `lesson.<name>`, so the same value fits every org. Staff choose it from that week's list (`lessons` in `GET prompts`, `WCF_Workbook.lessonNames`) and `prompts/save` refuses any
  other name; blank, or a name nothing shown in that week has, and members find the question with the guided reflections. A new title on a part goes to its questions in the same save. A part moved to another
  week, or deleted, leaves them where the Prompts tab says so. A member's note under a lesson is an entry with the lesson's place and title in `Slide_Number__c` and `Slide_Title__c`: no field of its own.
  To add it to an org that has the workbook: deploy the field, then `WCF_Workbook`, `WCF_AppWorkbook`, `WCF_MemberWorkbook` and `WCF_WorkbookTest` together, run `WCF_WorkbookTest`, then choose each
  question's lesson (WCF's list is kept outside this repo; through `POST prompts/save` as an admin). Until a lesson is chosen the app shows every question with the guided reflections.
- `classes/WCF_Workbook.cls` has the rules both sides share (not a REST class). `WCF_MemberWorkbook` (`/wcfmemberworkbook/v1/*`, class access in `WCF_Member_Service`) answers for the
  signed-in member. `WCF_AppWorkbook` (`/wcfworkbook/v1/*`, class access in `WCF_App_User`): the class side for `WCF_Class_Staff`, the dogs' side for the Handler training role, prompts and branch cues for any admin.
  `WCF_WorkbookTest` covers all three.
- To turn it on in an org: deploy the five objects, then the classes with `WCF_MemberKnowledge` and `WCF_AppTodo`, give the two REST classes their class access, run `WCF_WorkbookTest`, `WCF_AppTodoTest`
  and `WCF_PersonMergeTest`, load WCF's prompts, branch cues and reading (kept outside this repo; through `POST prompts/save`, `cues/save` and `reading/save` as an admin, since nobody can open the objects), then set `MEMBER_WORKBOOK` to "1" on the Worker.

## Staff access: a super admin gives and takes away app roles (Seth, Dec 22 2026)
The app's Staff access page. A super admin gives or takes away WCF's own app roles for other staff, with a reason.
It is not a general permission manager: profiles, Salesforce admin powers, new users and anything not on the list
below stay in Salesforce Setup.
- `classes/WCF_AppAccess.cls` — `/services/apexrest/wcfappaccess/v1/*`: `GET access` (roles, who holds them, the
  latest 50 changes), `POST request` (checks the rules and writes the change down as Started), `POST apply` (checks
  them again and makes it). Two calls because Salesforce won't save a permission set assignment and a normal record
  in one go; it also means no change can happen without its line in the log. It runs in system mode, so a super
  admin needs no Salesforce admin powers, and the rules in the class are the only thing deciding. In short:
  - Only the permission sets in `ROLES`, and only while the permission set carries no Salesforce admin power
    (Manage Users, Modify All Data and the like). A new app role is added there and in `src/lib/staff-access.ts`;
    `test/staff-access.test.ts` fails when the two lists differ.
  - Nobody changes their own access, super admins included. So nobody can raise their own, and the last super admin
    can't be removed here: whoever does the removing is always still one.
  - Only switched-on staff users are listed or can be given a role (a leftover role on a switched-off login does nothing, but
    counts again if someone switches it back on, so take the roles off in Setup); never the integration users. Every role needs `WCF_App_User`
    first, and taking that away takes every other listed role with it.
  - One safety lead and one deputy at a time, never the same person. The Board Secretary and Chair are two people.
  - Service dog applications, Class teams and Form problems (`NO_TRACK`) are for people on no track, because each opens more than
    a track may see: they are refused to someone on a track, and a track is refused to someone who holds one. Before Dec 23 2026
    they weren't on the page, so someone with every role still couldn't open the Service Dog page. `WCF_Resiliency_Zoom` and
    `WCF_Form_Errors` are in the org and not kept here; an org without them shows them as not set up yet.
  - A role held through a permission set group is shown but changed in Setup.
  - `WCF_Board_Director` is left out on purpose: directors are not staff, and their sign-in stays off for now.
- `objects/WCF_Access_Change__c` — the log: who, for whom, role, give or take away, reason, when, and how it ended
  (Started, Done, Refused, Failed). Private, and no field access for anyone: the app reads it for super admins.
  Salesforce's own Setup Audit Trail records the same assignments independently.
- `customPermissions/WCF_Super_Admin` + `permissionsets/WCF_Super_Admin` — who may open the page. The class is open
  to this permission set only (not to `WCF_App_User`), and it also checks the custom permission. A Salesforce admin
  without it is refused too.
- `WCF_AppGovernance` marks a holder of `WCF_Super_Admin` in the quarterly access review.
- `classes/WCF_AppAccessTest.cls` — tests, with made-up users.
- Deploy order: the object and its fields, the custom permission, `WCF_AppAccess`, `WCF_AppAccessTest`, the
  permission set, then `WCF_AppGovernance`. Assign the first super admin in Setup (with `WCF_App_User`); a second
  one is worth having, because nobody can fix their own access here.
- The Dec 23 2026 change (three more roles): `permissionsets/WCF_Service_Dog_Reviewer`, then `WCF_AppAccess` with its test, then
  the app. The app first would offer roles the class refuses as unknown.
- Production: same order, after the sandbox test and Seth's go-ahead.

## Staff access by track (Seth, Dec 23 2026: "management for tracks" instead of named staff)
One manager per track, and one step on the Staff access page to give or take it. Leadership holds no track and sees what
their profile allows, as before. Who is on which track is in Salesforce only, never in this repo.
- One account per track (Seth, Dec 23 2026: "There will just be a resiliency and a community relations account, and we will hand
  out the account to the individuals responsible"), as canine operations has. One person at a time: the activity log, approvals
  and the own-record rule all go by the account. To hand one over, in this order: (1) take the track away on the Staff access
  page, which signs the old holder out of the app and ends their AI agents (a new password alone does not); (2) in Setup,
  change the name on the user, reset the password and remove the old holder's sign-in verification; (3) clear
  `WCF_Staff_User__c` on the old holder's own Contact and set it on the new holder's, if they have ever been a participant or
  applicant: the account's address isn't theirs, so without it they could open their own record; (4) give the track back.
- `permissionsetgroups/` — `WCF_Resiliency_Track`, `WCF_Facilitator_Track`, `WCF_Canine_Track`, `WCF_Community_Track`. Each is app sign-in, the track's
  own permission set (`permissionsets/WCF_Track_*`: the records it opens, API sign-in, its marker) and the app roles that
  belong to it. Never a safety, score, money, board, agent or super admin role (`TRACK_PARTS` in `WCF_AppAccess`, and a test).
  `WCF_Google_Chat` (in the org, not kept here) is part of the Resiliency group, for "Update Google Chat now".
- `customPermissions/WCF_Track_*` — one marker per track, plus `WCF_Track_Limited`, which every track carries.
- `restrictionRules/` — keep a track to its own records in Salesforce itself, whatever the page or report:
  `WCF_Track_Own_Outreach` (follow-ups whose `Track__c` equals `WCF_Track__c` on the user), `WCF_Track_K9_Programs`,
  `WCF_Track_K9_Removals` and `WCF_Track_Resiliency_Removals`. `WCF_Service_Dog_Reviewer_Programs` and `_Outreach` do the same
  for someone who holds only the `WCF_Service_Dog_Reviewer` permission set. Salesforce allows two active rules an object, so
  the reviewer and the canine track share `WCF_Track_K9_Removals` (custom permission `WCF_Dog_Removals_Only`).
  Never key a rule on the Minimum Access profile: it would limit every new staff login. A changed rule doesn't act inside a save
  that isn't finished yet, so a test of what it hides goes in a later save. Production calls the shared rule
  `WCF_Service_Dog_Reviewer_Removals`: switch that one off before bringing `WCF_Track_K9_Removals` there.
- `classes/WCF_AppTracks.cls` + `triggers/WCF_OutreachTrackTrigger.trigger` — which track each follow-up reason belongs to,
  stamped on every follow-up. High-risk and check-in follow-ups are "safety": no track sees them unless the person
  also holds a safety role. A reason not on the list is "other": leadership only, until it is added there.
- `WCF_AppAccess` — `role` may be a track's group name. One track a person; only on a Minimum Access profile (a track adds
  access, it can't take any away); only while the group is made of its own parts with no admin power. Giving one sets
  `WCF_Track__c` on the user, taking it clears that and takes app sign-in too. Assign tracks there and not in Setup:
  without the field the person sees no follow-ups, and the page offers to finish it.
- `WCF_AppApi` — another track's pages answer 403, the person page shows only their own program's progress, a follow-up
  can't be handed to someone on another track, and `GET me` tells the app the track for its menu.
- `classes/WCF_AppTracksTest.cls` — a made-up manager on each track, on a Minimum Access profile with nothing else: what
  opens and what is refused. `WCF_AppTestRoles.onTrack` makes one. `System.runAs` can't sign in through a browser.
  `classes/WCF_AppTracksWorkTest.cls` presses the save buttons on each track's own pages the same way, and as the other two
  tracks. A new button on a track's page gets a line there: a role made for an administrator can miss a field it writes.
- Leadership and class attendance: `WCF_App_User` no longer opens `Attendance__c`, `Makeup_Video__c` or `Session_Feedback__c`.
  Give the System Administrator profile read on those fields (edit on `Approved__c` and `Approved_At__c`), on
  `WCF_Outreach__c.Track__c` and on `User.WCF_Track__c` BEFORE deploying the smaller `WCF_App_User`.
- Community relations also needs Salesforce's own Marketing User box on their user (Setup, not the Staff access page) before they
  can put a new event in the app: Salesforce makes no campaign without it. Everything else on that track works without.
- Deploy order: the two fields and the custom permissions, the admin profile's field access, `WCF_Track_*` permission sets, the
  groups (wait for status Updated), `WCF_AppTracks`, `WCF_AppStaff`, `WCF_AppSafety`, `WCF_AppViews`, `WCF_AppApi`, `WCF_AppAttendance`,
  `WCF_Forum`, `WCF_AppAccess` and the trigger together, the tests, the safety permission sets, `WCF_App_User`. Then
  resave open follow-ups once so each gets its track, and last switch the restriction rules: old ones off, new ones on.
- Production, one person at a time with Seth's yes for each: anyone who already has service dog access through
  `WCF_Service_Dog_Reviewer` gets the canine track INSTEAD of it, in the same sitting as the rule switch. `WCF_AppAccess`
  refuses the track until that set is taken away.
- A login on no track that is not a Salesforce administrator (the January test's staff testers, Dec 29 2026): Minimum Access profile,
  `WCF_App_User`, the roles it needs, and `permissionsets/WCF_All_Programs`. That set opens the records the four track sets open, plus
  `Opportunity.AccountId` and the donor's billing address, which the Development and Giving pages read. It has no marker, no delete, no View All and
  no admin power. It is given in Setup, not on Staff access. When a track set gets a new object or field, add it here too.

## Member community (Seth, Dec 20 2026: the community moves from Mighty Networks into the web app)
Posts and replies between the people in a class, and between graduates. Built switched off: the app asks for none of
this until its `MEMBER_COMMUNITY` var is "1", and members see nothing until a super admin opens the community.
Two things were still open with A.J. when it was built (who moderates, and how a post about self-harm is handled), so
both are settings here, not code, and nothing below is a promise to anyone.
- `objects/WCF_Community_Post__c` — one post or reply: who wrote it (a Contact, or the staff user for a post made as
  WCF), the space (a class, or Graduates), the thread it replies to, the words, where it stands (Waiting, Shown,
  Hidden, Removed), why it is waiting, whether it matched a watch phrase, and the last decision on it. Private sharing.
- `objects/WCF_Community_Report__c` — a member's report of a post: the post, who reported, the reason picked, open
  or closed. One per member per post. The app never shows who reported.
- `objects/WCF_Community_Setting__c` — one row (Key `community`): open, posting, read every post first, hold a post
  that matches a watch phrase, show the support note, how many reports make a showing post wait again (0 to 5), and
  the watch phrases. With no row the built-in settings apply: closed, and once open
  posts show right away (Seth, Dec 28 2026). A showing post that matched a watch phrase is on the moderators' list, and counted
  on Everything waiting, until one of them leaves it up or takes it down.
- Topics, groups, photos and private messages (Seth, Dec 23 2026). All of it is off in the built-in settings: a super
  admin switches photos, private messages and the notice emails on, and moderators add the topics and groups.
  - `objects/WCF_Community_Group__c` — a topic (a label on posts in the Graduates space) or a group (a space graduates
    join and leave). Closed, never deleted. `WCF_Community_Membership__c` — who has joined which group.
  - `objects/WCF_Community_Member__c` — one row per member: private messages on, the version of the message rules they
    agreed to and when, email notices on, and when they last looked, read and were emailed.
  - `objects/WCF_Community_Conversation__c`, `WCF_Community_Message__c` — private messages between two classmates or two graduates.
    `WCF_Community_Block__c` — who blocked whom. Nobody is told they were blocked.
  - A post gains its topic or group, and one photo (a Salesforce File on the post) with its description. A report
    points at a post or a message. Every one of these is Private sharing, with no field access for anyone.
- Subjects and replies to replies (Seth, Dec 24 2026: "a little bit more like Reddit"). `Title__c` is a post's subject: every new one
  has it, and an older one without shows how its words begin. `Reply_To__c` is the reply a reply answers, empty when it answers the post;
  `Parent__c` stays the post that started the thread, at any depth, so moderating, notices and the order of a space didn't change. `feed`
  and `page` send posts with how many replies there are and when the newest was shown (on the board only whether one is new), never the
  replies' words. `thread` sends one post with every reply under it, 500 at most, and says how many are missing. A reply that no longer
  shows comes as "gone", with only its Id, its time and what it answered, so answers under it keep their place. Watch phrases are looked for in
  the subject too. No votes and no scores. Deploy order: the `Reply_To__c` field, then `WCF_Forum`, `WCF_ForumFeatures`, `WCF_MemberForum`,
  `WCF_AppForum` and `WCF_ForumTest` together, before the site: the new site asks for `thread`. In the minutes between, the older site shows posts without their replies.
- Posting without a name (Seth, Dec 24 2026): one more space, `Board` in `WCF_Community_Post__c.Space__c`, for everyone in a class and every
  graduate. Off until a super admin ticks `WCF_Community_Setting__c.Board__c`. The writer is saved like on any post, but members get no name, photo,
  handle or time of day, and blocking someone or a writer leaving changes nothing they see. Moderators get these posts without the name and ask for
  it one post at a time (`POST writer`), which the app logs. To add it to an org that has the community: the field and the picklist value first,
  then `WCF_Forum`, `WCF_MemberForum`, `WCF_ForumNews`, `WCF_AppForum` and `WCF_ForumTest` together; run `WCF_ForumTest`, `WCF_MessagesTest`.
- Alumni, posts from WCF and rewards (Seth and A.J., Dec 24 2026). Members read "Alumni" where Salesforce still says Graduates.
  - Two spaces only WCF writes in, `WCF` and `Standard` in `Space__c`, for everyone in a class and every graduate. Members see each once
    it has a post, and can't reply or report there.
  - A post from WCF can carry a title, a photo, a video (`Video__c` is a key in the app's private storage, never a link) and a feature: a Spotlight for a
    month, or a Reward with what WCF sent. One about a person (`About__c`) waits as "Their yes" until they say yes in the app, and only that shows it.
    `classes/WCF_ForumFeatures.cls` has the rules. Nothing here counts workouts: staff decide every reward.
  - `WCF_Community_Member__c` gains Open To Being Contacted (their own switch), Can Help With and Class Coach (a moderator names them).
    `classes/WCF_ForumContacts.cls` decides who is listed. `WCF_Community_Conversation__c.Open_Contact__c` marks a conversation that began that way.
  - To add it to an org that has the community: the new fields and the new values of `Space__c` and `Held_For__c` first, then `WCF_Forum`, `WCF_ForumFeatures`,
    `WCF_ForumContacts`, `WCF_MemberForum`, `WCF_MemberMessages`, `WCF_ForumNews`, `WCF_AppForum`, `WCF_AppTodo`, `WCF_MemberApi` and the tests together, before the app.
    No permission set changes: the new classes are only called by ones the app already reaches. Run `WCF_ForumTest`, `WCF_MessagesTest`,
    `WCF_PersonMergeTest`, `WCF_MemberApiTest`, `WCF_MemberPhotoTest`, `WCF_AppTodoTest`.
- `classes/WCF_Forum.cls` — the rules both sides share: the settings, who is in a space (the same lists as
  `WCF_MemberApi`'s classmates and graduates; a test fails if they drift apart), cleaning a post's text, and watch
  phrases. A watch phrase match only puts the post in front of a moderator (and comes first in their list). It never
  creates an outreach, a flag or any record about the person: a trained person reading the post decides what happens.
- `classes/WCF_MemberForum.cls` — `/services/apexrest/wcfmemberforum/v1/*` for the member service user (`without
  sharing`; the Contact always comes from the app's session): `GET feed`, `new`, `photo`, `POST page`, `thread`, `post`,
  `photo`, `reply`, `report`, `remove`, `group` (join or leave), `about` (their yes or no to a post about them), `seen`, `notices`. A member reaches only their own class's space and, once finished, the graduates' space. Others appear as
  first name and last initial. Nobody can post while the community is closed, posting is paused, or nobody holds the
  moderator role. 40 posts a day at most per member.
- `classes/WCF_MemberMessages.cls` — `/services/apexrest/wcfmembermessages/v1/*` for the same service user: the lists, `turn`
  (on or off), `open`, `send`, `report`, `remove`, `block`. Graduates only, both people must have turned messages on, and
  one message waits until the other person answers. Staff can read a message only when it is reported.
- `classes/WCF_ForumNews.cls` — what is new for a member since they last looked (`GET new`), and, for the app's hourly email,
  `GET due` (Contact Ids of members with something new and email notices on) and `POST noticed`, all on `WCF_MemberForum`'s
  address. At most one email until the member next looks. `GET due` also deletes for good any photo a post never used
  (a File still titled "Community photo, not on a post yet (WCF app)" half an hour after it was added).
- `classes/WCF_AppForum.cls` — `/services/apexrest/wcfappforum/v1/*` for staff: `GET overview`, `photo`, `POST space`,
  `decide` (show, or hide with a picked reason), `writer` (who wrote one post on the board), `message` (decide on a reported private message: the moderator gets that
  message and the few before it, nothing else), `group` (add, change or close a topic or group), `say` (post or reply as
  WCF), `settings`. Moderators (custom
  permission `WCF_Community_Moderator`) read and decide; super admins (`WCF_Super_Admin`) change the settings; neither
  role gives the other. A moderator can't decide on a post they wrote as a participant (`WCF_AppSafety.isOwn`).
  The community can't be opened while nobody holds the moderator role.
- `customPermissions/WCF_Community_Moderator` + `permissionsets/WCF_Community_Moderator` — who moderates. Given on the
  app's Staff access page (it is in `WCF_AppAccess.ROLES`), never named in this repo.
- `permissionsets/WCF_Member_Service` gains `WCF_MemberForum` and `WCF_MemberMessages`; `WCF_Super_Admin` gains `WCF_AppForum`.
- `classes/WCF_ForumTest.cls`, `WCF_MessagesTest.cls` — tests, with made-up people.
- Deploy order: the nine objects and their fields, the custom permission, `WCF_Forum`, `WCF_ForumFeatures`, `WCF_ForumContacts`, `WCF_MemberForum`,
  `WCF_MemberMessages`, `WCF_ForumNews`, `WCF_AppForum`, `WCF_AppTodo`, `WCF_MemberPhoto`, the tests, the changed `WCF_AppAccess`, then the three permission sets. Only then set the app's
  `MEMBER_COMMUNITY` var to "1".
- Before members are moved over (A.J., Dec 21 2026): a transition date, named moderators with their hours, and a test
  of member reporting and of handing an urgent post to the safety lead. None of that is decided here.
- A Google Chat notice says when a post matched a watch phrase or was reported, or a private message was (Seth, Dec 29
  2026; `WCF_ChatAlerts`, above).
- Not built yet: a moderator's "hand to the safety responders" step, and pausing one person's posting or messages. Both
  wait for A.J.'s answers.
- Production: same order, after the sandbox test and Seth's go-ahead.

## Alerts and report settings (Seth, Dec 21 2026)
"The daily reports should show up as alerts", and super admins adjust the report emails and who gets them.
Sandbox first; Production only with Seth's go. No report email changes until a super admin changes its setting.
- `objects/WCF_Alert_Setting__c` (one row per alert kind or report email, key `alert.<kind>` / `report.<key>`:
  on or off, everyone or chosen people, hidden sections, Google Chat space) and `WCF_Alert_Recipient__c`
  (master-detail: a chosen User for an alert, or a staff address-book key for an email). No participant data.
- `objects/WCF_Alert_Inbox__c` — Private, one per staff user (owner): the alerts they marked done (keys only, 30 days).
- `customPermissions/WCF_Alerts_Admin` + `permissionsets/WCF_Alerts_Admin` — opens and changes the settings. Seth only
  for now. Also needs `WCF_App_User`.
- `classes/WCF_AlertSettings.cls` — the catalogue (alert kinds, report emails, sections), the locks (WCF Admin on
  every summary, info@ on every daily summary; high-risk results on for every safety responder, Google Chat safety
  space or off), and the settings screen. Report emails and Chat notices load it by name (Callable: `active`,
  `recipients`, `shows`, `chatSpace`), so a scheduled report job never blocks its deploys. Recipients come only
  from the staff address book the emails already use (`WCF_Outreach` staff keys); addresses never enter the app's code.
- `classes/WCF_AppAlerts.cls` — `/wcfalerts/v1/` feed (each daily-report item from the last 14 days, read as the
  user with USER_MODE, never their own record, high-risk to responders only, never a sign-up for an event marked
  Private, no scores, answers, notes or reasons),
  done/undone, settings. `WCF_AppAlertsTest.cls`.
- `permissionsets/WCF_App_User` — adds `WCF_AppAlerts` and create/read/edit on `WCF_Alert_Inbox__c`.
- Deploy order: the three objects, the custom permission, `WCF_AlertSettings`, `WCF_AppAlerts`, the test, then the
  permission sets. Needs `WCF_Outreach`, `WCF_Inquiry`, `WCF_ProgramReport`, `WCF_ServiceDogReport` in the org.
- Report emails read the settings only after each email class is changed to ask `WCF_AlertSettings` by name
  (sandbox patch first). Until then, settings show in the app but the emails keep their built-in recipients.

## Website events (sign-up campaigns)
- `classes/WCF_AppSiteEvents.cls` + `WCF_AppSiteEventsTest.cls` — `/services/apexrest/wcfsite/v1/*`, `with sharing`,
  USER_MODE, run as the signed-in staff member. Every call needs the custom permission `WCF_Website_Events`
  (403 without it). `GET access`, `GET overview` (sign-up campaigns that are active or started in the last 60 days),
  `GET campaign?id=`, `POST campaign` (a new volunteer sign-up campaign: name, start date = end date, description,
  Active), `POST campaign/active` (tick or untick Active). Only campaigns of record type `Volunteers_Campaign`.
  Does not create Volunteer Jobs or Shifts.
- `customPermissions/WCF_Website_Events` + `permissionsets/WCF_Website_Events` — the class, `WCF_AppPromote` (App events, below),
  the custom permission, Campaign read/create/edit and its `App_` fields. Assign it to whoever runs the website's event lists. Making campaigns
  also needs the user's **Marketing User** box ticked.
- Needs: Campaign record type `Volunteers_Campaign`, Campaign `Type` value `Other`, `Status` value `In Progress`.
  The website's volunteer sign-up form puts people on the campaign named in `?wcf_event=`.
- Deploy order: custom permission, `WCF_AppSiteEvents`, `WCF_AppSiteEventsTest`, permission set. Sandbox first.

## Volunteers and donors (Seth, Dec 23 2026)
Anyone can have an account, not only people in a program, and people in a program can volunteer and give from the same one.
- `classes/WCF_MemberEvents.cls` + test — `/services/apexrest/wcfmemberevents/v1/*`, for the member service user (`without
  sharing`, Contact always from the app's session). Replaces `WCF_MemberCommunity`, which was for graduates only.
  - `GET me`: first name, and `program`: whether WCF has them in a program, now or before (an interest form or status, an
    intake invitation, a check-in result, a class, an application, a dog). The app shows program pages only then.
    `application`: `started` while a service dog application is saved and not sent; `asked` for someone in no program who has a
    "Service Dog Application" follow-up, or an unused fee code made out to their email address. It only shapes their Home and menu.
  - `GET events`: up to 20 active Campaigns that haven't ended. Record type `Volunteers_Campaign` (the ones Form 32 offers)
    shows by itself unless `App_Listing__c` is Hidden or Private; `Event` and `Fundraising` show only when staff chose Show
    or Featured; no other record type ever shows. A volunteer event's `Description` is used when nothing is written for the
    app; another campaign's never is.
  - `POST events`: a Campaign Member, Status Confirmed, or Canceled (Completed and No-Show are left alone). It adds those two
    statuses to a campaign that doesn't have them. `WCF_EventSignups` counts volunteer events in the community relations
    daily and weekly, not sign-ups to an `Event` or `Fundraising` campaign: staff see those on the App events page.
  - `GET volunteering`: whether they offered to help, their skills, and their own completed Volunteer Hours. `POST skills`
    saves Form 7's skills (`GW_Volunteers__Volunteer_Skills__c`, so `WCF_VolunteerSkillsTrigger` sets the groups) and ticks
    `Interested_in_Volunteering__c`, so `WCF_Inquiry` opens the usual "Volunteer Application" outreach. A ZIP code sent with
    them is saved as the mailing ZIP code only when the Contact has no street, city or ZIP code yet.
- `classes/WCF_MemberSignup.cls` + test — `POST /services/apexrest/wcfmembersignup/v1/account`, for the member service user:
  which Contact a new account belongs to, once the person has typed a code emailed to them. No Contact with the address: one is
  made (Lead Source Web). Exactly one, with that name, in no program: that one. Anything else waits in the app's "Accounts
  to approve" and nothing is made or changed. When WCF already invited the address, the invited Contact counts only if
  the name typed is theirs, so someone who shares the address never opens that record. The address is looked up in Email by its
  index and in the other three email fields by Salesforce's search, then read again exactly: one query over all four reads every Contact.
- `classes/WCF_AppPromote.cls` + test — `/services/apexrest/wcfpromote/v1/*`, `with sharing`, USER_MODE, custom permission
  `WCF_Website_Events`: the App events page. Lists every active, upcoming campaign of the three record types with its number
  of sign-ups, adds one, and changes an event's dates and `App_` fields. A campaign's name and `Description` are never changed.
  - Volunteering means agreeing to WCF's volunteer policies and waiver. The app sends `terms` (the version in force) with every
    `POST skills` and `POST events`, and `wording` when the person ticked the box. Offering, or signing up to help at a volunteer
    event, with no agreement to that version is refused (`409 agree_first`) and changes nothing. Coming to an event as a guest needs none.
- `objects/WCF_Volunteer_Agreement__c` — one time a person agreed: when, which version, the words, and the event if there was one.
  Made only by `WCF_MemberEvents`; a validation rule stops it being edited. It's under the Contact, as "Volunteer Agreements". Both this and
  the event note can move to another Contact, so merging duplicates and undoing it keeps them with the right person.
- `classes/WCF_AppEventSignups.cls` + test — `/services/apexrest/wcfeventsignups/v1/*`, `with sharing`, USER_MODE, permission set
  `WCF_Volunteer_Staff`: the Event sign-ups page. Every event of the three record types with a date from the last year on (in the app
  or not, never a Private one) with its counts; one event's people; people by name or by what to ask them first for; one person's
  events, agreement and notes; and adding or removing a note. "Came" = status Completed or Attended, or hours or a check-in on the
  event's volunteer job. "Sent" (Salesforce's own first status) counts as invited, not signed up.
- `objects/WCF_Event_Note__c` — a staff note: how it went (`Rating__c`), what to ask them first for (`Prioritize_For__c`), the words, the
  event if there was one, and `Removed__c`. The app offers whatever values the two picklists have, so WCF can change
  `Prioritize_For__c` in Setup. The totals count the ratings "Great job" and "Had problems" by name: keep those two.
- `objects/Campaign/fields/App_*` — what the app shows about an event: `App_Listing__c` (Show, Featured, Hidden, Private; blank =
  a volunteer event shows, others don't), `App_Title__c`, `App_Time__c`, `App_Place__c`, `App_Details__c`, `App_Link__c`,
  `App_Button__c`, `App_Image__c`. The event's own page also has `App_Address__c` (a link to directions), `App_Cost__c`, `App_Who__c`,
  `App_Bring__c` and `App_Know__c` (parking, children, dogs). Blank ones don't show: the app never fills a gap. These five go in
  before `WCF_MemberEvents` and `WCF_AppPromote`, which read them.
- **An invite-only event: set `App_Listing__c` to Private on its campaign.** It then can't be put in the app from the App events page.
- `classes/WCF_AppEventPlan.cls` + test — `/services/apexrest/wcfeventplan/v1/*`, `with sharing`, USER_MODE, permission set `WCF_Volunteer_Staff`: planning
  one event of the three record types, never a Private one. `GET plan`, `photos`, `photo`, `file`; `POST save` (`what`: notes, shown, table, role,
  cost, income, seat, card, here), `remove` and `file` (a receipt on a cost, or a picture). Money in needs the Development or Spending
  role as well. Someone seated by staff joins the event's campaign. "Here" sets the campaign member to Completed, except at a
  volunteer event, which has its own check-in with hours. Notes, jobs, tables and guest cards are refused (`not_large`) unless the event is part of a large one.
- `classes/WCF_AppLargeEvent.cls` (tested in `WCF_AppEventPlanTest`) — `/services/apexrest/wcflargeevent/v1/*`, same access: large events such as the gala weekend. `GET list`, `one`,
  `file`; `POST save` (`what`: large, event, notes, role, cost, income), `remove`, `file`. A large event is a `WCF_Event_Plan__c` with a `Title__c` and no campaign; the plans of the events in it
  point to it with `Part_Of__c`. Taking an event out hides its tables from guests and keeps everything else. One can be deleted only while it is empty.
- `classes/WCF_AppEventChecklist.cls` + test — `/services/apexrest/wcfeventchecklist/v1/*`, same access: the checklist on a large event. `GET one`; `POST save` (`what`: task, lead, gate,
  measure, decision, section, about) and `remove` (an open question). What staff wrote is `WCF_Event_Check__c`, one row for each thing, with history on its status and person. An item is Verified or
  Not applicable only with words; a gate can't be a go while something in it is blocked, and only a hold over a blocked safety or legal item. Who marked it, and the day, come from Salesforce.
- Static resource `WCF_EventChecklist` (JSON): the items, parts, gates and usual leads. It is WCF's internal template, so it is kept in Salesforce and the project files, never in this repository.
  Added by hand in each org (Setup, Static Resources, private cache). Without it the page says the checklist isn't there yet. A new version keeps an item's `id`, so what was written about it stays.
- `objects/WCF_Event_Plan__c` (one per campaign, and one for each large event) with `WCF_Event_Table__c`, `WCF_Event_Guest__c`, `WCF_Event_Role__c`, `WCF_Event_Cost__c` and `WCF_Event_Income__c` under
  it. A cost or income taken off is marked `Removed__c`, never deleted. Receipts and pictures are Salesforce Files. The kinds of cost come from the
  `Category__c` picklist, so WCF can change them in Setup.
- `classes/WCF_MemberTable.cls` — `/services/apexrest/wcfmembertable/v1/*`, for the member service user: a guest's own table once staff show tables,
  their card, and the cards, each with its person's profile photo, of people at that table who said yes. Checked again on every photo.
  `WCF_Event_Guest__c.Share_Photo__c` is no longer read or set (Seth, Dec 27 2026: the photo is part of the card).
- `CampaignMember.Heard_About_WCF__c` and `Home_State__c` — two questions the app asks once after a sign-up (`POST about` in `WCF_MemberEvents`). The website's
  own sign-up form doesn't ask them yet. The first is a restricted picklist: its values are also `HEARD_ABOUT` in `src/lib/member-events.ts`.
- Event planning goes in as one deployment: its objects and fields, the classes above with `WCF_Giving` and `WCF_AppEventSignups`, then the permission sets `WCF_Volunteer_Staff`,
  `WCF_Development`, `WCF_Spending_Admin` and `WCF_Member_Service`.
- Deploy order: the fields, the two objects, `WCF_MemberEvents` + test, `WCF_AppEventSignups` + test (its test needs `WCF_Volunteer_Staff`), `WCF_MemberSignup` + test, `WCF_AppPromote` + test, then permission sets
  `WCF_Member_Service`, `WCF_Website_Events` and `WCF_Volunteer_Staff`, then the app, then `SUPPORTER_SIGNUP`. `WCF_MemberCommunity` + test can be deleted once
  the app that calls `WCF_MemberEvents` is live. Before Production, check the org's flows, triggers and duplicate rules on
  Contact and Campaign Member: the service user now makes both.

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
  module early. Nobody gets their own: a trainer who is a dog handler too has their answers marked by someone else.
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
3. Lessons: `WCF_Training_Module__c.Lesson__c` holds a module's slides and notes as JSON, `{"v":1,"steps":[{"slide":1,"kicker":"","title":"",
   "lines":[{"t":"","b":true,"in":true,"note":""}],"notes":[…]}]}`. A step with `"slide":null` is a part of the chapter with no slide. A line
   kept back is `{"t":"what it was about","held":true,"use":"what to do instead"}`. Kinds of note (`k`): `h` (`l` 1 to 4), `p`, `call`, `care`
   (`t`), `ul`, `ol` (`items`), `table` (`head`, `rows`), `held` (`title`, `t`, `use`), `link` (`t`, `d`, `u`, https only). `worker/training-lesson.ts`
   drops anything else. Load it as a whole from WCF's lesson builder (in the project's files, never this repo). A module with no
   lesson still shows its files. Quiz answers and marking guides never go in it.
   Then attach each module's handbook chapter, slides and handouts as Files on the module record (PDF, PNG or JPG,
   under 4 MB each). Handlers can open them once the module is open to them. A PDF on Module 0 whose title starts "Full
   training packet" is also offered on the Training page itself.
4. Module 0's acknowledgment: fill `Ack_Text__c` and `Ack_Version__c`. Changing the version asks everyone to
   sign again before Module 1 opens.
Trainers mark written answers in the app (Handler training page) or on the Quiz Try record in Salesforce.

### One-on-one training sessions (Seth, Dec 24 2026)
- `objects/WCF_Training_Session__c` ("One-on-One Session"): what a handler asked for, the time and Zoom link, the trainer's own notes and the
  four parts the handler reads. Status: Asked, Scheduled, Done (shared), Cancelled. It follows the person through a merge and an undo.
- `classes/WCF_MemberTrainingSessions.cls` (`/wcfmembertrainsession/v1/*`, in `WCF_Member_Service`): a handler's own sessions, asking for one, another
  time, calling it off, and marking notes read. One open session a dog. Never the trainer's name or own notes.
- `classes/WCF_AppTrainingSessions.cls` (`/wcfapp/v1/training-sessions/*`, in `WCF_App_User`): `with sharing` + USER_MODE, for whoever may edit
  `Shared_On__c` (permission set `WCF_Training_Staff`). Nobody sees their own. A Zoom link that starts a meeting as its host is refused.
- `WCF_AppTodo` has the area `sessions`: asks without a time, and sessions that are over without shared notes.
- Deploy order: the object with its fields, the two classes with `WCF_AppTodo`, the tests (`WCF_TrainingSessionsTest`, `WCF_AppTodoTest`,
  `WCF_PersonMergeTest`), then `WCF_Training_Staff` and the class access in `WCF_App_User` and `WCF_Member_Service`.

## Emergency patch: a dog's page, insurance and training record (Seth and A.J., Dec 24 2026)

- `objects/WCF_Dog_Emergency__c`: one a handler and dog. What the handler typed, which parts they show (`Shows__c`), the patch's code, whether the page is
  up (`Page_On__c`), what they typed about their own health (`Own_Health__c`, one answer a question), the words they agreed to, how often it was opened, and their insurance. Private, and no permission set opens it: only Salesforce
  admins see it. To take a page down for someone, an admin unticks Page On.
- `classes/WCF_MemberDogTag.cls` (`/services/apexrest/wcfmemberdogtag/v1/*`), called by the member service user (`WCF_Member_Service`). `open` and `photo` answer
  whoever has the patch, and only with the parts the handler ticked. A full name and health details also need the words of Dec 25 2026 or later (`OWN_TERMS`).
  A new question goes in `OWN_FIELDS` and in the app's `src/lib/about-you.ts`; a test compares them.
- The training record reads `Evaluation__c` (a plain Pass only), `Training_Record__c`, the handler's modules, practice, and dog records.
- Deploy order: the object and its fields, `WCF_MemberHandler`, `WCF_MemberDogTag`, then `WCF_MemberDogTagTest` and `WCF_PersonMergeTest`. Then give `WCF_Member_Service`
  access to the class `WCF_MemberDogTag` (one record; don't deploy the whole permission set). No records to load.
- The app's switch is `DOG_EMERGENCY`. Settle the final web address before anyone prints a patch: the address is in the code.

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
- A try keeps the questions as they were asked (`WCF_Quiz_Attempt__c.Questions_Asked__c`), so changing or removing a
  question never changes a past try or its score. Tries from before Dec 23 2026 have none and show the question as it
  reads now. The page sends back the fingerprint of the questions it showed (`WCF_MemberKnowledge.version`); when they
  changed in between, the answer is `changed` and the member reads them again.
- Test: `WCF_MemberKnowledgeTest`.
- Staff side (Seth, Dec 23 2026: see, edit, add and remove questions, and see participants' scores):
  `classes/WCF_AppWeeklyChecks.cls` — `/services/apexrest/wcfweeklychecks/v1/*` as the signed-in staff member, only with the
  custom permission `WCF_Weekly_Checks`. Classes and enrollments are read with that person's own access; the quiz records
  are read and written in system mode, for the Resiliency course only, so the role gets no access to the handler
  training that shares those objects. A removed question is switched off, never deleted, and its number is never used
  again. Ten questions a week at most, and a week members see always keeps one. Nobody gets their own scores or
  answers as a participant. Any admin (`WCF_Admins`) without the role may read the questions and approve or hide a week,
  and gets no scores and no other change; My work shows them the weeks waiting. Test: `WCF_AppWeeklyChecksTest`.
- Approving a week stamps `WCF_Training_Module__c.Approved_By__c`, `Approved_At__c` and `Approved_Version__c` and switches
  the module on; hiding it switches the module off. "Changed since approved" = the stamped fingerprint no longer matches.
- Certificates: the certificate sender (`WCF_CertificateSender`, kept with the post-class certificate code, not in
  this repo) skips `held()` enrollments without stamping them. A daily scheduled job, `WCF_CertificateSweep` (kept
  with it), sends the ones no longer held, for Completed cohorts with the box ticked only. It is a schedule run as a
  staff admin, not a trigger: a trigger would run as the member service user, which can't build the certificate
  (found in the sandbox test). Deploy those after this class, then schedule the sweep once.
- `permissionsets/WCF_Weekly_Checks_Staff` — the "Weekly checks" role on Staff access: the staff side above, plus ticking
  `Knowledge_Checks_Required__c` on a cohort and reading `Knowledge_Checks_Done__c`.
Deploy after the handler training pieces: the fields, the custom permission, `WCF_MemberKnowledge`, `WCF_AppWeeklyChecks`, the
tests, then the `WCF_Member_Service` and `WCF_Weekly_Checks_Staff` permission sets. `WCF_MemberKnowledge` goes before the app:
an older app that sends no fingerprint still works with it, but this app needs the fingerprint it gives. The question text is WCF's course material:
load it as records, never in this repo.

## Class dates, the next class, class notes and time on forms (Seth and A.J., Dec 23 2026)
Built on the seat offers for Resiliency classes. Nothing is scheduled, and nobody is moved for missed sessions by itself.
- **Seats:** `classes/WCF_CohortSeats.cls` offers an open seat to the person who has waited longest **and whose dates fit**
  (`Contact.Class_Start_From__c` / `Class_Start_To__c`; empty or past dates mean any time works). `WCF_Seat_Offer__c` keeps each offer.
  A class offers seats only while its `Seat_Assignment__c` says so, which staff set under Set up a class.
- **Next class page:** `WCF_AppNextClass` (`/wcfapp/v1/next-class/*`): who is in the class, who is being held a place, who is waiting, and who
  has missed sessions. Hold a place, record a yes, take someone out, swap, move to the next class, keep in this class. A
  reason is needed when someone goes ahead of a longer wait. Taking someone out sends them no email. Nobody acts on their own record.
- **Missed sessions:** `WCF_ClassRules`. A miss is a night with attendance recorded for the class that the person was not at, at
  all, and did not make up in time. Not counted: a night Zoom sent nothing for, joining part of one, an open or finished make-up,
  a make-up link that went out late, nights before they joined. `WCF_Class_Rule__c` (a super admin changes it on the page): how
  many (2), and whether in a row (no). At that number, or with Week 1 missed and its required make-up not finished, the person is flagged for staff to review (Seth, Dec 29 2026:
  "moving them should be a manual step"). Worked out when a page asks, so there is no job: never schedule `WCF_ClassRules`. Staff press Move (they keep their wait date and get one
  email) or Keep, which saves the weeks reviewed in `Program_Enrollment__c.Misses_Reviewed__c`; another missed week flags them again. Leadership and Class planning
  see it on Next class and under Everything waiting, the Class facilitator track on the class dashboard (`/next-class/missed`, `keep` and `roll` only).
  The Week 1 rule in `WCF_Makeup` and the old one in `WCF_ResiliencyOps` (not in this repo) must not move or close anyone either: save their Dec 29 2026 versions with this.
- **Class notes:** `WCF_AppClassNotes`, `WCF_Class_Note__c`: how each person did, by facilitators. Never shown to the person.
- **Member side:** `WCF_MemberClassDates` (`/wcfmember/v1/class-dates/*`): pick dates, answer a held place, give a place up.
- **Time on forms:** `WCF_MemberFormTime` saves seconds for each part of a check-in or the service dog application in
  `WCF_Form_Time__c`, never an answer; `WCF_AppFormTime` gives staff the usual time, nothing for fewer than 5 people, and who
  went through one very fast.
- **Who:** `permissionsets/WCF_Class_Staff` ("Class planning" on Staff access; also in the Resiliency track). The member classes are in
  `WCF_Member_Service`: deploy that set only from the newest main.
- Deploy order: fields and objects, the classes, the permission sets, the track group, then the tests.

## Class facilitator track and the class dashboard (Seth and A.J., Dec 28 2026)
For someone who runs a Resiliency class and does none of the work before one.
- `permissionsetgroups/WCF_Facilitator_Track` = `WCF_App_User` + `permissionsets/WCF_Track_Facilitator` (marker `customPermissions/WCF_Track_Facilitator`). It reads people's
  names, classes, places and attendance, and writes slides and class notes. No contact, follow-up, seat offer or score fields.
- `classes/WCF_AppClassPeople.cls` (`/wcfapp/v1/class-people/*`, GET only): `class`, `person`, `intake`, `checkins`, `answers`. For this track and `WCF_Class_Staff`; `intake` and
  `checkins` for this track, the Resiliency track (Dec 31 2026) and the score viewer; `answers`, contact details and high-risk follow-ups for those two tracks only (Seth, Dec 28 2026). It reads workbook entries and all of these past the
  person's own access, after its checks, so none can be read any other way. The wording of the questions comes from `WCF_MemberCheckin.texts()`: deploy the two together.
- `WCF_AppNextClass.runs()` opens running a class, missed sessions to review, buddies, class notes and the class side of the workbook to the track; `allowed()` (seats, dates, time on forms) does not.
- `WCF_AppApi`, `WCF_AppTools` and `WCF_AppAlerts` refuse search, the person page and the timeline, and send no alerts, when `WCF_AppTracks.classesOnly()`.
- Deploy order: the custom permission; `WCF_AppTracks`, `WCF_AppAccess`, `WCF_AppSafety`, `WCF_AppNextClass`, `WCF_AppRunClass`, `WCF_AppBuddies`, `WCF_AppClassNotes`, `WCF_AppWorkbook`,
  `WCF_AppApi`, `WCF_AppTools`, `WCF_AppAlerts` and `WCF_AppClassPeople` together; the permission sets `WCF_Track_Facilitator` and `WCF_Class_Staff`; the group; then `WCF_AppClassPeopleTest`.
  Give the track on the Staff access page. The person needs a Salesforce user on a Minimum Access profile first.

## Class records: what happened at each class (Seth and A.J., Dec 29 2026)
Whoever taught a night files its record; two other people check it. It approves nothing and pays nobody.
- `objects/WCF_Class_Record__c`: one for each night of a class, and one more for each time a week is held again. `Session_Id__c` (unique) is the ID that goes on an
  instructor's invoice (`2027-Q1-C01-W03`; `-M01` for the first time it was held again). The class's part of it is set with its first record (`Code_Key__c`, unique) and stays when dates move.
- `objects/WCF_Class_Record_Change__c`: what a record said before, what it says now, why, who and when. Written with every correction, never changed.
- `classes/WCF_AppClassRecords.cls` (`/wcfapp/v1/class-records/*`): `list`, `one`, `summary`, `file`, `change`, `check`, `back`. No permission set opens the two objects: they are read and written
  past the person's own access, after its checks. `WCF_AppNextClass.runs()` may read, file and correct; `allowed()` (Class planning) checks, never their own, and the two checks are two sign-ins.
- A correction takes both checks off. It never writes attendance: a checker who finds another number than the app's says where the right one comes from.
- Classes before Jan 1 2027 can have a record, but are never called late (`starts`). Late means past the next weekday after the class.
- `WCF_AppTodo` lists what waits under `classRecords`.
- Deploy order: the two objects; `WCF_AppClassRecords` and `WCF_AppTodo` together; the permission sets `WCF_Class_Staff` and `WCF_Track_Facilitator`; then `WCF_AppClassRecordsTest`,
  `WCF_AppTodoTest` and `WCF_AppTracksTest`. No records to load.

## Setting up a class (Seth, Dec 31 2026)
A whole Resiliency class from the app: its name, seven dates, time, teacher and seats, when it offers seats and when its emails go out.
- `classes/WCF_AppClassSetup.cls` (`/wcfapp/v1/class-setup/*`): `board`, `create`, `details`, `schedule`, `quiet`, `waiting`, `place`, `seats`, `emails`, `start`, `remove`. Same role as class planning
  (`WCF_AppNextClass.allowed()`), and `permissionsets/WCF_Class_Staff` opens the class. No new fields or objects.
- Every change names the class as the page showed it (`stamp`); when someone changed it since, it is refused (`changed`).
- "Put everyone in the class" (`waiting`, then `place` for one person at a time; `WCF_CohortSeats.everyoneFor` and `place`): whoever holds a place, then the longest waits whose dates fit, while there are seats. Each gets the welcome email. `waiting` also counts
  who is waiting with no email address (`noEmail`): they can't be put in a class until staff add one.
  The offer is accepted for them with `Class_Time_Confirmed__c` left off, because nobody asked them. Someone already in the class stays and gets nothing twice. `place` and `seats` answer `too_early` until 7 days before the first class.
- What the org does by itself after a step, in flows and classes that are not in this repo: a new class gets a Mailchimp list; an enrollment sends the welcome email and, once there is a Zoom meeting, the person's own Zoom link;
  `Automation_Enabled__c` makes the Zoom meeting and sends the reminders (flow `WCF_Session_Reminder`, 5 PM Eastern on a class day, which also starts a Planned class) and feedback emails; new dates or a new time send everyone the new schedule 30 minutes later (`Schedule_Notice_Due__c`, which `quiet` clears).
- `classes/WCF_CohortStartNotices.cls`: one email 7 days before the first class to everyone placed in it before that day (whoever is placed later has just had the welcome email), and one that morning. Only classes with `Automation_Enabled__c`.
  It sends only where someone ran `WCF_CohortStartNotices.schedule()` (8 AM Eastern, every day), which `board` says in `firstNotices`. That emails real people: only with Seth's yes.
- **In the sandbox** a class made in the app gets a Mailchimp number no list has (`TEST_LIST`), because one without a number would make a real list in WCF's Mailchimp. Turning class emails on, or "Set up Zoom", makes a real Zoom meeting:
  test with a class whose name starts with ZZTEST and nobody real in it, then delete the meeting.
- The first person put in a class after a save to Salesforce took 17 seconds (Dec 31 2026, later ones half a second), so the Worker waits a minute for these steps, and the page asks once more about someone when no answer came.
- Deploy order: `WCF_CohortStartNotices`, `WCF_CohortSeats`, `WCF_AppClassSetup`, the permission set, then the tests.

## Running a class (Seth, Dec 23 2026)
One place for whoever holds the weekly Resiliency class: start it on Zoom, set its Zoom up, change each week's slides.
- `classes/WCF_AppRunClass.cls` (`/wcfapp/v1/run-class/*`): `class`, `zoom`, `start`, `slides`, `picture`. Same role as class planning.
- **Slides:** `WCF_Class_Deck__c` (one a week, `Key__c` W1 to W7) with a `WCF_Class_Deck_Version__c` for every save, newest in use. Pictures are Files on the
  deck. Load real course material in the app, never through this repo.
- **Zoom:** uses the Zoom classes already in the org (`WCF_ZoomApi`, `WCF_ZoomCohortProvisioner`, `WCF_ZoomSeriesSync`; not in this repo). `zoom` runs the
  provisioner, which makes the series and has Zoom email everyone enrolled without a link. `start` reads the meeting and passes on its host link, from two
  hours before a class until an hour after it ends. `WCF_Class_Staff` therefore opens the external credential `Zoom_S2S` (principal `WCF_Zoom_Principal`).
- **The sandbox's Zoom credential reaches WCF's real Zoom account.** Test only with a class nobody real is enrolled in, and delete the meeting after.
- Deploy order: the two objects, `WCF_AppRunClass`, the permission set `WCF_Class_Staff`, the track group, then `WCF_AppRunClassTest` and `WCF_AppTracksWorkTest`.
- Check live once: that the host link opens the meeting as host without asking for a Zoom sign-in.

## Battle buddies (Seth and A.J., Dec 24 2026)
Two classmates, or three when the number is odd, talk for about five minutes once a week, in every week of a Resiliency class.
- `Program_Enrollment__c.Buddy_Group__c`: people in one class with the same value are buddies. The value starts with the class's Id, so it means nothing after someone moves to another class.
  `Buddy_Phone__c` is the number a member chose to show, `Buddy_Phone_Group__c` the group they agreed to show it to. No permission set opens the two phone fields.
- `objects/WCF_Buddy_Call__c`: "We talked this week", one for each group and week (`Key__c`), under the enrollment of whoever pressed. No permission set opens it.
- `classes/WCF_Buddies.cls` has the rules both sides share (not a REST class). `WCF_AppBuddies` (`/wcfapp/v1/buddies/*`, class access in `WCF_Class_Staff`) pairs and splits.
  `WCF_MemberBuddies` (`/wcfmemberbuddies/v1/*`, class access in `WCF_Member_Service`) answers for the signed-in member. `WCF_BuddiesTest` covers all three.
- Deploy order: the object and the three fields, the classes, the permission sets, the track group, then `WCF_BuddiesTest` and `WCF_AppTracksWorkTest`. Before the Worker: My steps asks for it.

## Staff time and Spending
Seth, Dec 21 2026: staff log the time they spend (outreach or any other task) so WCF can see what its work
costs; super admins see that cost over 6, 12 or 18 months. Cost tracking only: no payroll rules, no weekly
sign-off. Nothing is worked out from sign-ins.
- `objects/WCF_Time_Entry__c` — one record per piece of time, owned by the person who worked it (Private
  sharing, so staff see only their own). Day, minutes (1 to 960), activity, program, a short note, how it was
  entered (typed, timer, after an outreach), optional Contact and outreach. `Function__c` is the Form 990
  column (Program services, Management and general, Fundraising), set by the trigger from activity and program.
  A running timer is an entry with `Started_At__c` and no minutes; one per person.
- `objects/WCF_Staff_Cost_Rate__c` — a staff user's hourly cost (pay plus what WCF spends on top of it) from a
  start date. The rate in effect on the day prices that day's time. Private, and only `WCF_Spending_Admin` gives
  any access, so other staff never see what anyone costs.
- `classes/WCF_TimeEntries.cls` + `triggers/WCF_TimeEntryTrigger.trigger` — the rules, kept in Salesforce so they
  hold whatever saves the record: no future days (Eastern time), minutes in range, known activity and program,
  one running timer, and nobody but a super admin changes or deletes time more than 14 days old (stopping a
  timer that has been running is allowed).
- `classes/WCF_AppTime.cls` — `/services/apexrest/wcfapptime/v1/*`, `with sharing`, USER_MODE: `mine` (your own
  time for up to 62 days), `save`, `delete`, `start`, `stop`, `outreach` (time after recording an outreach: the
  program comes from the outreach's track, the person from its Contact), and for super admins only `spending`
  (hours and cost by month, Form 990 column, activity and program, and person; time with no hourly cost is
  counted apart, never as free), `rate` and `rate-delete`. Uses `WCF_AppApi` and `WCF_AppStaff`.
- `classes/WCF_AppTimeTest.cls` — tests (made-up users "ZZTEST Time Staff" and "ZZTEST Time Admin").
- `customPermissions/WCF_Spending_Admin` + `permissionsets/WCF_Spending_Admin` — the super admin: sees and
  corrects everyone's time and keeps the hourly costs. Seth only, for now. Assign with `WCF_App_User`.
- `WCF_App_User` now also carries `WCF_AppTime` and create, read, edit and delete on the user's own time entries.
- Deploy order: both objects and their fields, the custom permission, `WCF_TimeEntries`, the trigger,
  `WCF_AppTime`, `WCF_AppTimeTest`, then the permission sets `WCF_App_User` and `WCF_Spending_Admin`. Then
  assign `WCF_Spending_Admin` and enter hourly costs in the app (Finances, Staff time).
- Production: same order, after the sandbox test and Seth's go-ahead. Org-wide default for both objects must be
  Private (the object files set it; check it after deploying).
- Other spending (bills, purchases, subscriptions) is in QuickBooks, not in Salesforce, and not split by program (Seth,
  Dec 23 2026). The app reads it from QuickBooks for the Spending page (`worker/quickbooks.ts`) and saves none of it in
  Salesforce. `WCF_AppTime`'s `mine` answer (`spendingAdmin`) is what lets someone see that page.

## Event check-in and volunteer hours
Staff check volunteers in at an event from a phone (tap a name, add a walk-in, or scan the volunteer pass a member
shows in the app), fill in hours, add hours afterwards, and find volunteers by skill. Built on Volunteers for
Salesforce (V4S, namespace `GW_Volunteers`), which WCF already has.
- An event is a Campaign with record type `Volunteers_Campaign`, listed by `StartDate` (two weeks back to two
  months ahead; open-ended ones with no date while active). Check-in is open from the day before `StartDate` to the
  day after. The website events page creates these campaigns (its own class, `WCF_AppSiteEvents`); this side only
  reads them.
- A check-in is a V4S `GW_Volunteers__Volunteer_Hours__c` on the event's oldest active
  Volunteer Job (one called "Event volunteers" is made when the event has none) and the day's Shift if there is
  one: Status "Confirmed" with `Checked_In_At__c` set until it has hours, then "Completed" (V4S refuses Completed
  without Hours Worked). It turns the person's existing V4S sign-up into the check-in, sets their Campaign Member Status to Completed
  (adding a Campaign Member for a walk-in), and V4S keeps the Contact's hour totals. Undo (within 12 hours) deletes a
  check-in made at the door, or puts a converted sign-up back to Confirmed.
- New fields on Volunteer Hours: `Checked_In_At__c`, `Checked_Out_At__c` (date/time) and `Check_In_Method__c`
  (Scan, Tap, Walk-in, Entered, and Logged for work outside an event, below).
- `classes/WCF_AppEvents.cls` — `/services/apexrest/wcfevents/v1/*`, with sharing, run as the staff member:
  `events`, `event`, POST `checkin`, `undo`, `checkout`, `hours`, `hoursall`, `walkin`, GET/POST `log`, and
  `volunteers` (skills from `GW_Volunteers__Volunteer_Skills__c`, groups from `WCF_VolunteerSkills`), and POST `people`: active volunteers and
  everyone who signed up for an event in the last two years in one list, with their events and what staff notes add up to
  (`WCF_AppEventSignups` counts both; inactive people by name only). The Volunteers page asks `people`; `volunteers` and
  `wcfeventsignups/v1/people` can go once no live site uses them. Deploy both classes and their tests together. Sends names,
  sign-up status, times, hours and whether a volunteer agreement is saved (any version; needs `WCF_AppEventSignups`): never an
  email, phone number or note. A staff member can't check themselves
  in or give themselves hours (`WCF_AppSafety.isOwn`). Walk-ins match an existing Contact only when the email (or
  mobile) AND last name agree; an address someone else uses sends staff back to search.
- Adding someone outside an event (Seth, Jan 2 2027): POST `addperson` {firstName, lastName, email, phone, volunteer, not}, for the community relations
  track and admins (`WCF_Admins`). Whoever WCF may already have (the email in any of the four email fields, the mobile, or once the same full name) comes back as
  `same`, and nobody is added; `not` holds the Ids staff said are someone else. A volunteer gets Volunteer Status Active, so they are on the People list and no
  "Volunteer Application" follow-up or email starts. Salesforce has no mark for a donor before a first gift, so none is made. Deploy `WCF_MemberSignup`
  (its email search is shared), `WCF_AppEvents`, both tests, then `WCF_Volunteer_Staff` (Volunteer Status can now be set by it).
- Skills map: `map` sends one row per active volunteer (skills, skill groups, rough place) with no name or Id, and
  `volunteers?place=1` adds the rough place to each match. A rough place is a mailing ZIP code and state and a phone's
  3-digit area code, nothing else. It is read in system mode, because `WCF_Volunteer_Staff` has no address fields, but
  only for Contacts the staff member's own query returned. The app's server turns it into a wide area
  and, from a ZIP code only, a county (`worker/volunteer-map.ts`), and drops it.
- Test: `WCF_AppEventsTest` (`ZZTEST` records, made and dropped by the test).
- `permissionsets/WCF_Volunteer_Staff` — the class, the new fields, Volunteer Hours create/edit/delete, Volunteer
  Job create, Contact create (walk-ins); also event sign-ups and notes (`WCF_AppEventSignups`, under Volunteers and donors). Adding people to a campaign also needs Campaign edit (Marketing User).
- Volunteer passes are made by the app (the member's Contact Id sealed with the app's key), never stored in
  Salesforce.
Deploy: the three fields, `WCF_AppEvents`, the test, then the permission set. Needs `WCF_VolunteerSkills`,
`WCF_AppSafety` and `WCF_AppApi` already there.

### Work outside an event (Seth and A.J., Dec 23 2026)
A volunteer logs hours for work that wasn't at an event, a super admin or community relations approves, changes or leaves
them out (or enters them), and approved hours go on a certificate for the volunteer or their employer.
- An entry is a Volunteer Hours record with `Work_Kind__c` filled in. Status Prospect = waiting (it counts nowhere),
  Completed = approved, Canceled = not counted. Never "Web Sign Up": V4S has its own emails for that status.
- Entries hang on one standing campaign, "Volunteer work outside events" (record type `Volunteers_Campaign`, no date, not
  active, `App_Listing__c` Hidden), with one job. `WCF_VolunteerHours` makes both the first time and finds them by name, so
  don't rename them. V4S puts everyone with hours on a campaign's member list; the class takes them off again, so this
  work never shows as an event sign-up in the community relations reports.
- Fields: `Work_Kind__c`, `Work_Place__c` (the app keeps the same lists, `src/lib/volunteer-hours.ts`), `Work_Details__c`,
  `Submitted_At__c`, `Hours_Sent__c` (the hours as the volunteer sent them), `Reviewed_At__c`, `Reviewed_By__c`,
  `Signed_By__c` (the name typed to sign, printed on the certificate), `Signed_On__c`, `Signed_Account__c` (the sign-in it was typed on). The three classes read them, so they go in first.
- `classes/WCF_VolunteerHours.cls` — the rules. `classes/WCF_MemberHours.cls` + test — `/wcfmemberhours/v1/*`, for the member
  service user: `mine`, POST `log`, `undo`. `classes/WCF_AppHours.cls` + test — `/wcfhours/v1/*`, for staff: `waiting`, `person`, POST
  `approve`, `decline`, `add`, `sign`. approve, add and sign need `signature`. Needs `WCF_Super_Admin` or the community relations track, and `WCF_Volunteer_Staff`; never one's own hours.
- `WCF_AppEvents` lists this work by its kind, `WCF_MemberEvents` too, and `WCF_AppTodo` has the area `hoursToApprove`.
- Hours at a Private event are never on a volunteer's page or certificate.
- Deploy order: the fields and the new `Check_In_Method__c` value, the three classes with `WCF_AppEvents`, `WCF_MemberEvents`, `WCF_AppTodo` and
  the tests in one go, then `WCF_Volunteer_Staff` and `WCF_Member_Service`, then the app.

### Outreach volunteers (Seth, Dec 31 2026)
Senior volunteers who do outreach record it in their app account. They are not Salesforce users.
- `objects/WCF_Outreach_Volunteer__c` (one a person, named or stopped), `objects/WCF_Volunteer_Task__c` (a task from WCF or their own; `Inquiry__c` when it is a follow-up staff handed over) and `objects/WCF_Volunteer_Outreach__c`
  (one time they reached out). Nothing is deleted: a record or task taken off is marked. No permission set reads the fields; the classes do, after their checks.
- `classes/WCF_OutreachVolunteers.cls` has the rules both sides share. `classes/WCF_MemberOutreach.cls` is `/wcfmemberoutreach/v1/*` for the member service user: `mine`, POST `agree`, `save`, `remove`, `task`, `done`, `drop`, `back`.
  `classes/WCF_AppOutreachVolunteers.cls` is `/wcfapp/v1/outreach-volunteers/*` for staff: `list`, `person`, `hand`, POST `add`, `end`, `task`, `hand`, `takeback`, `handled`. Super admins and the community relations track only, never one's own record.
- An inquiry can go to a volunteer only when its reason is Website Inquiry, Partnership Inquiry or Volunteer Application, it is open, the person isn't in a program (an inquiry that only shares its email address with one counts) and isn't marked
  do not contact. All of it is asked again each time the volunteer opens the page.
- `WCF_AppApi` adds `withVolunteer` to open follow-ups, `WCF_MemberEvents` `outreach` to `me`, and `WCF_AppTodo` has the area `volunteerOutreach`.
- Test: `WCF_OutreachVolunteersTest`. Deploy order: the three objects, the classes and tests in one go, then `WCF_App_User` and `WCF_Member_Service`, then the app.

## Member service user (sandbox first)
Members have no Salesforce login, so the app reads their steps as one integration user.
1. User "WCF App Member Service": license Salesforce Integration, profile "Minimum Access - API Only
   Integrations", permission set `WCF_Member_Service`. No other access. (The profile also lists classes
   from installed packages, as Salesforce sets it up. It must list none of WCF's own.) Also `WCF_Alert_Service`
   for the Google Chat notices and the watchdog (see above).
2. A second External Client App "WCF App Member Service": client credentials flow only, scope `api`.
   Policies: admin-approved users only, permission set `WCF_Member_Service`, run as that user. The
   callback address is required but not used.
3. Cloudflare: `SF_MEMBER_URL` (the org's My Domain address, in `wrangler.local.jsonc`) and the secrets
   `SF_MEMBER_CLIENT_ID` and `SF_MEMBER_CLIENT_SECRET`. Then `INTEREST_INVITES="1"` when form
   invitations should start; earlier forms are never emailed. Nothing is invited until the custom label
   `WCF_Intake_In_App` says `on` too: turn the app on first, then the label.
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

## One person, one record: merging duplicates (Seth, Dec 23 2026)
Finds records that may be the same person, asks for the merge, carries it out once it is approved, and undoes it.
- `classes/WCF_PersonMerge.cls` holds the rules; `WCF_AppMerge.cls` (`/services/apexrest/wcfmerge/v1/*`, called as the
  signed-in staff user) is the app's door to them; `WCF_PersonMergeTest.cls` merges and undoes made-up people for real.
  Small hooks: `WCF_Approvals` (a merge the app owns can't be marked done by hand), `WCF_AppApprovals` (`mergeId`),
  `WCF_TimeEntries` (lets a moved time entry through).
- `objects/WCF_Merge__c`: one merge. Private, and **no permission set reads its fields**: it holds the copy from before
  (both people's fields, the Id of every attached record). Only `WCF_PersonMerge` reads it.
- What counts: an email, phone, birthday or address in common, or the same name. The October 2026 import (about 500,000
  Contacts) shares names with real participants, so a name alone is never enough when either record came from it; those are
  counted on the person page, never listed. One pair at a time: there is no list to merge from and no bulk merge.
- Which record stays: the one further along in the program, the one with course work, a form draft or a check-in draft in
  the app (those carry the Contact Id in a key), and the one the app account belongs to (checked in the Worker, since
  accounts live in D1). When each record has one of these, the app refuses.
- Approval: a "Record merge" request (`WCF_Decision_Authority__c` row, off until it is turned on). Any admin may decide it
  (Seth, Dec 23 2026: "Any admin should be able to approve"; `Any_Admin__c` on the row). An admin who asks can approve it alone (Seth, Dec 31 2026), another asker can't, and nobody
  decides on a merge of their own participant record. The asker or an admin carries it out before it runs out. If either person's
  name, contact details, consents or status changed since the request, it stops and has to be asked for again.
- What the kept record gets: the picked name and contact details; anything it had empty; the stricter answer on contact
  limits and research consent; notes added under its own. Never the interest status or volunteer interest: changing those
  opens follow-ups and sends email.
- What Salesforce does and doesn't do (tried in LetterFix, Dec 23 2026): the merge moves every attached record; its own
  undelete brings back **only the person**, not what was attached. So `undo` uses the copy: it brings the person back
  (or makes them again if the recycle bin was emptied), moves each record back if it is still on the kept record, makes
  again the few kinds that can't be moved (notes, attachments, campaign sign-ups, relationships, affiliations), and
  restores the kept record's fields unless someone changed them since. Anything that couldn't go back is listed on the page.
  Both of those saves on a person pass a duplicate rule that warns. Nothing in Apex passes one set to Block (tried in LetterFix, Dec 28 2026): the undo is refused and nothing
  changes. So read the org's Contact duplicate rules before merging goes live there, and don't merge while an active one blocks.
- If the app is not available, an admin can still get a person back: Recycle Bin (15 days) for the person, then the Ids in
  the merge's `Rows__c` for what belonged to them.
- The copy is personal data: when WCF deletes someone's data on request, delete their `WCF_Merge__c` rows too.
- Links already emailed to the record that went away may stop working (they were made for that Contact Id); send a new one if one is open.
- `WCF_App_User` gains the class `WCF_AppMerge` and nothing else.
- Deploy order (LetterFix first): `WCF_Merge__c`, then `WCF_PersonMerge`, `WCF_Approvals`, `WCF_AppApprovals`,
  `WCF_TimeEntries`, `WCF_AppMerge` and the tests together, then the permission set.
- **Not in Production, and no real person has been merged.** Production needs Seth's go-ahead, the row turned on with
  `Any_Admin__c`, two admins in the app, and a look at this list again.

## Staff approvals and board review
From WCF's Asynchronous Board Review template and the Dec 21 2026 leadership review. Review is not authorization:
nothing here approves, votes or signs for the board (votes are in "Board meetings, votes and minutes" below). The rules live in triggers, so they hold for the app and for
anyone editing records in Salesforce.
- Staff approvals:
  - `objects/WCF_Decision_Authority__c` — who decides each kind of request (group message, program or marketing
    claim, service dog operating cost, personal-data export, record merge, system change): approver, alternate,
    second person, staff limit, how long an approval lasts, status (Recommended or Ratified). One active row per kind.
    **Names are entered in Salesforce only, never in this repo.** Leave a kind's approver empty until leadership
    names one: its requests wait "approver not named". Or tick `Any_Admin__c` on the row: then any admin decides that
    kind and nobody has to be named (Seth, Dec 23 2026). On for every kind but a personal-data export, which Salesforce
    refuses to open that way (`named_only`). `setup/approval-rows.apex` makes the rows; then enter the person
    leadership picked for exports on that row. K9 costs have no limit for now, so any admin can approve a cost of any size
    (Seth, Dec 23 2026); to set one, fill in `Max_Amount__c` on the row. Payments are not a kind: all payments
    are final and the app never releases or refunds one. The second person can't be the approver or the alternate
    (`second_same_person`), and their yes is always the second part, even when they are an admin.
  - `objects/WCF_Approval_Request__c` — one exact action asked for. What was asked can't change once sent; the
    asker can't approve it unless they are an admin; over the limit it can only go to the board ("Awaiting board" makes a draft board item).
    The asker can withdraw it while it waits, or an approved merge the app hasn't carried out yet. A board item recorded as
    Withdrawn or Information only withdraws the request behind it, so it can be asked again.
  - `classes/WCF_Admins.cls` — the one place that says who an admin of the app is: an active user with the app sign-in, on
    no track, who has "Modify All Data" (a Salesforce administrator) or holds `WCF_Super_Admin`. A request of an any-admin kind is shared with
    every admin when it is sent; someone made an admin later gets the waiting ones when they next open Approvals or My work.
    Use this class for anything else "any admin" may do. It opens nothing kept for super admins.
  - `classes/WCF_Approvals.cls` (trigger rules), `WCF_AppApprovals.cls` (`/services/apexrest/wcfapprovals/v1/*`,
    with sharing, USER_MODE), `WCF_AppApprovalsTest.cls`; triggers `WCF_ApprovalRequestTrigger`,
    `WCF_DecisionAuthorityTrigger`.
  - `permissionsets/WCF_App_User` now also grants the two classes, asking for approvals and reading the authority
    table. `WCF_Approvals_Admin` edits the authority table (leadership or an admin).
- Who approves what (Seth, Dec 23 2026: "Any admin should be able to approve basic things. The only powers reserved for super
  admin currently are what we have already described."). An admin approves their own request of every kind alone, without the approver or second person in
  the table (Seth, Dec 31 2026: "We should not need a second approver for admin accounts", "It should cover all requests"). Nobody else approves their own.

  | What | Who approves |
  | --- | --- |
  | Group message, program or marketing claim, K9 operating cost, record merge, system change, what the Fitness page shows | Any admin. Over a cost limit, if the row has one: the board |
  | A week of Resiliency check questions | Any admin, or the Weekly checks role (Resiliency track) |
  | Make-up recordings | Any Salesforce admin, or the Resiliency track |
  | A service dog application's stage, and approving it (Seth, Dec 31 2026: "Service dog staff and admins") | Any Salesforce admin, or the canine track |
  | A volunteer or donor account that waits | Anyone in the staff app |
  | Personal-data export | An admin for their own. Anyone else's: one named person, and a second named person when it holds health details |
  | Money figures donors read | A super admin or the Donor pages role |
  | Staff access, the approvals table, alert and thank-you rules, community settings | Super admins, or a role only they give |
  | Member community posts | The moderator role |
  | High-risk follow-ups, scores | The safety roles |
  | Board actions | The board; the Secretary records the outcome |
  | Payments | Never approved, refunded or released in the app |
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
- Deploy order (LetterFix first): custom permissions, the objects and fields (with their field access), `WCF_Admins`, `WCF_Approvals`, `WCF_Board`,
  `WCF_BoardShare`, the triggers, `WCF_AppApprovals`, `WCF_AppBoard`, the tests, then the permission sets
  (`WCF_App_User` last). Then, in Salesforce: the authority rows (`setup/approval-rows.apex`), the roster
  seats, and assign the Secretary, Chair and responder permission sets to the people in those roles.

## Board meetings, votes and minutes (Seth, Dec 31 2026)
- Objects: `WCF_Board_Meeting__c` (one meeting: its agenda with the notes of each part, notice, quorum, Zoom, where its minutes stand), `WCF_Board_Attendance__c` (the roll call), `WCF_Board_Motion__c` (exact words, who moved and seconded, the
  count), `WCF_Board_Vote__c` (one answer or signature for each seat, with earlier answers kept), `WCF_Board_Task__c` (a review someone was asked for, or an action item), `WCF_Board_Message__c` (the chat), `WCF_Board_Minutes_Reply__c`. New fields:
  `WCF_Board_Item__c.Meeting__c` and `Save_Key__c`; `WCF_Board_Seat__c.Contact__c`, `App_Open__c`, `Chat_Seen_At__c`, `Title__c` (what WCF calls them) and `Bio__c`. No permission set opens any of them.
- `classes/WCF_BoardMeetings.cls` has the rules and runs in system mode; its triggers refuse a change that doesn't come through it. `WCF_AppBoardMeetings` (`/wcfapp/v1/board-meetings/*`, class access in `WCF_Board_Secretary`,
  `WCF_Board_Chair` and `WCF_Board_Responder`) checks the role first. `WCF_MemberBoard` (`/wcfmemberboard/v1/*`, class access in `WCF_Member_Service`) finds the seat from the Contact each time. `WCF_BoardMeetingsTest` covers all three.
- The Chair and the Secretary can run meetings from their own pages, without a Salesforce login (Seth, Dec 31 2026). Their seat's `Office__c` decides, read on every call: "Chair" or "Secretary", nothing else. They go through
  `/wcfmemberboard/v1/run/*`, the same steps as staff but opening someone's account. Nobody types in their own vote. Zoom is the exception: those pages run as the member service user, and Salesforce lets
  that kind of user reach no named credential (its licence refuses "Read UserExternalCredential", and a callout with the principal access alone failed, Dec 31 2026). So `run/zoom` asks staff (`Zoom_Asked__c`, and a line under
  Everything waiting), the host link stays in the Team Room, and a board meeting in Zoom opens for the first person who joins. Only the two board sets open Zoom's named credential. `/owners` gives the Secretary the names of active staff, to say who carries out a decision: the one place a member's account sees staff names.
- After this is deployed, check once as a Chair that "Ask staff to set up Zoom" shows under Everything waiting, and that staff can set it up: a test can't call Zoom.
- A board member's photo is their profile photo in the app (`WCF_MemberPhoto`, a File on their Contact titled "Profile photo (WCF app)"). Two people see each other's only while both have an open seat (`WCF_BoardMeetings.together`, asked by `WCF_MemberApi.canSee`).
- `WCF_AppTodo` has a new area, `boardMeetings`, for the Secretary and the Chair: Zoom that was asked for, minutes to send, corrections to settle, signed minutes to file, outcomes to record.
- Zoom goes through `WCF_ZoomApi`. The meeting has no registration, so Zoom emails nobody.
- Deploy order: the seven objects and the new fields, `WCF_Board`, `WCF_BoardMeetings`, `WCF_AppBoardMeetings`, `WCF_MemberBoard`, `WCF_AppTodo`, the seven triggers, their tests with `WCF_AppBoardTest`, `WCF_AppTodoTest`, `WCF_AppTracksTest`
  and `WCF_PersonMergeTest`, then class access in the four permission sets. No records to load. In Salesforce or on Board, then Members: the person behind each seat.

## Sample data for the sandbox (Seth, Dec 23 2026)

`sample-data/` fills the LetterFix sandbox with made-up people, classes, dogs, gifts and staff work, so every page of the development
website has something to show, and takes it all out again. How to run it, and what to pause first: `sample-data/README.md`. It is not
part of any deploy, and it never goes to Production (the loader refuses to run outside a sandbox).
