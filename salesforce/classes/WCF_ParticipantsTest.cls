@IsTest
private class WCF_ParticipantsTest {
    static final String DOG = WCF_ServiceDogPipeline.DOG_TYPE;

    /** One person for each way into a program, and two who are in none. */
    @TestSetup
    static void data() {
        Date today = WCF_AppApi.todayEt();
        List<Contact> cs = new List<Contact>();
        for (String last : new List<String>{ 'PWaiting', 'PFinished', 'PQuiet', 'PDeclined', 'PClassOnly', 'PLeftClass', 'PCheckinOnly', 'PApplied', 'PResRecord', 'PPlaced', 'PVolunteer', 'PDonor' })
            cs.add(new Contact(FirstName = 'Zz', LastName = last, Email = 'zz.' + last.toLowerCase() + '@example.com'));
        Map<String, String> status = new Map<String, String>{ 'PWaiting' => 'Awaiting Cohort', 'PFinished' => 'Completed', 'PQuiet' => 'Unresponsive', 'PDeclined' => 'Declined' };
        for (Contact c : cs) if (status.containsKey(c.LastName)) { c.Interest_Status__c = status.get(c.LastName); c.Interest_Date__c = today.addDays(-30); }
        insert cs;
        Map<String, Id> who = new Map<String, Id>();
        for (Contact c : cs) who.put(c.LastName, c.Id);

        Cohort__c before = new Cohort__c(Name = 'Participants Earlier', Status__c = 'Completed', Start_Date__c = today.addDays(-200)),
            now = new Cohort__c(Name = 'Participants Now', Status__c = 'Active', Start_Date__c = today.addDays(-10), Capacity__c = 12);
        insert new List<Cohort__c>{ before, now };
        insert new List<Program_Enrollment__c>{
            new Program_Enrollment__c(Contact__c = who.get('PClassOnly'), Cohort__c = before.Id, Status__c = 'Withdrawn'),
            new Program_Enrollment__c(Contact__c = who.get('PClassOnly'), Cohort__c = now.Id, Status__c = 'Active'),
            new Program_Enrollment__c(Contact__c = who.get('PLeftClass'), Cohort__c = before.Id, Status__c = 'Withdrawn')
        };
        insert new Assessment_Result__c(Contact__c = who.get('PCheckinOnly'), Assessment_Wave__c = 'Baseline', Administration_Date__c = today);
        insert new List<WCF_Program__c>{
            new WCF_Program__c(Contact__c = who.get('PApplied'), Program_Type__c = DOG, Service_Dog_Stage__c = 'Application Submitted'),
            new WCF_Program__c(Contact__c = who.get('PResRecord'), Program_Type__c = 'WCF Resiliency Program')
        };
        Dog__c d = new Dog__c(Name = 'ZZTEST Participants');
        insert d;
        insert new Placement__c(Recipient__c = who.get('PPlaced'), Dog__c = d.Id, Placement_Status__c = 'Active');
    }

    static Map<String, Object> read(User u) {
        RestRequest req = new RestRequest();
        req.requestURI = '/services/apexrest/wcfapp/v1/participants';
        req.httpMethod = 'GET';
        RestContext.request = req;
        RestContext.response = new RestResponse();
        System.runAs(u) { WCF_AppApi.doGet(); }
        Map<String, Object> out = (Map<String, Object>) JSON.deserializeUntyped(RestContext.response.responseBody.toString());
        out.put('_status', RestContext.response.statusCode);
        return out;
    }
    /** The rows of the people above, by last name. */
    static Map<String, Map<String, Object>> byName(Map<String, Object> answer) {
        Map<String, Map<String, Object>> out = new Map<String, Map<String, Object>>();
        for (Object o : (List<Object>) answer.get('people')) {
            Map<String, Object> m = (Map<String, Object>) o;
            String name = (String) m.get('name');
            if (!name.startsWith('Zz P')) continue;
            System.assert(!out.containsKey(name.substringAfter(' ')), 'each person once: ' + name);
            out.put(name.substringAfter(' '), m);
        }
        return out;
    }

    /** The page and the member app must never disagree on who is a participant. */
    @IsTest static void everyoneInAProgramIsOnItAndNobodyElse() {
        Map<String, Object> r = read(WCF_AppTestRoles.runnerAsResponder());
        System.assertEquals(200, r.get('_status'));
        System.assertEquals(new List<Object>(), r.get('closed'));
        Set<String> listed = byName(r).keySet(), expected = new Set<String>();
        Map<Id, Contact> made = new Map<Id, Contact>([SELECT LastName FROM Contact WHERE FirstName = 'Zz' AND LastName LIKE 'P%']);
        for (Id i : WCF_MemberEvents.inPrograms(made.keySet())) expected.add(made.get(i).LastName);
        System.assertEquals(10, expected.size(), 'everyone but the volunteer and the donor');
        System.assertEquals(expected, listed);
    }

