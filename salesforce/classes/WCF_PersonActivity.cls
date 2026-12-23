/**
 * WCF_PersonActivity: the community side of one person's timeline (WCF_AppTools.timeline): events they signed up for,
 * volunteer hours, and gifts. Read AS THE SIGNED-IN STAFF USER (USER_MODE), so staff without that part of Salesforce
 * don't get it. Each method adds its own lines; the timeline names what a person can't read, except gifts: those are for
 * holders of WCF_Development only, and everyone else is not told there is anything to see.
 *
 * What counts as a gift is WCF_Giving's to say, never this class's.
 */
public with sharing class WCF_PersonActivity {
    static final Integer MAX_ROWS = 100;
    /** Campaigns that are events people go to. Mailing lists and fundraising campaigns are not. */
    static final Set<String> EVENT_TYPES = new Set<String>{ 'Volunteers_Campaign', 'Event' };

    /** Events they signed up for: the day they signed up, and the event itself while it is still to come. */
    public static void events(Id cid, List<WCF_AppTools.Entry> out) {
        Date today = WCF_AppApi.todayEt();
        for (CampaignMember m : [SELECT CreatedDate, Status, Campaign.Name, Campaign.StartDate FROM CampaignMember
                WHERE ContactId = :cid AND Campaign.RecordType.DeveloperName IN :EVENT_TYPES WITH USER_MODE ORDER BY CreatedDate DESC LIMIT :MAX_ROWS]) {
            String name = m.Campaign == null || m.Campaign.Name == null ? 'an event' : m.Campaign.Name;
            Boolean canceled = m.Status == WCF_AppEvents.CANCELED;
            out.add(new WCF_AppTools.Entry(WCF_AppTools.atTime(m.CreatedDate), 'volunteer', 'Signed up for ' + name, canceled ? 'Canceled' : null, null));
            if (canceled || m.Campaign == null || m.Campaign.StartDate == null || m.Campaign.StartDate < today) continue;
            WCF_AppTools.Entry e = new WCF_AppTools.Entry(WCF_AppTools.atDay(m.Campaign.StartDate), 'volunteer', name, 'Signed up', null);
            e.upcoming = true;
            out.add(e);
        }
    }

    /** Volunteer hours: each time they came, with the hours once they are in. */
    public static void hours(Id cid, List<WCF_AppTools.Entry> out, List<Object> current) {
        Decimal total = 0;
        for (GW_Volunteers__Volunteer_Hours__c h : [SELECT GW_Volunteers__Start_Date__c, GW_Volunteers__Hours_Worked__c, Checked_In_At__c,
                GW_Volunteers__Volunteer_Job__r.Name, GW_Volunteers__Volunteer_Job__r.GW_Volunteers__Campaign__r.Name FROM GW_Volunteers__Volunteer_Hours__c
                WHERE GW_Volunteers__Contact__c = :cid AND (GW_Volunteers__Status__c = :WCF_AppEvents.DONE OR Checked_In_At__c != null)
                WITH USER_MODE ORDER BY GW_Volunteers__Start_Date__c DESC NULLS LAST LIMIT 500]) {
            Decimal n = h.GW_Volunteers__Hours_Worked__c;
            if (n != null) total += n;
            String at = h.Checked_In_At__c != null ? WCF_AppTools.atTime(h.Checked_In_At__c) : WCF_AppTools.atDay(h.GW_Volunteers__Start_Date__c);
            SObject job = h.GW_Volunteers__Volunteer_Job__r, campaign = job == null ? null : job.getSObject('GW_Volunteers__Campaign__r');
            out.add(new WCF_AppTools.Entry(at, 'volunteer', n == null ? 'Came to volunteer' : 'Volunteered ' + hoursText(n),
                campaign != null ? (String) campaign.get('Name') : job != null ? (String) job.get('Name') : null, null));
        }
        if (total > 0) current.add(new Map<String, Object>{ 'label' => 'Volunteered', 'value' => hoursText(total) + ' in all' });
    }

    /** What they gave, as WCF_Giving sorts it. Nothing at all without WCF_Development. */
    public static void gifts(Id cid, List<WCF_AppTools.Entry> out, List<Object> current) {
        if (!WCF_AppDevelopment.allowed()) return;
        Decimal total = 0;
        Integer n = 0;
        for (WCF_Giving.Line l : WCF_Giving.ofDonor(cid, AccessLevel.USER_MODE)) {
            if (l.problem != null) continue;   // nothing came in, or it was given back
            String title, detail = l.campaign;
            if (l.inKind) {
                title = l.what == WCF_Giving.GIFT ? 'Gave goods or services' : 'Goods or services, not sorted yet';
                detail = l.description;
            } else if (l.counts()) {
                title = l.what == WCF_Giving.PART ? 'Gave ' + money(l.giftPart()) + ' of a ' + money(l.amount) + ' payment' : (l.recurring ? 'Recurring gift of ' : 'Gave ') + money(l.amount);
                total += l.giftPart();
                n++;
            } else {
                title = 'Paid ' + money(l.amount) + (l.what == WCF_Giving.NOT_GIFT ? ', not a gift' : ', not sorted yet');
            }
            out.add(new WCF_AppTools.Entry(WCF_AppTools.atDay(l.receivedOn), 'gift', title, detail, null));
        }
        if (n > 0) current.add(new Map<String, Object>{ 'label' => 'Given', 'value' => money(total) + ' in ' + n + (n == 1 ? ' gift' : ' gifts') });
    }

    static String hoursText(Decimal n) { return n.stripTrailingZeros().toPlainString() + (n == 1 ? ' hour' : ' hours'); }
    static String money(Decimal n) { return '$' + (n == n.setScale(0) ? n.setScale(0).format() : n.setScale(2).format()); }
}
