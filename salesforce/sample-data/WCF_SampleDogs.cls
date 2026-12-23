/** WCF_SampleDogs: the Service Dog half of the made-up data set. Steps are called by WCF_SampleData. Sandbox only. */
public without sharing class WCF_SampleDogs {
    /** People from the classes who have a dog, or are matched with one; the last one's placement ended. */
    static final List<String> HANDLERS = new List<String>{ 'R1-02', 'R2-01', 'R2-05', 'R3-03', 'R4-02', 'R4-06', 'R5-01', 'R5-04', 'R6-03', 'R1-05' };
    static final List<Integer> PLACED_AGO = new List<Integer>{ 410, 330, 268, 214, 160, 118, 75, 33, 0, 455 };
    static final Integer PENDING = 8, ENDED = 9;
    static final List<String> DOGS = new List<String>{ 'Atlas', 'Birdie', 'Comet', 'Dakota', 'Echo', 'Falcon', 'Ginger', 'Hatch', 'Indy', 'Juno', 'Koda', 'Lumen', 'Maverick', 'Nova' };
    /** Who applied besides the handlers, and how far each got. */
    static final List<String> APPLICANTS = new List<String>{ 'D-00', 'D-01', 'D-02', 'D-03', 'D-04', 'D-05', 'D-06', 'D-07', 'D-08', 'D-09', 'D-10', 'D-11', 'D-12', 'D-13', 'D-14', 'D-15', 'R7-04', 'R7-09', 'R8-03', 'R8-07' };
    static final List<String> STAGES = new List<String>{ 'Registration Started', 'Registration Started', 'Registration Started', 'Fee Paid', 'Fee Paid', 'Application Submitted', 'Application Submitted',
        'Application Submitted', 'Interview', 'Interview', 'Board Review', 'Declined', 'Declined', 'Disqualified', 'Withdrawn', 'Withdrawn', 'Application Submitted', 'Interview', 'Board Review', 'Fee Paid' };
    static final List<String> ORDER_OF = new List<String>{ 'Registration Started', 'Fee Paid', 'Application Submitted', 'Interview', 'Board Review', 'Approved/Placed' };

    static Map<String, Contact> people(List<String> keys) {
        List<String> marks = new List<String>();
        for (String k : keys) marks.add(WCF_SampleKit.mark(k));
        Map<String, Contact> out = new Map<String, Contact>();
        for (Contact c : [SELECT Id, Name, FirstName, LastName, Department, Email FROM Contact WHERE Department IN :marks]) out.put(WCF_SampleKit.keyOf(c), c);
        return out;
    }
    static List<String> handlerMarks() {
        List<String> out = new List<String>();
        for (String k : HANDLERS) out.add(WCF_SampleKit.mark(k));
        return out;
    }

    public static void applicants() {
        if (!WCF_SampleKit.who('D-').isEmpty()) return;
        List<Contact> out = new List<Contact>();
        for (Integer i = 0; i < 16; i++) {
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('dogperson' + i);
            Contact p = WCF_SampleKit.person('D-' + String.valueOf(i).leftPad(2, '0'), 320 + i, r.chance(0.8) ? r.upTo(WCF_SampleKit.FLORIDA) : 32 + r.upTo(13));
            p.Veteran_or_First_Responder__c = true;
            p.Branch_or_Service__c = r.pick(new List<String>{ 'Army', 'Navy', 'Marines', 'Air Force' });
            p.Participant_Type__c = 'Veteran';
            p.Population__c = 'Veteran';
            p.Participation_Status__c = 'Active';
            p.Research_Consent__c = 'Not Yet Asked';
            // Every applicant is also asked to take the Resiliency class first.
            p.Interest_Status__c = i < 11 ? 'Awaiting Cohort' : 'Declined';
            p.Interest_Date__c = WCF_SampleKit.TODAY.addDays(-15 - i * 12);
            out.add(p);
        }
        WCF_SampleKit.ins(out);
    }

    public static void applications() {
        Map<String, Contact> who = people(APPLICANTS);
        who.putAll(people(HANDLERS));
        if ([SELECT COUNT() FROM WCF_Program__c WHERE Contact__c IN :who.values()] > 0) return;
        List<WCF_Program__c> out = new List<WCF_Program__c>();
        List<String> keys = new List<String>();
        List<String> reached = new List<String>();
        for (Integer i = 0; i < APPLICANTS.size() + HANDLERS.size(); i++) {
            Boolean handler = i >= APPLICANTS.size();
            String key = handler ? HANDLERS[i - APPLICANTS.size()] : APPLICANTS[i];
            String stage = handler ? 'Approved/Placed' : STAGES[i];
            // Closed applications had got this far.
            String far = stage == 'Declined' ? (i == 11 ? 'Board Review' : 'Interview') : stage == 'Disqualified' ? 'Interview' : stage == 'Withdrawn' ? (i == 14 ? 'Application Submitted' : 'Fee Paid') : stage;
            Integer step = ORDER_OF.indexOf(far);
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('application' + key);
            Date paid = handler ? WCF_SampleKit.TODAY.addDays(-PLACED_AGO[i - APPLICANTS.size()] - r.between(110, 220)) : WCF_SampleKit.TODAY.addDays(-4 - i * 9);
            WCF_Program__c p = new WCF_Program__c(Contact__c = who.get(key).Id, Program_Type__c = 'WCF Service Dog Program', Start_Date__c = paid,
                // The removal below closes the disqualified one.
                Service_Dog_Stage__c = stage == 'Disqualified' ? far : stage,
                Program_Status__c = handler || stage == 'Interview' || stage == 'Board Review' ? 'Active' : stage == 'Declined' || stage == 'Withdrawn' ? 'Withdrawn' : 'Pending');
            if (step >= 1) { p.Application_Fee_Paid__c = 50; p.Application_Fee_Paid_Date__c = WCF_SampleKit.at(paid, 12, 5); p.Fee_Acknowledged__c = true; }
            if (step >= 2) answers(p, r, who.get(key), WCF_SampleKit.at(WCF_SampleKit.noLater(paid.addDays(r.between(1, 3))), 16, 20));
            out.add(p);
            keys.add(key);
            reached.add(far);
        }
        WCF_ProgramRemoval.applying = true;   // no "application received" email, no follow-up made by itself
        WCF_SampleKit.ins(out);
        Map<Id, WCF_Program__c> saved = new Map<Id, WCF_Program__c>([SELECT Id, Name FROM WCF_Program__c WHERE Id IN :out]);

        List<Task> moves = new List<Task>();
        List<WCF_Outreach__c> calls = new List<WCF_Outreach__c>();
        List<WCF_Program_Removal__c> removals = new List<WCF_Program_Removal__c>();
        for (Integer i = 0; i < out.size(); i++) {
            WCF_Program__c p = out[i];
            for (Integer s = 3; s <= ORDER_OF.indexOf(reached[i]) && s <= 4; s++) moves.add(new Task(WhoId = p.Contact__c, Status = 'Completed', ActivityDate = WCF_SampleKit.TODAY,
                Subject = WCF_AppTools.STAGE_TASK + ': ' + ORDER_OF[s - 1] + ' to ' + ORDER_OF[s] + ' (' + saved.get(p.Id).Name + ')', Description = 'Made-up stage move for sample data.'));
            if (p.Application_Submitted_Date__c != null) {
                WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('dogcall' + i);
                WCF_Outreach__c o = WCF_SampleKit.followUp('Service Dog Application', p.Service_Dog_Stage__c == 'Application Submitted' ? (i == 5 || i == 16 ? 'Pending Outreach' : 'Contacted') : 'Follow-up Complete',
                    p.Application_Submitted_Date__c, r.between(3, 120), saved.get(p.Id).Name + ' was sent in.');
                o.Contact__c = p.Contact__c;
                o.Is_Service_Dog_Outreach__c = true;
                calls.add(o);
            }
            if (i == 13) removals.add(new WCF_Program_Removal__c(Contact__c = p.Contact__c, WCF_Program__c = p.Id, Program__c = 'Service Dog Application', Outcome__c = 'Disqualified',
                Reason__c = 'Does not meet eligibility', Is_Service_Dog__c = true, Note__c = 'Made-up note for sample data.'));
        }
        WCF_SampleKit.ins(moves);
        WCF_SampleKit.ins(calls);
        if (!removals.isEmpty()) insert removals;
    }

    static void answers(WCF_Program__c p, WCF_SampleKit.Rnd r, Contact c, DateTime sent) {
        p.Application_Submitted_Date__c = sent;
        p.Signature_Date__c = sent;
        p.Signed_Name__c = c.FirstName + ' ' + c.LastName;
        p.Certified_True__c = true;
        p.Auth_Contact_and_Verify__c = true;
        p.Background_Check_Ack__c = true;
        p.Ack_Resiliency_Required__c = true;
        p.Liability_Release_Agreed__c = true;
        p.Media_Release_Agreed__c = r.chance(0.8);
        p.Service_Dog_Type_Sought__c = r.chance(0.8) ? 'Service Dog' : 'Not sure yet';
        p.Service_Status__c = r.chance(0.6) ? 'Separated' : 'Retired';
        p.Service_Unit__c = 'Sample unit';
        p.Deployment_Count__c = r.upTo(4);
        p.Deployment_Detail__c = 'Made-up answer: two short tours, logistics.';
        p.Tasks_Hoped_For__c = String.join(r.some(new List<String>{ 'Nightmare Interruption', 'Crowd Buffering', 'Retrieval', 'Mobility Support', 'Medication Reminder' }, 2), ';');
        p.Housing_Type__c = r.chance(0.7) ? 'House' : 'Apartment';
        p.Own_or_Rent__c = r.chance(0.6) ? 'Own' : 'Rent';
        p.Fenced_Yard__c = r.chance(0.65);
        p.Household_Activity_Level__c = r.pick(new List<String>{ 'Sedentary', 'Moderate', 'Active' });
        p.Household_Members__c = 'Made-up answer: two adults and one teenager.';
        p.Hours_Alone_Per_Day__c = r.between(1, 7);
        p.Pets_At_Home__c = r.chance(0.55) ? 'No pets' : 'Dog(s)';
        p.Other_Pets_Detail__c = p.Pets_At_Home__c == 'No pets' ? null : 'Made-up answer: one older mixed breed.';
        p.Prior_Dog_Owner__c = r.chance(0.8);
        p.Prior_Dog_Detail__c = p.Prior_Dog_Owner__c ? 'Made-up answer: a retriever, for eleven years.' : null;
        p.Working_Dog_Experience__c = r.chance(0.25);
        p.Can_Cover_Care_Costs__c = r.chance(0.85);
        p.Daily_Care_Plan__c = 'Made-up answer: morning walk before work, training at lunch, an evening run at the park.';
        p.Care_Responsibility_Plan__c = 'Made-up answer: I will do the feeding, grooming and vet visits myself.';
        p.Emergency_Care_Plan__c = 'Made-up answer: a neighbor who knows dogs has agreed to step in.';
        p.Travel_Care_Plan__c = 'Made-up answer: the dog travels with me.';
        p.Transition_Commitment__c = r.chance(0.8) ? 'No issues, can commit' : 'Needs to work things out';
        p.Continuation_Commitment__c = r.chance(0.85) ? 'No issues, can commit' : 'Would like to discuss';
        p.Under_Provider_Care__c = true;
        p.Provider_Letter_Provided__c = r.chance(0.6);
        p.Veterinarian_Name__c = 'Sample Animal Clinic';
        p.Veterinarian_Phone__c = '(813) 555-0188';
        p.Referral_Source__c = r.pick(new List<String>{ 'Another veteran or first responder', 'Social media', 'An event', 'Word of mouth' });
        p.Closest_Relative_Name__c = 'Sample Relative';
        p.Closest_Relative_Relationship__c = 'Sibling';
        p.Closest_Relative_Phone__c = '(813) 555-0189';
    }

    /** References with a contact log, the health part and any dog of their own, for every application sent in. */
    public static void applicationParts() {
        List<WCF_Program__c> ps = [SELECT Id, Contact__r.Department, Service_Dog_Stage__c, Application_Submitted_Date__c, Pets_At_Home__c FROM WCF_Program__c
            WHERE Contact__r.Department LIKE 'WCF sample data %' AND Application_Submitted_Date__c != null ORDER BY Contact__r.Department];
        if (ps.isEmpty() || [SELECT COUNT() FROM WCF_Reference__c WHERE WCF_Program__c IN :ps] > 0) return;
        List<WCF_Reference__c> refs = new List<WCF_Reference__c>();
        List<WCF_Application_Health__c> health = new List<WCF_Application_Health__c>();
        List<WCF_Applicant_Dog__c> own = new List<WCF_Applicant_Dog__c>();
        Integer n = 0;
        for (WCF_Program__c p : ps) {
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('parts' + p.Contact__r.Department);
            for (Integer i = 0; i < 3; i++) {
                Contact sameAs = WCF_SampleKit.person('x', 500 + n, 0);
                refs.add(new WCF_Reference__c(WCF_Program__c = p.Id, Name = sameAs.FirstName + ' ' + sameAs.LastName, Phone__c = '(727) 555-01' + String.valueOf(Math.mod(n, 100)).leftPad(2, '0'),
                    Email__c = 'reference' + n + '@sample.invalid', Relationship__c = r.pick(new List<String>{ 'Friend', 'Former coworker', 'Served together', 'Neighbor' }), Years_Known__c = r.between(2, 18)));
                n++;
            }
            health.add(new WCF_Application_Health__c(WCF_Program__c = p.Id, Disability_Detail__c = 'Made-up answer for sample data.', Disability_Since__c = 'About five years',
                Diagnosis_Provider__c = 'Sample Clinic', Limitations__c = r.pick(new List<String>{ 'Balance', 'Endurance', 'Mobility' }), Falls__c = r.chance(0.3) ? 'Yes' : 'No', Can_Brace__c = 'Sometimes',
                Assistive_Technology__c = 'No', Other_Diagnoses__c = 'No', Household_Disability__c = 'No', Transportation__c = 'Drive', Speech_Rating__c = r.between(7, 10),
                Physical_Strengths__c = 'Made-up answer: walks two miles a day.', Work_School_Schedule__c = 'Made-up answer: weekdays, nine to four.'));
            if (p.Pets_At_Home__c == 'Dog(s)' && own.size() < 4)
                own.add(new WCF_Applicant_Dog__c(WCF_Program__c = p.Id, Name = 'Biscuit', Age__c = '4 years', Breed__c = 'Mixed breed', Temperament__c = 'Calm, good with people', Weight_lbs__c = 55));
        }
        WCF_SampleKit.ins(refs);
        WCF_SampleKit.ins(health);
        WCF_SampleKit.ins(own);
        Map<Id, WCF_Program__c> byId = new Map<Id, WCF_Program__c>(ps);
        List<WCF_Reference_Contact__c> log = new List<WCF_Reference_Contact__c>();
        for (Integer i = 0; i < refs.size(); i++) {
            WCF_Program__c p = byId.get(refs[i].WCF_Program__c);
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('reflog' + i);
            Boolean early = p.Service_Dog_Stage__c == 'Application Submitted';
            if (early && Math.mod(i, 3) == 2) continue;   // one reference nobody has called yet
            Date d = WCF_SampleKit.noLater(p.Application_Submitted_Date__c.date().addDays(3 + Math.mod(i, 3)));
            log.add(new WCF_Reference_Contact__c(WCF_Reference__c = refs[i].Id, Contacted_On__c = d, Method__c = r.chance(0.6) ? 'Phone' : 'Email',
                Outcome__c = early ? (Math.mod(i, 3) == 0 ? 'No answer' : 'Waiting to hear back') : r.chance(0.5) ? 'No answer' : 'Confirmed', Note__c = 'Made-up note for sample data.'));
            if (!early) log.add(new WCF_Reference_Contact__c(WCF_Reference__c = refs[i].Id, Contacted_On__c = WCF_SampleKit.noLater(d.addDays(4)), Method__c = 'Phone', Outcome__c = 'Confirmed', Note__c = 'Made-up note: spoke for ten minutes.'));
        }
        WCF_SampleKit.ins(log);
    }

    // =========================== dogs ===========================

    public static void dogs() {
        if ([SELECT COUNT() FROM Litter__c WHERE Name LIKE 'Sample Litter %'] > 0) return;
        List<Litter__c> litters = new List<Litter__c>();
        for (Integer i = 0; i < 3; i++) litters.add(new Litter__c(Name = 'Sample Litter ' + 'ABC'.substring(i, i + 1), Breed__c = 'Belgian Malinois', Total_Puppies__c = 5, Male_Count__c = 3, Female_Count__c = 2,
            Date_of_Birth__c = WCF_SampleKit.at(WCF_SampleKit.TODAY.addDays(-900 + 250 * i), 8, 0)));
        WCF_SampleKit.ins(litters);
        Map<String, Contact> who = people(HANDLERS);
        List<Dog__c> ds = new List<Dog__c>();
        for (Integer i = 0; i < DOGS.size(); i++) {
            Litter__c l = litters[i < 5 ? 0 : i < 10 ? 1 : 2];
            Dog__c d = new Dog__c(Name = DOGS[i], Litter__c = l.Id, Breed__c = 'Belgian Malinois', Sex__c = Math.mod(i, 5) < 3 ? 'Male' : 'Female', Date_of_Birth__c = l.Date_of_Birth__c,
                Program_Dog_ID__c = 'SMP-' + String.valueOf(i + 1).leftPad(2, '0'), Microchip_Number__c = '000000000SAMPLE' + (i + 1));
            d.Status__c = i < PENDING ? 'Placed' : i == ENDED ? 'Returned' : i == PENDING ? 'In Training' : new List<String>{ 'In Training', 'In Training', 'In Kennel', 'Intake' }[Math.min(3, i - 10)];
            if (i < PENDING) d.Recipient__c = who.get(HANDLERS[i]).Id;
            ds.add(d);
        }
        WCF_SampleKit.ins(ds);
        List<Placement__c> ps = new List<Placement__c>();
        for (Integer i = 0; i < HANDLERS.size(); i++) {
            Date dated = i == PENDING ? null : WCF_SampleKit.TODAY.addDays(-PLACED_AGO[i]);
            ps.add(new Placement__c(Dog__c = ds[i].Id, Recipient__c = who.get(HANDLERS[i]).Id, Contract_Type__c = 'Service', Placement_Status__c = i == PENDING ? 'Pending' : i == ENDED ? 'Ended' : 'Active',
                Placement_Date__c = dated, Agreement_Signed_Date__c = dated, Recovery_Date__c = i == ENDED ? dated.addDays(200) : null, Follow_Ups_Active__c = i < PENDING, Follow_Ups_From__c = i < PENDING ? dated : null));
        }
        WCF_SampleKit.ins(ps);
    }

    /** The behavior check-ins handlers sent back, and one that is late. */
    public static void behavior() {
        List<Dog_Follow_Up__c> fs = [SELECT Id, Placement__c, Dog__c, Handler__c, Check_In__c, Due_Date__c FROM Dog_Follow_Up__c
            WHERE Handler__r.Department IN :handlerMarks() AND Due_Date__c <= :WCF_SampleKit.TODAY AND Status__c = 'Scheduled' ORDER BY Due_Date__c DESC];
        if (fs.isEmpty()) return;
        List<Dog_Behavior_Assessment__c> out = new List<Dog_Behavior_Assessment__c>();
        List<Dog_Follow_Up__c> late = new List<Dog_Follow_Up__c>();
        for (Integer i = 0; i < fs.size(); i++) {
            Dog_Follow_Up__c f = fs[i];
            if (i < 2) { late.add(new Dog_Follow_Up__c(Id = f.Id, Status__c = i == 0 ? 'Reminded' : 'Overdue', Invited_On__c = f.Due_Date__c, Reminder_Count__c = i + 1, Overdue_On__c = i == 0 ? null : WCF_SampleKit.TODAY)); continue; }
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('behavior' + i);
            Dog_Behavior_Assessment__c a = new Dog_Behavior_Assessment__c(Dog__c = f.Dog__c, Placement__c = f.Placement__c, Handler__c = f.Handler__c, Check_In__c = f.Check_In__c, Follow_Up__c = f.Id,
                Completed_On__c = WCF_SampleKit.past(WCF_SampleKit.at(f.Due_Date__c.addDays(r.upTo(5)), 18, 30)));
            for (Integer q = 1; q <= WCF_DogBehavior.ITEM_COUNT; q++) {
                Integer v = q <= 8 && !WCF_DogBehavior.REVERSED.contains(q) ? r.between(3, 4) : r.chance(0.78) ? 0 : r.chance(0.8) ? 1 : 2;
                a.put(WCF_DogBehavior.fieldFor(q), v);
            }
            out.add(a);
        }
        WCF_SampleKit.upd(late);
        WCF_SampleKit.ins(out);
    }

    /** Handler training: each handler is a different way through it, and two written answers wait for a trainer. */
    public static void training() {
        Map<String, Contact> who = people(HANDLERS);
        who.remove(HANDLERS[ENDED]);
        List<WCF_Training_Module__c> ms = WCF_Training.modules();
        if ([SELECT COUNT() FROM WCF_Quiz_Attempt__c WHERE Contact__c IN :who.values() AND Enrollment__c = null] > 0) return;
        List<WCF_Quiz_Attempt__c> out = new List<WCF_Quiz_Attempt__c>();
        List<Boolean> finish = new List<Boolean>();
        Map<Id, List<WCF_Quiz_Question__c>> qs = new Map<Id, List<WCF_Quiz_Question__c>>();
        for (WCF_Training_Module__c m : ms) qs.put(m.Id, WCF_Training.questions(m.Id));
        for (Integer h = 0; h < ENDED; h++) {
            Contact c = who.get(HANDLERS[h]);
            Integer done = Math.max(0, ms.size() - 1 - h);
            for (Integer i = 0; i < ms.size() && i <= done; i++) {
                if (qs.get(ms[i].Id).isEmpty()) continue;
                Boolean trying = i == done;
                if (trying && h > 3) continue;
                Map<String, Object> answers = new Map<String, Object>();
                Integer k = 0;
                for (WCF_Quiz_Question__c q : qs.get(ms[i].Id)) {
                    Boolean wrong = trying && (h == 2 || (h < 2 && Math.mod(k, 6) == 5));
                    String other = q.Type__c == WCF_Training.WRITTEN ? null : q.Answer__c == 'A' ? 'B' : 'A';
                    answers.put(String.valueOf(q.Number__c.intValue()), q.Type__c == WCF_Training.WRITTEN ? 'Made-up written answer for sample data.' : wrong ? other : q.Answer__c);
                    k++;
                }
                WCF_Quiz_Attempt__c t = WCF_Training.mark(c.Id, ms[i], qs.get(ms[i].Id), answers);
                Integer ago = PLACED_AGO[h] == 0 ? 6 : Math.max(2, Math.min(PLACED_AGO[h], 200) - i * 9);
                t.Submitted_At__c = WCF_SampleKit.at(WCF_SampleKit.TODAY.addDays(-ago), 19, 10 + i);
                if (trying && h < 2 && t.Written_1_Question__c != null) t.Status__c = WCF_Training.TO_MARK;
                out.add(t);
                finish.add(!trying);
            }
        }
        WCF_SampleKit.ins(out);
        List<WCF_Quiz_Attempt__c> marks = new List<WCF_Quiz_Attempt__c>();
        for (Integer i = 0; i < out.size(); i++) if (finish[i] && out[i].Written_1_Question__c != null)
            marks.add(new WCF_Quiz_Attempt__c(Id = out[i].Id, Written_1_Points__c = out[i].Written_1_Max__c, Written_2_Points__c = out[i].Written_2_Question__c == null ? null : out[i].Written_2_Max__c));
        WCF_SampleKit.upd(marks);
        // The safety page is signed by everyone who passed that quiz.
        Map<Id, WCF_Training_Module__c> byId = new Map<Id, WCF_Training_Module__c>(ms);
        List<WCF_Module_Progress__c> signed = new List<WCF_Module_Progress__c>();
        for (WCF_Module_Progress__c p : [SELECT Id, Module__c, Contact__r.FirstName, Contact__r.LastName FROM WCF_Module_Progress__c WHERE Contact__c IN :who.values() AND Passed_On__c != null]) {
            WCF_Training_Module__c m = byId.get(p.Module__c);
            if (m != null && String.isNotBlank(m.Ack_Text__c)) signed.add(new WCF_Module_Progress__c(Id = p.Id, Ack_At__c = System.now(), Ack_Version__c = m.Ack_Version__c, Ack_Name__c = p.Contact__r.FirstName + ' ' + p.Contact__r.LastName));
        }
        WCF_SampleKit.upd(signed);
    }

    /** Receipts and dog records (small PDFs in Salesforce Files) and the practice log. No photos or videos: those live in app storage. */
    public static void uploads() {
        List<Placement__c> ps = [SELECT Id, Dog__c, Recipient__c, Placement_Date__c, Placement_Status__c FROM Placement__c
            WHERE Recipient__r.Department IN :handlerMarks() AND Placement_Status__c = 'Active' ORDER BY Placement_Date__c];
        if (ps.isEmpty() || [SELECT COUNT() FROM WCF_Handler_Upload__c WHERE Placement__c IN :ps] > 0) return;
        List<WCF_Handler_Upload__c> out = new List<WCF_Handler_Upload__c>();
        List<WCF_Practice_Session__c> practice = new List<WCF_Practice_Session__c>();
        List<String> skills = WCF_SampleKit.values(WCF_Practice_Session__c.Skills__c);
        List<String> shops = new List<String>{ 'Sample Pet Supply', 'Sample Animal Clinic', 'Sample Feed Store', 'Sample Groomer' };
        List<String> cats = new List<String>{ 'Food', 'Vet care', 'Gear', 'Grooming' };
        for (Integer i = 0; i < ps.size(); i++) {
            Placement__c p = ps[i];
            Integer back = Math.min(300, p.Placement_Date__c.daysBetween(WCF_SampleKit.TODAY));
            WCF_SampleKit.Rnd r = new WCF_SampleKit.Rnd('uploads' + i);
            for (Integer n = 0; n < 4; n++) out.add(new WCF_Handler_Upload__c(Handler__c = p.Recipient__c, Dog__c = p.Dog__c, Placement__c = p.Id, Kind__c = 'Receipt', Category__c = cats[n], Vendor__c = shops[n],
                Amount__c = r.between(18, 180) + 0.49, Taken_On__c = WCF_SampleKit.TODAY.addDays(-Math.max(1, Math.min(back, n * 24 + r.upTo(9)))), Autofilled__c = r.chance(0.7), Seen_By_Staff__c = n > 0 || i > 4));
            for (Integer n = 0; n < 2; n++) out.add(new WCF_Handler_Upload__c(Handler__c = p.Recipient__c, Dog__c = p.Dog__c, Placement__c = p.Id, Kind__c = 'Dog document',
                Category__c = n == 0 ? 'Vaccination record' : 'License or registration', Taken_On__c = WCF_SampleKit.TODAY.addDays(-Math.min(back, 30 + i * 11)),
                Due_On__c = WCF_SampleKit.TODAY.addDays(n == 0 ? -4 + i * 21 : 60 + i * 30), Due_For__c = n == 0 ? 'Rabies booster' : 'County license', Seen_By_Staff__c = n == 0 || i != 2));
            for (Integer n = 0; n < 10; n++) practice.add(new WCF_Practice_Session__c(Handler__c = p.Recipient__c, Dog__c = p.Dog__c, Placement__c = p.Id, Minutes__c = r.between(2, 9) * 5,
                Practice_Date__c = WCF_SampleKit.TODAY.addDays(-Math.min(back, n * (3 + Math.mod(i, 3)) + r.upTo(2))), Skills__c = String.join(r.some(skills, r.between(1, 4)), ';')));
        }
        for (WCF_Handler_Upload__c u : out) {
            u.Stored_In__c = 'Salesforce Files';
            u.File_Type__c = 'application/pdf';
            u.File_Name__c = u.Kind__c == 'Receipt' ? 'sample-receipt.pdf' : 'sample-record.pdf';
            if (u.Seen_By_Staff__c) u.Seen_On__c = System.now();
        }
        Blob receipt = Blob.toPdf('Sample receipt. Made up for the development website.'), rec = Blob.toPdf('Sample dog record. Made up for the development website.');
        for (WCF_Handler_Upload__c u : out) u.File_Size__c = u.Kind__c == 'Receipt' ? receipt.size() : rec.size();
        WCF_SampleKit.ins(out);
        WCF_SampleKit.ins(practice);
        List<ContentVersion> files = new List<ContentVersion>();
        for (WCF_Handler_Upload__c u : out) files.add(new ContentVersion(Title = 'Sample file', PathOnClient = u.File_Name__c, VersionData = u.Kind__c == 'Receipt' ? receipt : rec, FirstPublishLocationId = u.Id));
        insert files;
    }
}
