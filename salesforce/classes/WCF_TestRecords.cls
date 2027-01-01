/**
 * WCF_TestRecords: which records are made up, so that no count WCF shows a funder or the public has one in it (Seth, Jan 1 2027: yes to "Leave test
 * records out of the website's public results page?"). Made-up people, classes and dogs have ZZTEST somewhere in their name. The dogs lent to testers
 * are called test-1, test-2 and so on, and a tester may have renamed theirs in the app: the earlier names on the dog still say so.
 * Every count of people served, check-in results or dogs placed asks here, so they agree. Only names are looked at and nothing is read or saved.
 */
public with sharing class WCF_TestRecords {
    static final Pattern LENT = Pattern.compile('(?i)^(\\d{4}-\\d{2}-\\d{2} )?test-\\d+$');

    /** A made-up person or class. */
    public static Boolean named(String name) { return name != null && name.toUpperCase().contains('ZZTEST'); }

    /** A made-up dog, by its name now or by one it had before (Earlier_Names__c: a line for each, the day and then the name). */
    public static Boolean dog(Dog__c d) {
        if (d == null) return false;
        if (named(d.Name) || named(d.Earlier_Names__c)) return true;
        for (String line : ((d.Name == null ? '' : d.Name) + '\n' + (d.Earlier_Names__c == null ? '' : d.Earlier_Names__c)).split('\n'))
            if (LENT.matcher(line.trim()).matches()) return true;
        return false;
    }
}
