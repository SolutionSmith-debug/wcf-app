/**
 * WCF_SampleData: loads a made-up data set into a sandbox, so every page of the WCF web app has something to show, and
 * takes it all out again. It refuses to run anywhere but a sandbox. How to use it: README.md in this folder.
 *
 *   WCF_SampleData.run('classPeople', 1);     one part of one step (each is safe to run twice)
 *   WCF_SampleData.dry('classPeople', 1);     the same, then undone; the answer is in the error message
 *   WCF_SampleData.remove();                  takes out one batch; run it until left() is 0
 */
public without sharing class WCF_SampleData {
    /** Set by whoever runs the time and approval steps: the person signed in to the app, and a second staff member. */
    public static Id me = UserInfo.getUserId();
    public static Id other;

    /** Steps in order, with their first and last part. */
    public static final List<String> STEPS = new List<String>{
        'classPeople 1 8', 'pipeline 1 3', 'cohorts 1 1', 'enrollments 1 8', 'scores 1 16', 'pipelineScores 1 1', 'waves 1 7', 'attendance 1 8', 'makeups 1 1', 'ratings 4 8', 'weeklyChecks 5 8',
        'interestCalls 1 6', 'urgent 1 1', 'applicants 1 1', 'applications 1 1', 'applicationParts 1 1', 'dogs 1 1', 'behavior 1 1', 'training 1 1', 'uploads 1 1',
        'volunteers 1 1', 'events 1 1', 'eventPeople 1 12', 'donors 1 2', 'organizations 1 1', 'gifts 1 4', 'monthly 1 2', 'otherMoney 1 1', 'grants 1 1', 'lastYear 1 1', 'website 1 1', 'thanks 1 1', 'inquiries 1 1', 'doubles 1 1',
        'hours 1 1', 'formErrors 1 1', 'deciders 1 1', 'requests 1 1', 'emails 1 6',
        // 20 minutes later, and once the roles are given:
        'openUrgent 1 1', 'community 1 1', 'communityGroups 1 1', 'board 1 3'
    };

    static void sandboxOnly() {
        if (![SELECT IsSandbox FROM Organization LIMIT 1].IsSandbox) throw new WCF_SampleKit.SampleException('Sample data is for sandboxes only.');
    }

    public static void dry(String step, Integer part) {
        run(step, part);
        throw new WCF_SampleKit.SampleException('DRY ' + step + ' ' + part + ' rows ' + Limits.getDmlRows() + ' cpu ' + Limits.getCpuTime() + ' soql ' + Limits.getQueries() + ' heap ' + Limits.getHeapSize()
            + ' jobs ' + Limits.getQueueableJobs() + ' emails ' + Limits.getEmailInvocations() + ' futures ' + Limits.getFutureCalls());
    }

    public static void run(String step, Integer part) {
        sandboxOnly();
        // The automations meant for real applicants and removals stand down for this transaction.
        WCF_ProgramRemoval.applying = true;
        if (step == 'classPeople') WCF_SampleClasses.classPeople(part);
        else if (step == 'pipeline') WCF_SampleClasses.pipeline(part);
        else if (step == 'cohorts') WCF_SampleClasses.cohorts();
        else if (step == 'enrollments') WCF_SampleClasses.enrollments(part);
        else if (step == 'scores') WCF_SampleClasses.scores(part);
        else if (step == 'pipelineScores') WCF_SampleClasses.pipelineScores();
        else if (step == 'waves') WCF_SampleClasses.waves(part);
        else if (step == 'attendance') WCF_SampleClasses.attendance(part);
        else if (step == 'makeups') WCF_SampleClasses.makeups();
        else if (step == 'ratings') WCF_SampleClasses.ratings(part);
        else if (step == 'weeklyChecks') WCF_SampleClasses.weeklyChecks(part);
        else if (step == 'interestCalls') WCF_SampleClasses.interestCalls(part);
        else if (step == 'urgent') WCF_SampleClasses.urgent();
        else if (step == 'openUrgent') WCF_SampleClasses.openUrgent();
        else if (step == 'applicants') WCF_SampleDogs.applicants();
        else if (step == 'applications') WCF_SampleDogs.applications();
        else if (step == 'applicationParts') WCF_SampleDogs.applicationParts();
        else if (step == 'dogs') WCF_SampleDogs.dogs();
        else if (step == 'behavior') WCF_SampleDogs.behavior();
        else if (step == 'training') WCF_SampleDogs.training();
        else if (step == 'uploads') WCF_SampleDogs.uploads();
        else if (step == 'volunteers') WCF_SampleGiving.volunteers();
        else if (step == 'events') WCF_SampleGiving.events();
        else if (step == 'eventPeople') WCF_SampleGiving.eventPeople(part);
        else if (step == 'donors') WCF_SampleGiving.donors(part);
        else if (step == 'organizations') WCF_SampleGiving.organizations();
        else if (step == 'gifts') WCF_SampleGiving.gifts(part);
        else if (step == 'monthly') WCF_SampleGiving.monthly(part);
        else if (step == 'otherMoney') WCF_SampleGiving.otherMoney();
        else if (step == 'grants') WCF_SampleGiving.grants();
        else if (step == 'lastYear') WCF_SampleGiving.lastYear();
        else if (step == 'website') WCF_SampleGiving.website();
        else if (step == 'thanks') WCF_SampleGiving.thanks();
        else if (step == 'inquiries') WCF_SampleGiving.inquiries();
        else if (step == 'doubles') WCF_SampleGiving.doubles();
        else if (step == 'hours') WCF_SampleStaff.hours(other);
        else if (step == 'formErrors') WCF_SampleStaff.formErrors();
        else if (step == 'deciders') WCF_SampleStaff.deciders();
        else if (step == 'requests') WCF_SampleStaff.requests();
        else if (step == 'community') WCF_SampleStaff.community();
        else if (step == 'communityGroups') WCF_SampleStaff.groups();
        else if (step == 'board') WCF_SampleStaff.board(part);
        else if (step == 'emails') emails(part);
        else throw new WCF_SampleKit.SampleException('No step called ' + step);
    }

    /**
     * Email addresses that can never receive mail, added last. People an automation could write to get none: those with a
     * check-in open or coming, in the running class, or still being asked to take the intake.
     */
    static void emails(Integer part) {
        String term = WCF_SampleKit.MARK + ' %';
        List<Contact> out = new List<Contact>();
        for (Contact c : [SELECT Id, FirstName, LastName, Department, Interest_Status__c FROM Contact WHERE Department LIKE :term AND Email = null ORDER BY Department]) {
            String k = WCF_SampleKit.keyOf(c);
            if (k.startsWith('R6') || k.startsWith('R7') || k.startsWith('R8') || c.Interest_Status__c == 'Intake Invited' || c.Interest_Status__c == 'Awaiting Cohort') continue;
            String e = (c.FirstName + '.' + c.LastName + '.' + k.replace('-', '')).toLowerCase() + '@sample.invalid';
            out.add(new Contact(Id = c.Id, Email = e, npe01__HomeEmail__c = e, npe01__Preferred_Email__c = 'Personal'));
            if (out.size() == 60) break;
        }
        WCF_SampleKit.upd(out);
    }

    // =========================== taking it out again ===========================

    static final String WHO = 'Department LIKE \'WCF sample data %\'', CLS = 'Name LIKE \'Sample Class %\'', PACKET = 'Cycle__r.Name LIKE \'%-SM0_\'', GRP = 'Name LIKE \'Sample: %\'';

    /** What to take out, in an order that leaves nothing pointing at something already gone: object | which ones. */
    public static List<String> things() {
        List<String> names = new List<String>();
        for (String e : WCF_SampleGiving.EVENTS) names.add('\'' + e.substringBefore('|') + '\'');
        return new List<String>{
            'WCF_Community_Report__c|Post__r.Author__r.' + WHO + ' OR Message__r.Sender__r.' + WHO, 'WCF_Community_Post__c|Parent__c != null AND (Author__r.' + WHO + ' OR Cohort__r.' + CLS + ' OR Group__r.' + GRP + ')',
            'WCF_Community_Post__c|Author__r.' + WHO + ' OR Cohort__r.' + CLS + ' OR Group__r.' + GRP, 'WCF_Community_Message__c|Sender__r.' + WHO + ' OR Conversation__r.Person_A__r.' + WHO + ' OR Conversation__r.Person_B__r.' + WHO,
            'WCF_Community_Conversation__c|Person_A__r.' + WHO + ' OR Person_B__r.' + WHO, 'WCF_Community_Block__c|Blocker__r.' + WHO + ' OR Blocked__r.' + WHO, 'WCF_Community_Member__c|Member__r.' + WHO,
            'WCF_Community_Membership__c|Member__r.' + WHO + ' OR Group__r.' + GRP, 'WCF_Community_Group__c|' + GRP,
            'WCF_Governance_Execution__c|Document__r.Name LIKE \'Sample: %\'', 'WCF_Governance_Doc__c|Name LIKE \'Sample: %\'', 'WCF_Board_Note__c|Item__r.' + PACKET, 'WCF_Board_Disclosure__c|Item__r.' + PACKET,
            'WCF_Board_Recipient__c|' + PACKET, 'WCF_Board_Revision__c|Item__r.' + PACKET, 'WCF_Board_Item__c|' + PACKET + ' OR From_Request__r.Title__c LIKE \'Sample:%\'', 'WCF_Board_Cycle__c|Name LIKE \'%-SM0_\'',
            'WCF_Board_Seat__c|Name LIKE \'%(sample)\'', 'WCF_Approval_Request__c|Title__c LIKE \'Sample:%\'', 'WCF_Decision_Authority__c|Basis__c = \'Sample data\'', 'WCF_Time_Entry__c|Note__c = \'Sample data\'', 'WCF_Staff_Cost_Rate__c|Hourly_Cost__c IN (38.43, 41.17)',
            'WCF_Form_Error__c|Response_Id__c LIKE \'SAMPLE-%\'', 'WCF_Donor_Thanks__c|Thanks_Key__c LIKE \'sample-%\'', 'WCF_Donation__c|Gift_Key__c LIKE \'sample-%\'', 'WCF_Sponsor_Listing__c|Title__c LIKE \'Sample: %\'',
            'Opportunity|npsp__Primary_Contact__r.' + WHO + ' OR Account.Site = \'WCF sample data\' OR npe03__Recurring_Donation__r.npe03__Contact__r.' + WHO, 'npe03__Recurring_Donation__c|npe03__Contact__r.' + WHO,
            'WCF_Event_Note__c|Contact__r.' + WHO, 'WCF_Volunteer_Agreement__c|Contact__r.' + WHO, 'GW_Volunteers__Volunteer_Hours__c|GW_Volunteers__Contact__r.' + WHO, 'CampaignMember|Contact.' + WHO, 'Campaign|Name IN (' + String.join(names, ', ') + ')',
            'WCF_Feeding_Day__c|Handler__r.' + WHO + ' OR Dog__r.Litter__r.Name LIKE \'Sample Litter %\'', 'WCF_Feeding_Plan__c|Handler__r.' + WHO + ' OR Dog__r.Litter__r.Name LIKE \'Sample Litter %\'',
            'WCF_Dog_Heat__c|Handler__r.' + WHO + ' OR Dog__r.Litter__r.Name LIKE \'Sample Litter %\'', 'WCF_Handler_Upload__c|Handler__r.' + WHO, 'WCF_Practice_Session__c|Handler__r.' + WHO, 'WCF_Command_Level__c|Handler__r.' + WHO, 'WCF_Dog_Emergency__c|Handler__r.' + WHO, 'WCF_Quiz_Attempt__c|Contact__r.' + WHO, 'WCF_Module_Progress__c|Contact__r.' + WHO,
            'Dog_Behavior_Assessment__c|Handler__r.' + WHO, 'Dog_Follow_Up__c|Handler__r.' + WHO, 'Placement__c|Recipient__r.' + WHO, 'Dog__c|Litter__r.Name LIKE \'Sample Litter %\'', 'Litter__c|Name LIKE \'Sample Litter %\'',
            'Task|WhoId IN (SELECT Id FROM Contact WHERE ' + WHO + ')', 'WCF_Outreach__c|Contact__r.' + WHO + ' OR Lead__r.Title = \'WCF sample data\'', 'Lead|Title = \'WCF sample data\'',
            'WCF_Program_Removal__c|Contact__r.' + WHO, 'WCF_Program__c|Contact__r.' + WHO, 'Wave_Schedule__c|Participant__r.' + WHO, 'Attendance__c|Enrollment__r.Cohort__r.' + CLS, 'Session_Feedback__c|Cohort__r.' + CLS,
            'Makeup_Video__c|Cohort__r.' + CLS, 'Assessment_Result__c|Contact__r.' + WHO, 'Program_Enrollment__c|Contact__r.' + WHO, 'Cohort__c|' + CLS,
            // A household goes with the people in it.
            'Account|Id IN (SELECT AccountId FROM Contact WHERE ' + WHO + ') AND RecordType.DeveloperName = \'HH_Account\'', 'Contact|' + WHO, 'Account|Site = \'WCF sample data\''
        };
    }

    /** How many records of the set there are, by object. */
    public static Map<String, Integer> count() {
        Map<String, Integer> out = new Map<String, Integer>();
        for (String t : things()) {
            Integer n = Database.countQuery('SELECT COUNT() FROM ' + t.replaceFirst('\\|', ' WHERE '));
            String o = t.substringBefore('|');
            if (n > 0 && (!out.containsKey(o) || out.get(o) < n)) out.put(o, n);
        }
        return out;
    }
    public static Integer left() { Integer n = 0; for (Integer x : count().values()) n += x; return n; }

    /** Takes out one batch: the first kind of record that still has any. */
    public static void remove() {
        sandboxOnly();
        WCF_ProgramRemoval.applying = true;
        for (String t : things()) {
            String o = t.substringBefore('|');
            Integer batch = o == 'Contact' || o == 'Account' || o == 'Opportunity' ? 40 : 200;
            List<SObject> rows = Database.query('SELECT Id FROM ' + t.replaceFirst('\\|', ' WHERE ') + ' LIMIT ' + batch);
            if (rows.isEmpty()) continue;
            if (o == 'WCF_Handler_Upload__c' || o == 'WCF_Board_Cycle__c') {
                Set<Id> ids = new Map<Id, SObject>(rows).keySet(), docs = new Set<Id>();
                for (ContentDocumentLink l : [SELECT ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId IN :ids]) docs.add(l.ContentDocumentId);
                delete [SELECT Id FROM ContentDocument WHERE Id IN :docs];
            }
            delete rows;
            return;
        }
    }
}
