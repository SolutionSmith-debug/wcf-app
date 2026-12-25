/**
 * One press of a Save button is one record, however many times the app has to ask.
 *
 * When Salesforce saves something but the answer is lost on the way back, the person is told it didn't save and presses again. The
 * app sends the same random key with both, and the class that saves looks for a record with that key first. Not a REST class.
 */
public without sharing class WCF_SaveOnce {
    /** The key as it is kept: it starts with whose it is, so nobody can meet someone else's record with it. Null without a proper key: the save goes on as before. */
    public static String key(Object raw, Id owner) {
        return owner != null && raw instanceof String && Pattern.matches('[A-Za-z0-9-]{16,40}', (String) raw) ? owner + ':' + (String) raw : null;
    }

    /** With a key, one save at a time for one person, so two that arrive together can't both find nothing. */
    public static void hold(String key, Id person) {
        if (key == null) return;
        List<Contact> held = [SELECT Id FROM Contact WHERE Id = :person FOR UPDATE];
    }

    /** True when this press is already on the follow-up. Otherwise the key is put on "keep", for the caller to save with what it writes. */
    public static Boolean seen(String key, WCF_Outreach__c now, WCF_Outreach__c keep) {
        if (key == null) return false;
        if (key.equals(now.Last_Try_Key__c)) return true;
        keep.Last_Try_Key__c = key;
        return false;
    }
}
