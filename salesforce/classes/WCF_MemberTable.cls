/**
 * WCF_MemberTable: a guest's own table at a WCF event, in the WCF web app, and the card others at that table may see
 * (Seth and A.J., Dec 23 2026: who you're sitting with, their photo and a few words).
 *
 *   GET  /services/apexrest/wcfmembertable/v1/tables?contact=<Contact Id>                   their tables at events from yesterday on
 *   GET  /services/apexrest/wcfmembertable/v1/photo?contact=<Id>&event=<Id>&photo=<File Id>  a photo from one of those tables
 *   POST /services/apexrest/wcfmembertable/v1/card   {"contact","event","headline","bio","share","photo"}
 *        Their own card in their own words, and whether the others at the table see it, with or without their photo.
 *
 * Nothing shows until staff turn "Guests see their table" on for the event. Then a guest sees their own table, seat and
 * card, and only the people at that same table who chose to share: first name and last initial, the line about them, their
 * bio, and their photo when they said so. Never how many others there are, or that someone chose not to share. Someone who
 * cancelled, a guest WCF has only a name for, and an event marked Private never show.
 *
 * Called only by the "WCF App Member Service" user (permission set WCF_Member_Service), so it runs without sharing on
 * purpose. The app sends the Contact Id of the signed-in person's own session and checks it again on every answer.
 * Contract mirrored in the app's worker/member-table.ts. The staff side is WCF_AppEventPlan.
 */
