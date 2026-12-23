/**
 * WCF_ReferenceLog: keeps WCF_Reference__c.Contact_Status__c equal to the newest entry in that reference's contact log
 * (WCF_Reference_Contact__c), however the entry was added, changed or removed. Called by WCF_ReferenceContactTrigger.
 * Without sharing: whoever may add an entry may not be able to edit the reference itself.
 */
public without sharing class WCF_ReferenceLog {
    public static void check(List<WCF_Reference_Contact__c> rows) {
        for (WCF_Reference_Contact__c r : rows)
            if (r.Contacted_On__c != null && r.Contacted_On__c > WCF_AppApi.todayEt()) r.Contacted_On__c.addError('Pick a day that isn\'t after today.');
    }

    public static void settle(List<WCF_Reference_Contact__c> rows) {
        Set<Id> ids = new Set<Id>();
        for (WCF_Reference_Contact__c r : rows) ids.add(r.WCF_Reference__c);
        List<WCF_Reference__c> changed = new List<WCF_Reference__c>();
        // Same day: the one added last wins, so a correction is simply another entry.
        for (WCF_Reference__c r : [SELECT Id, Contact_Status__c, Contact_Status_On__c,
                (SELECT Outcome__c, Contacted_On__c FROM Contact_Log__r ORDER BY Contacted_On__c DESC, CreatedDate DESC, Name DESC LIMIT 1)
                FROM WCF_Reference__c WHERE Id IN :ids]) {
            WCF_Reference_Contact__c last = r.Contact_Log__r.isEmpty() ? null : r.Contact_Log__r[0];
            String status = last == null ? null : last.Outcome__c;
            Date day = last == null ? null : last.Contacted_On__c;
            if (r.Contact_Status__c == status && r.Contact_Status_On__c == day) continue;
            changed.add(new WCF_Reference__c(Id = r.Id, Contact_Status__c = status, Contact_Status_On__c = day));
        }
        update changed;
    }
}
