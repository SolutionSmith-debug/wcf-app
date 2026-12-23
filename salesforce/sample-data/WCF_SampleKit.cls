/**
 * WCF_SampleKit: what the made-up data set (WCF_SampleData) is built from. Sandbox only, never deployed to Production:
 * see README.md in this folder.
 *
 * Nobody here is real. Names are first names with trees and minerals, phone numbers are 555-01xx (kept for fiction),
 * streets are "Sample Street", organizations and events say "Sample", and email addresses end in sample.invalid, which
 * can never receive mail. Every person carries MARK and a key in Contact.Department, so the whole set can be found again.
 */
public without sharing class WCF_SampleKit {
    public class SampleException extends Exception {}

    public static final String MARK = 'WCF sample data';
    public static final String TZ = 'America/New_York';
    public static final Date TODAY = WCF_AppApi.todayEt();
    /** The Monday of this week: classes meet on Mondays. */
    public static final Date MONDAY = TODAY.addDays(-Math.mod(Date.newInstance(1900, 1, 1).daysBetween(TODAY), 7));

    /** Eight classes, oldest first: how many weeks ago each started and how many people joined. The last is running. */
    public static final List<Integer> CLASS_WEEKS = new List<Integer>{ 116, 101, 85, 67, 46, 23, 12, 3 };
    public static final List<Integer> CLASS_SIZE = new List<Integer>{ 12, 14, 13, 15, 14, 12, 13, 14 };
    public static final Integer CLASSES = 8;

    static final List<String> FIRST = 'Avery,Blake,Cameron,Dana,Drew,Elliot,Emerson,Finley,Gray,Harper,Hayden,Indigo,Jamie,Jordan,Jules,Kai,Kendall,Lane,Logan,Marlow,Morgan,Noel,Parker,Peyton,Quinn,Reese,Riley,River,Robin,Rory,Sage,Sam,Shiloh,Skyler,Spencer,Sydney,Taylor,Teagan,Tatum'.split(',');
    static final List<String> LAST = 'Alder,Birch,Cedar,Cypress,Elm,Fir,Hawthorn,Hazel,Hickory,Juniper,Larch,Laurel,Linden,Magnolia,Maple,Oakley,Olive,Palmetto,Pine,Poplar,Redwood,Rowan,Sequoia,Spruce,Sumac,Sycamore,Tamarack,Walnut,Willow,Yew,Agate,Amber,Basalt,Beryl,Cobalt,Copper,Coral,Flint,Garnet,Granite,Jasper,Marble,Mica,Nickel,Onyx,Opal,Pearl,Quartz,Sandstone,Shale,Silver,Slate,Topaz,Umber,Zircon'.split(',');

    /** City, state, ZIP and area code. The first 32 are in Florida, in every area of the volunteer map. */
    public static final List<String> PLACES = new List<String>{
        'Tampa|FL|33602|813', 'St. Petersburg|FL|33701|727', 'Orlando|FL|32801|407', 'Jacksonville|FL|32202|904', 'West Palm Beach|FL|33401|561',
        'Melbourne|FL|32901|321', 'Clearwater|FL|33755|727', 'Brandon|FL|33511|813', 'Pensacola|FL|32501|850', 'Panama City|FL|32401|850',
        'Tallahassee|FL|32301|850', 'St. Augustine|FL|32084|904', 'Orange Park|FL|32073|904', 'Daytona Beach|FL|32114|386', 'Palm Coast|FL|32137|386',
        'Gainesville|FL|32601|352', 'Ocala|FL|34471|352', 'Kissimmee|FL|34741|407', 'Sanford|FL|32771|407', 'Titusville|FL|32780|321',
        'Lakeland|FL|33801|863', 'Sebring|FL|33870|863', 'Stuart|FL|34994|772', 'Port St. Lucie|FL|34952|772', 'Sarasota|FL|34236|941',
        'Bradenton|FL|34205|941', 'Fort Myers|FL|33901|239', 'Naples|FL|34102|239', 'Boca Raton|FL|33432|561', 'Fort Lauderdale|FL|33301|954',
        'Miami|FL|33130|305', 'Key West|FL|33040|305',
        'Atlanta|GA|30303|404', 'Savannah|GA|31401|912', 'Charlotte|NC|28202|704', 'Fayetteville|NC|28301|910', 'Nashville|TN|37203|615',
        'San Antonio|TX|78205|210', 'Austin|TX|78701|512', 'Norfolk|VA|23510|757', 'Columbus|OH|43215|614', 'Denver|CO|80202|303',
        'San Diego|CA|92101|619', 'Phoenix|AZ|85004|602', 'Chicago|IL|60601|312'
    };
    public static final Integer FLORIDA = 32;

    // =========================== chance, the same every time ===========================

    /** The same key always gives the same numbers, so a step that runs twice makes the same people. */
    public class Rnd {
        Long s;
        public Rnd(String key) { s = Math.mod(Math.abs(Long.valueOf(String.valueOf(key.hashCode()))), 2147483000L) + 11; for (Integer i = 0; i < 3; i++) next(); }
        public Double next() { s = Math.mod(s * 48271L, 2147483647L); return s / 2147483647.0; }
        public Integer upTo(Integer n) { return Math.min(n - 1, Integer.valueOf(Math.floor(next() * n))); }
        public Integer between(Integer a, Integer b) { return a + upTo(b - a + 1); }
        public Boolean chance(Decimal p) { return next() < p.doubleValue(); }
        public String pick(List<String> xs) { return xs[upTo(xs.size())]; }
        public List<String> some(List<String> xs, Integer n) {
            List<String> left = xs.clone(), out = new List<String>();
            while (out.size() < n && !left.isEmpty()) out.add(left.remove(upTo(left.size())));
            return out;
        }
    }

    // =========================== people ===========================

    public static String mark(String key) { return MARK + ' ' + key; }
    public static String keyOf(Contact c) { return c.Department.removeStart(MARK + ' '); }

    /** A person with a name of their own (nameNo), a phone number and an address, and no email address yet. */
    public static Contact person(String key, Integer nameNo, Integer place) {
        List<String> p = PLACES[Math.mod(place, PLACES.size())].split('\\|');
        return new Contact(FirstName = FIRST[Math.mod(nameNo, FIRST.size())], LastName = LAST[Math.mod(nameNo * 7, LAST.size())], Department = mark(key),
            MobilePhone = '(' + p[3] + ') 555-01' + String.valueOf(Math.mod(nameNo, 100)).leftPad(2, '0'), npe01__PreferredPhone__c = 'Mobile',
            MailingStreet = (100 + nameNo) + ' Sample Street', MailingCity = p[0], MailingState = p[1], MailingPostalCode = p[2], MailingCountry = 'United States');
    }

    /** The people already made whose key starts like this, by key. */
    public static Map<String, Contact> who(String prefix) {
        String term = mark(prefix) + '%';
        Map<String, Contact> out = new Map<String, Contact>();
        for (Contact c : [SELECT Id, FirstName, LastName, Department, AccountId, Email, Interest_Date__c, Interest_Status__c FROM Contact WHERE Department LIKE :term ORDER BY Department])
            out.put(keyOf(c), c);
        return out;
    }

    public static String classKey(Integer c, Integer i) { return 'R' + c + '-' + String.valueOf(i).leftPad(2, '0'); }
    /** The last one or two of each class left it. */
    public static Boolean leftClass(Integer c, Integer i) { return i >= CLASS_SIZE[c - 1] - (Math.mod(c, 2) == 0 ? 2 : 1); }

    // =========================== classes ===========================

    public static Date classStart(Integer c) { return MONDAY.addDays(-7 * CLASS_WEEKS[c - 1]); }
    public static Date session(Integer c, Integer week) { return classStart(c).addDays(7 * (week - 1)); }
    public static Date classEnd(Integer c) { return session(c, 7); }
    public static Boolean running(Integer c) { return classEnd(c) > TODAY; }
    public static String className(Integer c) {
        Date d = classStart(c);
        return 'Sample Class ' + DateTime.newInstanceGmt(d.year(), d.month(), d.day(), 12, 0, 0).formatGmt('MMM yyyy');
    }
    public static Cohort__c cohort(Integer c) { return [SELECT Id, Name FROM Cohort__c WHERE Name = :className(c) LIMIT 1]; }

    /** The app's names for the seven weeks, as Salesforce spells them. */
    public static String weekLabel(Integer w) {
        for (Schema.PicklistEntry e : Attendance__c.Week__c.getDescribe().getPicklistValues()) if (e.getValue().startsWith('Week ' + w + ' ')) return e.getValue();
        throw new SampleException('No label for week ' + w);
    }

    // =========================== days, choices and saving ===========================

    /** A time on a day in Eastern time. */
    public static DateTime at(Date d, Integer hour, Integer minute) {
        DateTime g = DateTime.newInstanceGmt(d.year(), d.month(), d.day(), hour, minute, 0);
        return g.addSeconds(-TimeZone.getTimeZone(TZ).getOffset(g) / 1000);
    }
    public static String stamp(DateTime t) { return t.format('yyyy-MM-dd h:mm a z', TZ); }
    /** Never later than now. */
    public static DateTime past(DateTime t) { return t > System.now() ? System.now().addMinutes(-5) : t; }
    public static Date noLater(Date d) { return d > TODAY ? TODAY : d; }

    /** The active values of a choice list that start with one of these, so a value's exact spelling lives in Salesforce only. */
    public static List<String> values(Schema.SObjectField f) {
        List<String> out = new List<String>();
        for (Schema.PicklistEntry e : f.getDescribe().getPicklistValues()) if (e.isActive()) out.add(e.getValue());
        return out;
    }

    public static Id recordType(SObjectType o, String developerName) {
        return o.getDescribe().getRecordTypeInfosByDeveloperName().get(developerName).getRecordTypeId();
    }

    public static void ins(List<SObject> rows) {
        if (rows.isEmpty()) return;
        Database.DMLOptions o = new Database.DMLOptions();
        o.optAllOrNone = true;
        o.DuplicateRuleHeader.allowSave = true;
        o.EmailHeader.triggerAutoResponseEmail = false;
        o.EmailHeader.triggerUserEmail = false;
        o.EmailHeader.triggerOtherEmail = false;
        for (Database.SaveResult r : Database.insert(rows, o)) if (!r.isSuccess()) throw new SampleException(String.valueOf(r.getErrors()));
    }
    public static void upd(List<SObject> rows) {
        if (rows.isEmpty()) return;
        Database.DMLOptions o = new Database.DMLOptions();
        o.optAllOrNone = true;
        o.DuplicateRuleHeader.allowSave = true;
        for (Database.SaveResult r : Database.update(rows, o)) if (!r.isSuccess()) throw new SampleException(String.valueOf(r.getErrors()));
    }

    /** A follow-up record already worked on, with the log line that says when someone first tried. */
    public static WCF_Outreach__c followUp(String reason, String status, DateTime opened, Integer hoursToFirstTry, String details) {
        WCF_Outreach__c o = new WCF_Outreach__c(Reason__c = reason, Status__c = status, Opened_On__c = past(opened), Details__c = details);
        if (status == 'Pending Outreach') return o;
        DateTime tried = past(opened.addHours(hoursToFirstTry));
        String log = stamp(tried) + ' | Sample Staff | ' + (status == 'Unable to Reach' ? 'Unable to Reach: no answer' : 'Contacted: left a message');
        DateTime last = tried;
        if (status == 'Follow-up Complete') {
            last = past(tried.addHours(26));
            log = stamp(last) + ' | Sample Staff | Follow-up Complete\n' + log;
        }
        o.Log__c = log;
        o.Last_Update_On__c = last;
        o.Last_Update_By__c = 'Sample Staff';
        return o;
    }
}
