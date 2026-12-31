/**
 * WCF_Participants: everyone who is or was in a WCF program, each person once, for the Participants page of the Team Room
 * (Seth, Dec 31 2026: "We also need to be able to see all participants in the Participants tab"). Called through WCF_AppApi AS
 * THE SIGNED-IN STAFF USER.
 *
 * Who counts is the member app's own rule, WCF_MemberEvents.inProgram: an interest form, status or intake invitation, a class, a
 * check-in, a program record or a placed dog. WCF_ParticipantsTest holds the two against each other. Volunteers, donors and the
 * October 2026 import with none of these are not on it.
 *
 * "with sharing" + USER_MODE, and each part is read on its own: one this user can't read is named in "closed" and the rest still
 * comes. Names, status, class and dates only: never a score, an answer, a note or a flag. The step someone is at is worked out in
 * the app (src/lib/participants.ts).
 */
public with sharing class WCF_Participants {
    @TestVisible static Integer mostPeople = 2000;
    static final Integer READ = 10000;

    static Map<Id, Map<String, Object>> rows = new Map<Id, Map<String, Object>>();

    public static Map<String, Object> page() {
        rows.clear();
        List<String> closed = new List<String>();
        Boolean full = false;

        try {
            // One search for each field, never one with OR: among WCF's 500,000 contacts an OR takes 5 to 15 seconds (WCF_AppPath).
            Map<Id, Contact> asked = new Map<Id, Contact>([SELECT Id, Name, FirstName, LastName, Interest_Status__c, Interest_Date__c FROM Contact
                WHERE Interest_Status__c != null WITH USER_MODE LIMIT :READ]);
            asked.putAll([SELECT Id, Name, FirstName, LastName, Interest_Status__c, Interest_Date__c FROM Contact
                WHERE Interest_Date__c != null WITH USER_MODE LIMIT :READ]);
            asked.putAll([SELECT Id, Name, FirstName, LastName, Interest_Status__c, Interest_Date__c FROM Contact
                WHERE Intake_Invited_On__c != null WITH USER_MODE LIMIT :READ]);
            full = full || asked.size() >= READ;
            List<Contact> invited = new List<Contact>();
            for (Contact c : asked.values()) {
                Map<String, Object> r = row(c.Id, c.Name);
                r.put('status', c.Interest_Status__c);
                r.put('formOn', c.Interest_Date__c == null ? null : String.valueOf(c.Interest_Date__c));
                if (c.Interest_Status__c == 'Intake Invited') invited.add(c);
            }
            if (!invited.isEmpty()) for (Id i : WCF_AppViews.possibleDuplicates(invited)) rows.get(i).put('possibleDuplicate', true);
        } catch (Exception e) { closed.add('interest'); }

        try {
            // Newest class first. "Interested" only asked and "Withdrawn" left: the app shows a class only for a seat (WCF_AppViews.IN_CLASS).
            List<Program_Enrollment__c> seats = [SELECT Contact__c, Contact__r.Name, Status__c, Cohort__c, Cohort__r.Name FROM Program_Enrollment__c
                WHERE Contact__c != null WITH USER_MODE ORDER BY Cohort__r.Start_Date__c DESC NULLS LAST, CreatedDate DESC LIMIT :READ];
            full = full || seats.size() >= READ;
            for (Program_Enrollment__c e : seats)
                ((List<Object>) row(e.Contact__c, e.Contact__r?.Name).get('classes')).add(new Map<String, Object>{ 'id' => e.Cohort__c, 'name' => e.Cohort__r?.Name, 'status' => e.Status__c });
        } catch (Exception e) { closed.add('classes'); }

        try {
            // That there is a check-in and when the intake came in, nothing it says.
            List<Assessment_Result__c> done = [SELECT Contact__c, Contact__r.Name, Assessment_Wave__c, CreatedDate FROM Assessment_Result__c
                WHERE Contact__c != null WITH USER_MODE ORDER BY CreatedDate LIMIT :READ];
            full = full || done.size() >= READ;
            for (Assessment_Result__c a : done) {
                Map<String, Object> r = row(a.Contact__c, a.Contact__r?.Name);
                if (a.Assessment_Wave__c == 'Baseline') r.put('intakeOn', String.valueOf(WCF_AppReports.dayEt(a.CreatedDate)));
            }
        } catch (Exception e) { closed.add('checkins'); }

        try {
            List<WCF_Program__c> programs = [SELECT Contact__c, Contact__r.Name, Program_Type__c, Service_Dog_Stage__c FROM WCF_Program__c
                WHERE Contact__c != null WITH USER_MODE ORDER BY CreatedDate LIMIT :READ];
            full = full || programs.size() >= READ;
            for (WCF_Program__c p : programs) {
                Map<String, Object> r = row(p.Contact__c, p.Contact__r?.Name);
                if (p.Program_Type__c == null || !p.Program_Type__c.split(';').contains(WCF_ServiceDogPipeline.DOG_TYPE)) continue;
                r.put('dogProgram', true);
                r.put('dogStage', p.Service_Dog_Stage__c);
            }
            List<Placement__c> placed = [SELECT Recipient__c, Recipient__r.Name, Placement_Status__c FROM Placement__c
                WHERE Recipient__c != null WITH USER_MODE LIMIT :READ];
            full = full || placed.size() >= READ;
            for (Placement__c p : placed) {
                Map<String, Object> r = row(p.Recipient__c, p.Recipient__r?.Name);
                r.put('dogProgram', true);
                if (p.Placement_Status__c == 'Active') r.put('hasDog', true);
            }
        } catch (Exception e) { closed.add('dogs'); }

        // By name. What a very long list leaves out is said ("more"), never left out quietly.
        List<String> order = new List<String>();
        for (Id i : rows.keySet()) order.add(((String) rows.get(i).get('name')).toLowerCase() + '|' + i);
        order.sort();
        List<Object> people = new List<Object>();
        for (Integer n = 0; n < Math.min(order.size(), mostPeople); n++) people.add(rows.get((Id) order[n].substringAfterLast('|')));
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'closed' => closed, 'more' => full || order.size() > mostPeople, 'people' => people };
    }

    static Map<String, Object> row(Id who, String name) {
        if (!rows.containsKey(who)) rows.put(who, new Map<String, Object>{
            'personId' => who, 'name' => name == null ? 'Unknown person' : name, 'status' => null, 'formOn' => null, 'intakeOn' => null,
            'possibleDuplicate' => false, 'classes' => new List<Object>(), 'dogProgram' => false, 'dogStage' => null, 'hasDog' => false });
        return rows.get(who);
    }
}
