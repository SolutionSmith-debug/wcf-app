/**
 * WCF_DonorPages: the rules behind the two donor pages of the WCF web app, shared by the staff side (WCF_AppDonorPages)
 * and the donor side (WCF_MemberDonorPages). Seth, Dec 23 2026: "a display that shows where the funds go and how we use
 * them, and also allow donors to sponsor specific dogs or events or things".
 *
 * Where the money goes: WCF_Fund_Report__c and its lines. Donors only ever get Published ones.
 *
 * Sponsorships: WCF_Sponsor_Listing__c. The record name (SP-0001) is the code a gift carries. What decides whether a
 * listing can still be sponsored is here, in stopped(), and is checked every time anyone looks:
 *  - a dog: only while it is in WCF's care and nobody is matched with it. Once it has a recipient or an open placement,
 *    a gift for that dog would be a gift for that person, which is not deductible and not something donors should be able
 *    to see. Donors are never told which of these it was.
 *  - an event: only while its campaign is one the app may show (WCF_MemberEvents.upcoming) and hasn't ended.
 *  - anything: not past its last day, and not past its goal.
 *
 * What was given = website donations with the listing's code that Stripe charged, less refunds, less the processing fee
 * the donor added (it goes to the card company, not to the dog), plus the checks and cash staff typed in. Later charges
 * of a monthly gift carry no code of their own, so they are found through the subscription of the first one.
 *
 * Runs in system mode on purpose: both callers check who is asking first, and neither role gets the records themselves.
 * Nothing here ever returns a donor's name, a recipient, a handler, a placement or a campaign's members.
 */
