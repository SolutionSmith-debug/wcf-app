# Sample data for the sandbox

A made-up data set for the LetterFix sandbox, so every page of the development website has something to show (Seth, Dec 23 2026).
Nobody in it is real: names are trees and minerals, phone numbers are 555-01xx, and email addresses end in `sample.invalid`,
which can never receive mail. **Never deploy this folder to Production.** The loader refuses to run outside a sandbox.

| Class | What it makes |
| --- | --- |
| `WCF_SampleKit` | names, places, dates and the mark every record carries |
| `WCF_SampleClasses` | people on the way to a class, eight classes, check-ins, attendance, ratings, weekly checks, follow-ups |
| `WCF_SampleDogs` | service dog applications, litters, dogs, placements, handler training and uploads |
| `WCF_SampleGiving` | volunteers, events, donors, gifts, grants, website donations, thank-yous, inquiries, look-alike pairs |
| `WCF_SampleStaff` | staff time, form errors, approval requests, community posts, groups and private messages |
| `WCF_SampleData` | runs the steps, counts what is there, takes it out |

## The mark
Every made-up person has a Department that starts with `WCF sample data`. Everything else hangs off one of them, or carries
"Sample" in its name, "WCF sample data" as an account's Site or a lead's Title, or a key that starts with `sample-`.

## Load it
1. Take out the old set first (below). Class names follow the current week, so a second load in another week would add to the first.
2. Pause two flows, and note the version that was active: `Assessment_Result_Trigger_AI_Interpretation` (each score would call a
   paid AI service) and `WCF_Intake_Reminders` (would try to email people who were invited).
3. From the Developer Console's Execute Anonymous window, run the steps in `WCF_SampleData.STEPS` in order, one part at a time:
   `WCF_SampleData.run('classPeople', 1);`. Before `hours`, set `WCF_SampleData.other` to a second staff
   member's user Id. `WCF_SampleData.dry(step, part)` does the same and then undoes it.
4. Turn both flows back on at the version they were on.
5. Run the `interestCalls` parts a couple of seconds apart. The app's invitation timer reads new interest follow-ups 50 at a time by the
   second they were saved, so more than 50 in one second would hold up everybody after them.
6. At least 20 minutes after `urgent`, run `openUrgent` (waiting keeps the made-up follow-ups out of the urgent Google Chat notices).
7. `community` and `communityGroups` need someone to hold the community moderator role first. Topics and groups are named
   "Sample: ..."; members see them once a super admin has opened the community, and messages once that switch is on too. `board` runs as the person who will look at it, who needs
   the board secretary, chair and responder roles.

Email addresses go on last, and only to people no automation would write to.

## Take it out
Run `WCF_SampleData.remove();` until `System.debug(WCF_SampleData.left());` says 0. Each call takes out one batch, in an order that
leaves nothing pointing at a record already gone. Records other threads made by hand are never touched.

## Good to know
- `WCF_SampleGiving.refreshWords();` writes the times, places, costs, pictures and other words back onto the sample events, after someone
  has tried out the App events page on them. The pictures are ones already on warriorschoice.org.
- Requests waiting on the signed-in person have to come from somebody else, so "Waiting for me" on Approvals stays empty until a second
  staff login asks for something.
- Salesforce stamps every record with the day it was loaded, so "new this week" figures jump for a week after a load.
- The set is deterministic: the same week gives the same people and the same numbers.