    @IsTest static void aRowSaysWhereSomeoneStandsAndNothingElse() {
        Map<String, Object> r = read(WCF_AppTestRoles.runnerAsResponder());
        Map<String, Map<String, Object>> rowOf = byName(r);
        System.assertEquals('Awaiting Cohort', rowOf.get('PWaiting').get('status'));
        System.assertEquals(String.valueOf(WCF_AppApi.todayEt().addDays(-30)), rowOf.get('PWaiting').get('formOn'));
        System.assertEquals('Declined', rowOf.get('PDeclined').get('status'));
        List<Object> classes = (List<Object>) rowOf.get('PClassOnly').get('classes');
        System.assertEquals(2, classes.size());
        System.assertEquals('Participants Now', ((Map<String, Object>) classes[0]).get('name'), 'newest class first');
        System.assertEquals('Active', ((Map<String, Object>) classes[0]).get('status'));
        System.assertEquals(String.valueOf(WCF_AppApi.todayEt()), rowOf.get('PCheckinOnly').get('intakeOn'));
        System.assertEquals('Application Submitted', rowOf.get('PApplied').get('dogStage'));
        System.assertEquals(new List<Object>{ true, false }, new List<Object>{ rowOf.get('PApplied').get('dogProgram'), rowOf.get('PApplied').get('hasDog') });
        System.assertEquals(false, rowOf.get('PResRecord').get('dogProgram'), 'a Resiliency record is not a dog application');
        System.assertEquals(true, rowOf.get('PPlaced').get('hasDog'));
        System.assertEquals(new Set<String>{ 'personId', 'name', 'status', 'formOn', 'intakeOn', 'possibleDuplicate', 'classes', 'dogProgram', 'dogStage', 'hasDog' }, rowOf.get('PWaiting').keySet());
    }

    @IsTest static void aListThatIsCutShortSaysSo() {
        WCF_Participants.mostPeople = 3;
        Map<String, Object> r = read(WCF_AppTestRoles.runnerAsResponder());
        System.assertEquals(3, ((List<Object>) r.get('people')).size());
        System.assertEquals(true, r.get('more'));
    }

    /** The Resiliency track has the page and is told what it can't see; the other tracks have pages of their own. */
    @IsTest static void byTrack() {
        User res = WCF_AppTestRoles.onTrack('partres', 'WCF_Resiliency_Track');
        Map<String, Object> r = read(res);
        System.assertEquals(200, r.get('_status'));
        System.assertEquals(new List<Object>{ 'dogs' }, r.get('closed'));
        // Everyone with an interest form, a class or a check-in. An org's own automation may start one of those for a dog applicant, so it is read, not assumed.
        Set<String> expected = new Set<String>();
        for (Contact c : [SELECT LastName FROM Contact WHERE FirstName = 'Zz' AND LastName LIKE 'P%'
            AND (Interest_Status__c != null OR Interest_Date__c != null OR Intake_Invited_On__c != null)]) expected.add(c.LastName);
        for (Program_Enrollment__c e : [SELECT Contact__r.LastName FROM Program_Enrollment__c WHERE Contact__r.FirstName = 'Zz']) expected.add(e.Contact__r.LastName);
        for (Assessment_Result__c a : [SELECT Contact__r.LastName FROM Assessment_Result__c WHERE Contact__r.FirstName = 'Zz']) expected.add(a.Contact__r.LastName);
        System.assert(expected.containsAll(new List<String>{ 'PWaiting', 'PFinished', 'PQuiet', 'PDeclined', 'PClassOnly', 'PLeftClass', 'PCheckinOnly' }), String.valueOf(expected));
        System.assert(!expected.contains('PPlaced') && !expected.contains('PResRecord'), String.valueOf(expected));
        System.assertEquals(expected, byName(r).keySet());
        for (Map<String, Object> m : byName(r).values()) System.assertEquals(new List<Object>{ false, null, false }, new List<Object>{ m.get('dogProgram'), m.get('dogStage'), m.get('hasDog') });
        for (String g : new List<String>{ 'WCF_Canine_Track', 'WCF_Community_Track', 'WCF_Facilitator_Track' }) {
            r = read(WCF_AppTestRoles.onTrack('partno', g));
            System.assertEquals(403, r.get('_status'), g);
            System.assert(!r.containsKey('people'), g);
        }
    }
}