public without sharing class WCF_DonorPages {
    public static final String DRAFT = 'Draft', PUBLISHED = 'Published', OPEN = 'Open', CLOSED = 'Closed';
    public static final String DOG = 'Dog', PROGRAM = 'Program', EVENT = 'Event', ITEM = 'Item';
    public static final List<String> PARTS = new List<String>{ 'Programs', 'Administration', 'Fundraising' };
    /** Money that is in: charged, and at most partly given back. */
    static final Set<String> IN_HAND = new Set<String>{ 'Processed', 'Partly refunded' };
    /** A dog WCF is raising or training. Every other status means it has left or gone home with someone. */
    static final Set<String> IN_CARE = new Set<String>{ 'Intake', 'In Kennel', 'In Training' };
    static final Set<String> MATCHED = new Set<String>{ 'Pending', 'Active' };
    public static final String PHOTO_TITLE = 'Sponsor photo (WCF app)';
    public static final Integer PHOTO_MAX = 1000000;
    static final Integer MAX_ROWS = 200;

    /** What came in for one listing. */
    public class Given {
        /** Toward the goal: refunds and added processing fees taken off. */
        public Decimal toward = 0;
        /** One donor's own gifts, as charged, refunds taken off. Only filled for the donor asked about. */
        public Decimal mine = 0;
        /** Any gift at all, refunded ones included: from then on, what donors were told can't change. */
        public Boolean touched = false;
    }

    // ── where the money goes ──────────────────────────────────────────────────

    public static List<WCF_Fund_Report__c> reports(Boolean onlyPublished) {
        List<String> states = onlyPublished ? new List<String>{ PUBLISHED } : new List<String>{ DRAFT, PUBLISHED };
        return [SELECT Id, Name, Period__c, Starts_On__c, Ends_On__c, Programs__c, Administration__c, Fundraising__c, Programs_Text__c,
            Administration_Text__c, Fundraising_Text__c, Source__c, Source_Link__c, Status__c, Approval__c, Published_At__c, Published_By__r.Name,
            (SELECT Group__c, Label__c, Amount__c FROM Lines__r ORDER BY Order__c ASC, Name ASC)
            FROM WCF_Fund_Report__c WHERE Status__c IN :states ORDER BY Ends_On__c DESC NULLS LAST, CreatedDate DESC LIMIT 50];
    }

    /** What anyone may read of a report. The staff side adds the rest. */
    public static Map<String, Object> reportView(WCF_Fund_Report__c r) {
        List<Object> groups = new List<Object>();
        for (String p : PARTS) {
            List<Object> lines = new List<Object>();
            for (WCF_Fund_Line__c l : r.Lines__r) if (l.Group__c == p) lines.add(new Map<String, Object>{ 'label' => l.Label__c, 'amount' => l.Amount__c });
            groups.add(new Map<String, Object>{ 'part' => p, 'amount' => r.get(p + '__c'), 'text' => r.get(p + '_Text__c'), 'lines' => lines });
        }
        return new Map<String, Object>{ 'period' => r.Period__c, 'starts' => day(r.Starts_On__c), 'ends' => day(r.Ends_On__c),
            'source' => r.Source__c, 'link' => r.Source_Link__c, 'parts' => groups };
    }

    // ── sponsorships ──────────────────────────────────────────────────────────

    public static List<WCF_Sponsor_Listing__c> listings(Set<String> states) {
        return [SELECT Id, Name, Kind__c, Title__c, Story__c, Purpose__c, Fallback__c, Goal__c, Other_Gifts__c, Ends_On__c, News__c, News_On__c,
            Status__c, Opened_At__c, Opened_By__r.Name, Dog__c, Dog__r.Name, Dog__r.Status__c, Dog__r.Sex__c, Dog__r.Breed__c, Dog__r.Date_of_Birth__c,
            Dog__r.Recipient__c, Campaign__c, Campaign__r.Name, Campaign__r.StartDate, Campaign__r.EndDate
            FROM WCF_Sponsor_Listing__c WHERE Status__c IN :states ORDER BY CreatedDate DESC LIMIT :MAX_ROWS];
    }

    /** What was given for each listing, by its code. donor: whose own gifts to add up, or null. */
    public static Map<String, Given> given(List<WCF_Sponsor_Listing__c> ls, Id donor) {
        Map<String, Given> out = new Map<String, Given>();
        for (WCF_Sponsor_Listing__c l : ls) {
            Given g = new Given();
            g.toward = zero(l.Other_Gifts__c);
            g.touched = g.toward > 0;
            out.put(l.Name, g);
        }
        if (out.isEmpty()) return out;
        Set<String> codes = out.keySet();
        Map<String, String> bySubscription = new Map<String, String>();
        for (WCF_Donation__c d : [SELECT Sponsor_Code__c, Status__c, Amount__c, Refunded_Amount__c, Covered_Processing_Fee__c, Contact__c, Stripe_Subscription_ID__c
                FROM WCF_Donation__c WHERE Sponsor_Code__c IN :codes]) {
            String code = d.Sponsor_Code__c.toUpperCase();
            if (d.Stripe_Subscription_ID__c != null) bySubscription.put(d.Stripe_Subscription_ID__c, code);
            add(out.get(code), d, donor);
        }
        if (!bySubscription.isEmpty()) {
            Set<String> subs = bySubscription.keySet();
            for (WCF_Donation__c d : [SELECT Status__c, Amount__c, Refunded_Amount__c, Covered_Processing_Fee__c, Contact__c, Stripe_Subscription_ID__c
                    FROM WCF_Donation__c WHERE Stripe_Subscription_ID__c IN :subs AND Sponsor_Code__c = null])
                add(out.get(bySubscription.get(d.Stripe_Subscription_ID__c)), d, donor);
        }
        return out;
    }
    static void add(Given g, WCF_Donation__c d, Id donor) {
        if (g == null) return;
        // A form that was sent but never paid is not a gift, and nobody was promised anything for it.
        if (d.Status__c == 'Refunded' || d.Status__c == 'Disputed') g.touched = true;
        if (!IN_HAND.contains(d.Status__c)) return;
        g.touched = true;
        Decimal kept = Math.max(0, zero(d.Amount__c) - zero(d.Refunded_Amount__c));
        g.toward += Math.max(0, kept - zero(d.Covered_Processing_Fee__c));
        if (donor != null && d.Contact__c == donor) g.mine += kept;
    }

    /** Dogs someone is matched with, of these. */
    static Set<Id> matchedDogs(Set<Id> dogs) {
        Set<Id> out = new Set<Id>();
        if (dogs.isEmpty()) return out;
        for (Placement__c p : [SELECT Dog__c FROM Placement__c WHERE Dog__c IN :dogs AND Placement_Status__c IN :MATCHED LIMIT 5000]) out.add(p.Dog__c);
        return out;
    }

    /**
     * Why each listing can't be sponsored right now, by listing Id. One that can is left out. Staff read the reason;
     * donors only learn that it isn't open.
     */
    public static Map<Id, String> stopped(List<WCF_Sponsor_Listing__c> ls, Map<String, Given> got) {
        Date today = WCF_AppApi.todayEt();
        Set<Id> dogs = new Set<Id>(), events = new Set<Id>();
        for (WCF_Sponsor_Listing__c l : ls) {
            if (l.Dog__c != null) dogs.add(l.Dog__c);
            if (l.Campaign__c != null) events.add(l.Campaign__c);
        }
        Set<Id> taken = matchedDogs(dogs);
        // The app's own rule for the events it may show, so one kept private there can never be offered here.
        Set<Id> showing = new Set<Id>();
        if (!events.isEmpty()) showing.addAll(new Map<Id, Campaign>(WCF_MemberEvents.upcoming(null)).keySet());
        Integer asked = 0;
        for (Id e : events) if (!showing.contains(e) && asked++ < 20 && !WCF_MemberEvents.upcoming(e).isEmpty()) showing.add(e);
        Map<Id, String> out = new Map<Id, String>();
        for (WCF_Sponsor_Listing__c l : ls) {
            Given g = got.get(l.Name);
            String why;
            if (l.Kind__c == DOG && l.Dog__c == null) why = 'no_dog';
            else if (l.Kind__c == DOG && (l.Dog__r.Recipient__c != null || taken.contains(l.Dog__c))) why = 'dog_matched';
            else if (l.Kind__c == DOG && !IN_CARE.contains(l.Dog__r.Status__c)) why = 'dog_left';
            else if (l.Kind__c == EVENT && l.Campaign__c != null && !showing.contains(l.Campaign__c)) why = 'event_off';
            else if (l.Ends_On__c != null && l.Ends_On__c < today) why = 'ended';
            else if (l.Goal__c != null && g != null && g.toward >= l.Goal__c) why = 'funded';
            if (why != null) out.put(l.Id, why);
        }
        return out;
    }

    /** What a donor may read of a listing. Never the dog's record, the campaign, or why something stopped. */
    public static Map<String, Object> listingView(WCF_Sponsor_Listing__c l, Given g, Boolean photo) {
        Map<String, Object> d;
        // "Unknown" and "Other" say nothing. The age comes from the birth month the app works out.
        if (l.Kind__c == DOG && l.Dog__c != null) d = new Map<String, Object>{ 'sex' => l.Dog__r.Sex__c, 'breed' => l.Dog__r.Breed__c,
            'born' => l.Dog__r.Date_of_Birth__c == null ? null : l.Dog__r.Date_of_Birth__c.format('yyyy-MM-dd', 'America/New_York'),
            'stage' => IN_CARE.contains(l.Dog__r.Status__c) ? l.Dog__r.Status__c : null };
        return new Map<String, Object>{ 'code' => l.Name, 'kind' => l.Kind__c, 'title' => l.Title__c, 'story' => l.Story__c, 'purpose' => l.Purpose__c,
            'fallback' => l.Fallback__c, 'goal' => l.Goal__c, 'raised' => g.toward, 'ends' => day(l.Ends_On__c), 'news' => l.News__c, 'newsOn' => day(l.News_On__c),
            'photo' => photo, 'dog' => d,
            'event' => l.Kind__c == EVENT && l.Campaign__c != null ? new Map<String, Object>{ 'start' => day(l.Campaign__r.StartDate), 'end' => day(l.Campaign__r.EndDate) } : null };
    }

    /** Dogs that could be listed now: in WCF's care, nobody matched. */
    public static List<Dog__c> freeDogs() {
        List<Dog__c> found = [SELECT Id, Name, Status__c, Sex__c, Breed__c FROM Dog__c WHERE Status__c IN :IN_CARE AND Recipient__c = null
            AND (NOT Name LIKE 'ZZTEST%') ORDER BY Name ASC LIMIT :MAX_ROWS];
        Set<Id> taken = matchedDogs(new Map<Id, Dog__c>(found).keySet());
        List<Dog__c> out = new List<Dog__c>();
        for (Dog__c d : found) if (!taken.contains(d.Id)) out.add(d);
        return out;
    }

    /** The public title of a sponsor code, for a donor's gift history. Null when the code isn't one. */
    public static Map<String, String> titles(Set<String> codes) {
        Map<String, String> out = new Map<String, String>();
        for (WCF_Sponsor_Listing__c l : [SELECT Name, Title__c FROM WCF_Sponsor_Listing__c WHERE Name IN :codes]) out.put(l.Name, l.Title__c);
        return out;
    }

    // ── a donor's own monthly gifts ───────────────────────────────────────────

    /** A monthly gift charged within this many days still counts as running. Longer, and a charge was missed or it stopped. */
    static final Integer STILL_RUNNING = 45;

    /** The monthly gifts this person has running, and the listing each was given for. Never anyone else's. */
    public static List<Object> monthly(Id donor) {
        Map<String, List<WCF_Donation__c>> bySub = new Map<String, List<WCF_Donation__c>>();
        for (WCF_Donation__c d : [SELECT Sponsor_Code__c, Status__c, Amount__c, Refunded_Amount__c, Processed_On__c, Stripe_Subscription_ID__c, Recurring_Donation__r.npsp__Status__c
                FROM WCF_Donation__c WHERE Contact__c = :donor AND Stripe_Subscription_ID__c != null AND Processed_On__c != null ORDER BY Processed_On__c DESC LIMIT 500]) {
            if (!bySub.containsKey(d.Stripe_Subscription_ID__c)) bySub.put(d.Stripe_Subscription_ID__c, new List<WCF_Donation__c>());
            bySub.get(d.Stripe_Subscription_ID__c).add(d);
        }
        String cutoff = day(WCF_AppApi.todayEt().addDays(-STILL_RUNNING));
        List<Object> out = new List<Object>();
        for (List<WCF_Donation__c> ds : bySub.values()) {
            String code, state;
            Decimal kept = 0;
            WCF_Donation__c newest, oldest;
            for (WCF_Donation__c d : ds) {
                // The code is on the first charge only, and counts even if that charge was given back.
                if (d.Sponsor_Code__c != null) code = d.Sponsor_Code__c.toUpperCase();
                if (state == null) state = d.Recurring_Donation__r?.npsp__Status__c;
                if (!IN_HAND.contains(d.Status__c)) continue;
                if (newest == null) newest = d;
                oldest = d;
                kept += Math.max(0, zero(d.Amount__c) - zero(d.Refunded_Amount__c));
            }
            if (newest == null || (state != null && state != 'Active') || dayEt(newest.Processed_On__c) < cutoff) continue;
            out.add(new Map<String, Object>{ 'amount' => newest.Amount__c, 'since' => dayEt(oldest.Processed_On__c), 'last' => dayEt(newest.Processed_On__c), 'given' => kept, 'code' => code });
        }
        return out;
    }

    // ── photos and videos of what the gifts pay for ───────────────────────────

    /** The most one listing holds. Mirrored in the app's src/lib/donor-pages.ts. */
    public static final Map<String, Integer> MEDIA_MAX = new Map<String, Integer>{ 'Photo' => 24, 'Video' => 4 };

    /** Each listing's photos and videos, newest first. withPlace: also say where a video is kept, for the app's server only. */
    public static Map<Id, List<Object>> media(Set<Id> listings, Boolean withPlace) {
        Map<Id, List<Object>> out = new Map<Id, List<Object>>();
        for (Id l : listings) out.put(l, new List<Object>());
        for (WCF_Sponsor_Media__c m : [SELECT Id, Listing__c, Kind__c, Caption__c, Storage_Key__c, File_Type__c, CreatedDate FROM WCF_Sponsor_Media__c
                WHERE Listing__c IN :listings ORDER BY CreatedDate DESC, Name DESC LIMIT 6000]) {
            Map<String, Object> v = new Map<String, Object>{ 'id' => m.Id, 'kind' => m.Kind__c.toLowerCase(), 'caption' => m.Caption__c, 'on' => dayEt(m.CreatedDate) };
            if (withPlace && m.Kind__c == 'Video') v.putAll(new Map<String, Object>{ 'key' => m.Storage_Key__c, 'type' => m.File_Type__c });
            out.get(m.Listing__c).add(v);
        }
        return out;
    }

    // ── a picture: one JPEG File on a listing, or on a photo or video of it ─────────────────────────

    /** Each listing's current photo File. Listings without one are left out. */
    public static Map<Id, Id> photos(Set<Id> listings) {
        Map<Id, Id> out = new Map<Id, Id>();
        if (listings.isEmpty()) return out;
        Map<Id, DateTime> newest = new Map<Id, DateTime>();
        for (ContentDocumentLink l : [SELECT LinkedEntityId, ContentDocumentId, ContentDocument.Title, ContentDocument.CreatedDate
                FROM ContentDocumentLink WHERE LinkedEntityId IN :listings]) {
            if (l.ContentDocument.Title != PHOTO_TITLE) continue;
            if (newest.containsKey(l.LinkedEntityId) && newest.get(l.LinkedEntityId) >= l.ContentDocument.CreatedDate) continue;
            newest.put(l.LinkedEntityId, l.ContentDocument.CreatedDate);
            out.put(l.LinkedEntityId, l.ContentDocumentId);
        }
        return out;
    }

    /** The picture, or null when there is none the app can show. */
    public static Blob photo(Id listing) {
        Id doc = photos(new Set<Id>{ listing }).get(listing);
        if (doc == null) return null;
        List<ContentVersion> vs = [SELECT Id, ContentSize, FileType FROM ContentVersion WHERE ContentDocumentId = :doc AND IsLatest = true LIMIT 1];
        if (vs.isEmpty() || vs[0].ContentSize == null || vs[0].ContentSize > PHOTO_MAX || (vs[0].FileType != 'JPG' && vs[0].FileType != 'JPEG')) return null;
        return [SELECT VersionData FROM ContentVersion WHERE Id = :vs[0].Id].VersionData;
    }

    public static void savePhoto(Id listing, Blob jpeg) {
        dropPhoto(listing);
        ContentVersion v = new ContentVersion(Title = PHOTO_TITLE, PathOnClient = 'sponsor-photo.jpg', VersionData = jpeg,
            Description = 'Shown to donors in the WCF app. Delete it to take it off the app.');
        insert v;
        insert new ContentDocumentLink(ContentDocumentId = [SELECT ContentDocumentId FROM ContentVersion WHERE Id = :v.Id].ContentDocumentId, LinkedEntityId = listing, ShareType = 'I');
    }

    public static void dropPhoto(Id listing) {
        Set<Id> ids = new Set<Id>();
        for (ContentDocumentLink l : [SELECT ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId = :listing AND ContentDocument.Title = :PHOTO_TITLE]) ids.add(l.ContentDocumentId);
        if (!ids.isEmpty()) delete [SELECT Id FROM ContentDocument WHERE Id IN :ids];
    }

    // ── helpers ───────────────────────────────────────────────────────────────

    static Decimal zero(Decimal d) { return d == null ? 0 : d; }
    static String dayEt(DateTime d) { return d.format('yyyy-MM-dd', 'America/New_York'); }
    public static String day(Date d) { return d == null ? null : String.valueOf(d); }
}
