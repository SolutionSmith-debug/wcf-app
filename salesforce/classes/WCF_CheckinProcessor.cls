/**
 * WCF_CheckinProcessor: turns a check-in handed in on the WCF web app into an Assessment Result, the same record and
 * the same steps as the website forms' Salesforce connectors (Form 13 connector 20 for the intake, Form 33 connector 48
 * for follow-ups):
 *   intake only:  the Contact gets Veteran or First Responder, Branch or Service (when any is picked), Research Consent
 *                 and its date, and Home Phone (only when the member gave one); the Resiliency program record is
 *                 found or created and marked active from today
 *   every one:    a new Assessment_Result__c with every answer, every score (WCF_CheckinScoring), the wave,
 *                 Interpretation Status Pending and today's date (Eastern time)
 * Then the draft is marked Processed and its answers are cleared, so the answers live in one place only.
 *
 * Runs from the trigger on WCF_Checkin_Submitted__e. That trigger's Platform Event Subscriber Configuration names the
 * user it runs as: the same user as the website forms' connector, so the high-risk alert (WCF_Outreach), the results
 * letter and every flow on Assessment Result run exactly as they do for a website form. Set it up in each org; it is
 * not kept in this repository because it names a user.
 *
 * If saving fails, nothing is half saved: the draft is marked Failed with the reason, its answers are kept, and a
 * WCF_Form_Error__c record puts it in front of staff (Systems page and the daily report). retry() hands it in again.
 */
public without sharing class WCF_CheckinProcessor {
    public static final String PROGRAM_TYPE = 'WCF Resiliency Program';

    public static void handle(List<WCF_Checkin_Submitted__e> events) {
        Set<Id> ids = new Set<Id>();
        for (WCF_Checkin_Submitted__e e : events) {
            try {
                Id i = Id.valueOf(e.Draft_Id__c);
                if (i.getSObjectType() == WCF_Checkin_Draft__c.SObjectType) ids.add(i);
            } catch (Exception x) {
                System.debug(LoggingLevel.ERROR, 'WCF_CheckinProcessor bad draft id');
            }
        }
        if (ids.isEmpty()) return;
        // Only Submitted drafts: an event delivered twice finds its draft already Processed and does nothing.
        for (WCF_Checkin_Draft__c d : [SELECT Id, Name, Contact__c, Contact__r.Name, Wave__c, Data__c, Status__c FROM WCF_Checkin_Draft__c
                                       WHERE Id IN :ids AND Status__c = 'Submitted' FOR UPDATE]) {
            process(d);
        }
    }

    @TestVisible static void process(WCF_Checkin_Draft__c d) {
        Savepoint sp = Database.setSavepoint();
        try {
            if (d.Contact__c == null) throw new WCF_CheckinScoring.BadInputException('The member\'s Contact no longer exists.');
            Map<String, Object> data = (Map<String, Object>) JSON.deserializeUntyped(d.Data__c);
            Map<String, List<Integer>> answers = WCF_CheckinScoring.answers(data.get('answers'));
            Date today = todayEt();
            if (d.Wave__c == WCF_MemberCheckin.BASELINE) intake(d.Contact__c, (Map<String, Object>) data.get('intake'), today);
            Assessment_Result__c r = new Assessment_Result__c(
                Contact__c = d.Contact__c, Assessment_Wave__c = d.Wave__c, Interpretation_Status__c = 'Pending', Administration_Date__c = today
            );
            WCF_CheckinScoring.apply(r, answers);
            insert r;
            update new WCF_Checkin_Draft__c(Id = d.Id, Status__c = 'Processed', Processed_On__c = System.now(), Result__c = r.Id, Data__c = null, Error__c = null);
        } catch (Exception e) {
            Database.rollback(sp);
            String why = (e.getTypeName() + ': ' + e.getMessage()).left(255);
            update new WCF_Checkin_Draft__c(Id = d.Id, Status__c = 'Failed', Error__c = why);
            insert new WCF_Form_Error__c(
                Form__c = 'Web app check-in', Source__c = 'WCF web app', Status__c = 'Open', Received_On__c = System.now(),
                Subject__c = ('Check-in not saved: ' + d.Name).left(255),
                Error__c = 'A ' + d.Wave__c + ' check-in handed in on the web app by ' + (d.Contact__r == null ? 'a member' : d.Contact__r.Name)
                    + ' could not be saved as an Assessment Result. The answers are kept on Check-In Draft ' + d.Name
                    + '. Fix the cause, then run WCF_CheckinProcessor.retry(\'' + d.Id + '\') in Execute Anonymous.\n\n' + why
            );
            System.debug(LoggingLevel.ERROR, 'WCF_CheckinProcessor ' + d.Name + ' ' + why);
        }
    }

    /** Website form connector 20, steps 1 and 1.1, for an intake. */
    static void intake(Id cid, Map<String, Object> m, Date today) {
        if (m == null) throw new WCF_CheckinScoring.BadInputException('The intake answers are missing.');
        Contact c = new Contact(Id = cid);
        c.Veteran_or_First_Responder__c = m.get('veteran') == 'yes';
        List<String> picked = new List<String>();
        if (m.get('branches') instanceof List<Object>) for (Object o : (List<Object>) m.get('branches')) picked.add(String.valueOf(o));
        if (!picked.isEmpty()) c.Branch_or_Service__c = String.join(picked, ';');
        c.Research_Consent__c = m.get('research') == 'yes' ? 'Consented' : 'Declined';
        c.Research_Consent_Date__c = today;
        if (m.get('phone') instanceof String && String.isNotBlank((String) m.get('phone'))) c.HomePhone = (String) m.get('phone');
        update c;

        List<WCF_Program__c> ps = [SELECT Id FROM WCF_Program__c WHERE Contact__c = :cid AND Program_Type__c = :PROGRAM_TYPE
                                   ORDER BY LastModifiedDate DESC LIMIT 1];
        WCF_Program__c p = ps.isEmpty() ? new WCF_Program__c(Contact__c = cid, Program_Type__c = PROGRAM_TYPE) : ps[0];
        p.Is_Active_Enrollment__c = true;
        p.Start_Date__c = today;
        upsert p;
    }

    /** Hand a Failed check-in in again, once the cause is fixed. */
    public static void retry(Id draftId) {
        WCF_Checkin_Draft__c d = [SELECT Id, Status__c FROM WCF_Checkin_Draft__c WHERE Id = :draftId];
        if (d.Status__c != 'Failed') return;
        update new WCF_Checkin_Draft__c(Id = d.Id, Status__c = 'Submitted', Error__c = null);
        EventBus.publish(new WCF_Checkin_Submitted__e(Draft_Id__c = d.Id));
    }

    /** The day in Eastern time, the day WCF runs on (the website forms stamp the same). */
    public static Date todayEt() {
        return Date.valueOf(System.now().format('yyyy-MM-dd', 'America/New_York'));
    }
}