@RestResource(urlMapping='/wcfmembertable/v1/*')
global without sharing class WCF_MemberTable {
    static final String SHARE = 'Share', NO_SHARE = 'Keep private';

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            Id cid = WCF_MemberEvents.contactId(req.params.get('contact'));
            if (r == 'tables') {
                if (cid == null || req.params.size() != 1) { send(400, 'bad_request'); return; }
                List<Object> out = new List<Object>();
                for (WCF_Event_Guest__c g : mine(cid, null)) out.add(shape(g));
                WCF_MemberEvents.send(200, new Map<String, Object>{ 'contactId' => cid, 'tables' => out });
            } else if (r == 'photo') {
                Id eid = WCF_MemberEvents.campaignId(req.params.get('event'));
                String photo = req.params.get('photo');
                if (cid == null || eid == null || photo == null || req.params.size() != 3) { send(400, 'bad_request'); return; }
                // Only a photo that is on this person's own table right now.
                for (WCF_Event_Guest__c g : mine(cid, eid)) for (Id doc : photosOf(mates(g)).values())
                    if (String.valueOf(doc) == photo) { WCF_MemberPhoto.sendPicture(cid, doc); return; }
                send(404, 'not_found');
            } else send(404, 'not_found');
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberTable GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, 'server_error');
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            if (route(req.requestURI) != 'card' || !req.params.isEmpty()) { send(404, 'not_found'); return; }
            Map<String, Object> b;
            try { b = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody.toString()); } catch (Exception e) { b = null; }
            if (b == null || !new Set<String>{ 'contact', 'event', 'headline', 'bio', 'share', 'photo' }.containsAll(b.keySet())
                || !(b.get('share') instanceof Boolean) || !(b.get('photo') instanceof Boolean) || !textOk(b.get('headline'), 80) || !textOk(b.get('bio'), 600)) { send(400, 'bad_request'); return; }
            Id cid = WCF_MemberEvents.contactId((String) (b.get('contact') instanceof String ? b.get('contact') : null));
            Id eid = WCF_MemberEvents.campaignId((String) (b.get('event') instanceof String ? b.get('event') : null));
            if (cid == null || eid == null) { send(400, 'bad_request'); return; }
            List<WCF_Event_Guest__c> gs = mine(cid, eid);
            if (gs.isEmpty()) { send(404, 'not_found'); return; }
            WCF_Event_Guest__c g = new WCF_Event_Guest__c(Id = gs[0].Id, Headline__c = WCF_AppEventSignups.clean((String) b.get('headline'), 80), Bio__c = WCF_MemberEvents.text((String) b.get('bio'), 600));
            WCF_AppEventPlan.answer(g, (Boolean) b.get('share') ? SHARE : NO_SHARE, (Boolean) b.get('photo'), 'App');
            update g;
            WCF_MemberEvents.send(200, new Map<String, Object>{ 'contactId' => cid, 'table' => shape(mine(cid, eid)[0]) });
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberTable POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, 'server_error');
        }
    }

    /** This person's places at events whose tables staff have opened to guests. eid = just that event. */
    static List<WCF_Event_Guest__c> mine(Id cid, Id eid) {
        Date since = WCF_AppApi.todayEt().addDays(-1);
        List<WCF_Event_Guest__c> gs = Database.query('SELECT Id, Contact__c, Table__c, Table__r.Name, Seat__c, Headline__c, Bio__c, Sharing__c, Share_Photo__c, Event_Plan__r.Campaign__c, '
            + 'Event_Plan__r.Campaign__r.Name, Event_Plan__r.Campaign__r.App_Title__c, Event_Plan__r.Campaign__r.StartDate, Event_Plan__r.Campaign__r.App_Time__c, Event_Plan__r.Campaign__r.App_Place__c '
            + 'FROM WCF_Event_Guest__c WHERE Contact__c = :cid AND Event_Plan__r.Tables_Shown__c = true AND Table__c != null '
            + 'AND (Event_Plan__r.Campaign__r.App_Listing__c = null OR Event_Plan__r.Campaign__r.App_Listing__c != \'Private\') '
            + 'AND (Event_Plan__r.Campaign__r.StartDate >= :since OR Event_Plan__r.Campaign__r.EndDate >= :since) ' + (eid == null ? '' : 'AND Event_Plan__r.Campaign__c = :eid ')
            + 'ORDER BY Event_Plan__r.Campaign__r.StartDate, CreatedDate LIMIT 10');
        Set<Id> events = new Set<Id>();
        for (WCF_Event_Guest__c g : gs) events.add(g.Event_Plan__r.Campaign__c);
        Set<Id> off = new Set<Id>();
        for (CampaignMember m : [SELECT CampaignId FROM CampaignMember WHERE ContactId = :cid AND CampaignId IN :events AND Status = :WCF_MemberEvents.CANCELED]) off.add(m.CampaignId);
        List<WCF_Event_Guest__c> out = new List<WCF_Event_Guest__c>();
        for (WCF_Event_Guest__c g : gs) if (!off.contains(g.Event_Plan__r.Campaign__c)) out.add(g);
        return out;
    }

    /** The others at their table who said yes to showing their card, and haven't cancelled. */
    static List<WCF_Event_Guest__c> mates(WCF_Event_Guest__c g) {
        List<WCF_Event_Guest__c> all = [SELECT Contact__c, Contact__r.FirstName, Contact__r.LastName, Headline__c, Bio__c, Share_Photo__c FROM WCF_Event_Guest__c
            WHERE Table__c = :g.Table__c AND Sharing__c = :SHARE AND Contact__c != null AND Contact__c != :g.Contact__c ORDER BY Seat__c NULLS LAST, CreatedDate LIMIT 100];
        Set<Id> who = new Set<Id>(), off = new Set<Id>();
        for (WCF_Event_Guest__c x : all) who.add(x.Contact__c);
        for (CampaignMember m : [SELECT ContactId FROM CampaignMember WHERE CampaignId = :g.Event_Plan__r.Campaign__c AND ContactId IN :who AND Status = :WCF_MemberEvents.CANCELED]) off.add(m.ContactId);
        List<WCF_Event_Guest__c> out = new List<WCF_Event_Guest__c>();
        for (WCF_Event_Guest__c x : all) if (!off.contains(x.Contact__c)) out.add(x);
        return out;
    }
    /** person -> their photo File, only for those who said the photo may show. */
    static Map<Id, Id> photosOf(List<WCF_Event_Guest__c> people) {
        Set<Id> who = new Set<Id>();
        for (WCF_Event_Guest__c x : people) if (x.Share_Photo__c) who.add(x.Contact__c);
        return WCF_MemberPhoto.photosFor(who);
    }

    static Map<String, Object> shape(WCF_Event_Guest__c g) {
        Campaign c = g.Event_Plan__r.Campaign__r;
        List<WCF_Event_Guest__c> others = mates(g);
        Map<Id, Id> photos = photosOf(others);
        List<Object> people = new List<Object>();
        for (WCF_Event_Guest__c x : others) people.add(new Map<String, Object>{ 'name' => shortName(x.Contact__r), 'headline' => x.Headline__c, 'bio' => x.Bio__c, 'photo' => photos.get(x.Contact__c) });
        return new Map<String, Object>{
            'event' => g.Event_Plan__r.Campaign__c, 'name' => WCF_MemberEvents.nameOf(c), 'start' => WCF_MemberEvents.day(c.StartDate), 'time' => c.App_Time__c, 'place' => c.App_Place__c,
            'table' => g.Table__r.Name, 'seat' => g.Seat__c, 'headline' => g.Headline__c, 'bio' => g.Bio__c, 'sharing' => g.Sharing__c == SHARE ? 'share' : g.Sharing__c == NO_SHARE ? 'private' : 'asked',
            'sharePhoto' => g.Share_Photo__c, 'people' => people
        };
    }
    /** "Ava R.", as everywhere members see each other. */
    static String shortName(Contact c) {
        String last = String.isBlank(c.LastName) ? '' : ' ' + c.LastName.trim().left(1).toUpperCase() + '.';
        return String.isBlank(c.FirstName) ? 'Guest' : c.FirstName.trim() + last;
    }
    static Boolean textOk(Object o, Integer max) { return o == null || (o instanceof String && ((String) o).length() <= max); }
    static String route(String uri) { return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfmembertable/v1/').removeEnd('/').toLowerCase(); }
    static void send(Integer status, String code) { WCF_MemberEvents.send(status, new Map<String, Object>{ 'error' => code }); }
}
