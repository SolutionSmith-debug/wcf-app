/**
 * WCF_AppPromote: the staff side of the events the WCF web app shows to volunteers, donors and program members (Seth,
 * Dec 23 2026: "This will allow us to promote different events on the app"). The app's "App events" page. Always as the
 * signed-in staff member ("with sharing", USER_MODE). Needs the custom permission WCF_Website_Events (the same people who
 * post events on the website); making a campaign also needs Campaign create access and the user's Marketing User box.
 *
 *   GET  /services/apexrest/wcfpromote/v1/events            may this user manage them, and every upcoming event
 *   POST /services/apexrest/wcfpromote/v1/event             a new event, or changes to one:
 *        {"id":null|"<Campaign Id>","kind":"volunteer|event|fundraiser","title","date","endDate","time","place",
 *         "address","cost","who","bring","know","details","link","button","image","listing":"Show|Featured|Hidden"}
 *
 * The list is every active Campaign of the three kinds that hasn't ended, in the app or not, except one marked Private
 * (App_Listing__c), such as an invite-only event: it is never listed and can't be changed here. Changing an event
 * changes its dates and App_ fields (a one-line field or "know" that isn't sent stays as it is); its name and Description in Salesforce stay as they are, because reports and
 * the website's sign-up form use them. What people see is decided by WCF_MemberEvents.
 *
 * Sign-ups are a count here. The names are on the campaign in Salesforce.
 * Contract mirrored in the app's worker/app-events.ts.
 */
@RestResource(urlMapping='/wcfpromote/v1/*')
global with sharing class WCF_AppPromote {
    static final Set<String> LISTINGS = new Set<String>{ 'Show', 'Featured', 'Hidden' };
    static final Set<String> BUTTONS = new Set<String>{ 'Get tickets', 'Register', 'Donate', 'Learn more' };
    static final Set<String> FIELDS = new Set<String>{ 'id', 'kind', 'title', 'date', 'endDate', 'time', 'place', 'address', 'cost', 'who', 'bring', 'know',
        'details', 'link', 'button', 'image', 'listing' };
    /** One line of text: where it's kept, and how long it can be. */
    class Line {
        final Schema.SObjectField field;
        final Integer max;
        Line(Schema.SObjectField field, Integer max) { this.field = field; this.max = max; }
    }
    static final Map<String, Line> ONE_LINE = new Map<String, Line>{
        'time' => new Line(Campaign.App_Time__c, 60), 'place' => new Line(Campaign.App_Place__c, 120), 'address' => new Line(Campaign.App_Address__c, 160),
        'cost' => new Line(Campaign.App_Cost__c, 60), 'who' => new Line(Campaign.App_Who__c, 120), 'bring' => new Line(Campaign.App_Bring__c, 255) };
    static final String PRIVATE_EVENT = 'Private';
    static final Integer MAX_EVENTS = 100;
    static final String QUERY = 'SELECT Id, Name, StartDate, EndDate, Description, RecordType.DeveloperName, App_Listing__c, App_Title__c, App_Time__c, '
        + 'App_Place__c, App_Address__c, App_Cost__c, App_Who__c, App_Bring__c, App_Know__c, App_Details__c, App_Link__c, '
        + 'App_Button__c, App_Image__c FROM Campaign WHERE RecordType.DeveloperName IN :types '
        + 'AND IsActive = true AND (App_Listing__c = null OR App_Listing__c != :PRIVATE_EVENT) ';

    public static Boolean canManage() { return FeatureManagement.checkPermission(WCF_AppSiteEvents.PERM); }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (route(req.requestURI) != 'events' || !req.params.isEmpty()) { send(404, err('not_found')); return; }
            Boolean may = canManage();
            send(200, new Map<String, Object>{ 'canManage' => may, 'events' => may ? events() : new List<Object>() });
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppPromote GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            if (route(req.requestURI) != 'event' || !req.params.isEmpty()) { send(404, err('not_found')); return; }
            if (!canManage()) { send(403, err('forbidden')); return; }
            Map<String, Object> body;
            try {
                Object raw = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
                body = raw instanceof Map<String, Object> ? (Map<String, Object>) raw : null;
            } catch (Exception e) { body = null; }
            if (body == null || !FIELDS.containsAll(body.keySet())) { send(400, err('bad_json')); return; }
            save(body);
        } catch (System.DmlException e) {
            Boolean denied = e.getDmlType(0) == StatusCode.INSUFFICIENT_ACCESS_OR_READONLY;
            System.debug(LoggingLevel.ERROR, 'WCF_AppPromote DML ' + e.getDmlType(0) + ': ' + e.getMessage());
            send(denied ? 403 : 400, err(denied ? 'forbidden' : 'rejected'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppPromote POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== reading ===========================
    static List<Object> events() {
        Date today = WCF_AppApi.todayEt();
        Set<String> types = WCF_MemberEvents.KINDS.keySet();
        List<Campaign> cs = Database.query(QUERY + 'AND StartDate != null AND (StartDate >= :today OR EndDate >= :today) '
            + 'ORDER BY StartDate ASC, Name ASC LIMIT :MAX_EVENTS', AccessLevel.USER_MODE);
        Map<Id, Integer> n = signUps(new Map<Id, Campaign>(cs).keySet());
        List<Object> out = new List<Object>();
        for (Campaign c : cs) out.add(shape(c, n));
        return out;
    }

    /** One the page may change, whether or not its day has passed. Never a private one. */
    static Campaign find(Id cid) {
        Set<String> types = WCF_MemberEvents.KINDS.keySet();
        List<Campaign> cs = Database.query(QUERY + 'AND Id = :cid LIMIT 1', AccessLevel.USER_MODE);
        return cs.isEmpty() ? null : cs[0];
    }

    /** Sign-ups per event, from every way in. Not people who canceled, or whom WCF only invited. null = this user can't read them. */
    static Map<Id, Integer> signUps(Set<Id> ids) {
        Map<Id, Integer> out = new Map<Id, Integer>();
        try {
            for (AggregateResult r : [SELECT CampaignId c, COUNT(Id) n FROM CampaignMember WHERE CampaignId IN :ids
                    AND ContactId != null AND Status NOT IN :WCF_AppEvents.NOT_GOING WITH USER_MODE GROUP BY CampaignId]) out.put((Id) r.get('c'), (Integer) r.get('n'));
        } catch (System.QueryException e) { return null; }
        return out;
    }

    static Map<String, Object> shape(Campaign c, Map<Id, Integer> n) {
        String kind = WCF_MemberEvents.KINDS.get(c.RecordType.DeveloperName);
        return new Map<String, Object>{
            'id' => c.Id, 'kind' => kind, 'name' => c.Name, 'title' => WCF_MemberEvents.nameOf(c),
            'date' => day(c.StartDate), 'endDate' => c.EndDate == null || c.EndDate <= c.StartDate ? null : day(c.EndDate),
            'time' => c.App_Time__c, 'place' => c.App_Place__c, 'address' => c.App_Address__c, 'cost' => c.App_Cost__c, 'who' => c.App_Who__c,
            'bring' => c.App_Bring__c, 'know' => c.App_Know__c,
            // What people read now: a volunteer event with nothing written for the app shows its Description.
            'details' => String.isBlank(c.App_Details__c) && kind == 'volunteer' ? WCF_MemberEvents.text(c.Description, 1000) : c.App_Details__c,
            'link' => c.App_Link__c, 'button' => c.App_Button__c, 'image' => c.App_Image__c,
            'listing' => c.App_Listing__c != null ? c.App_Listing__c : kind == 'volunteer' ? 'Show' : 'Hidden',
            'signUps' => n == null ? null : n.containsKey(c.Id) ? n.get(c.Id) : 0
        };
    }

    // =========================== writing ===========================
    static void save(Map<String, Object> body) {
        Boolean isNew = body.get('id') == null;
        Campaign old;
        String kind;
        if (isNew) {
            kind = body.get('kind') instanceof String ? (String) body.get('kind') : null;
            if (rtFor(kind) == null) { send(400, err('bad_kind')); return; }
        } else {
            Id cid = toCampaignId(body.get('id') instanceof String ? (String) body.get('id') : null);
            old = cid == null ? null : find(cid);
            if (old == null) { send(404, err('not_found')); return; }
            kind = WCF_MemberEvents.KINDS.get(old.RecordType.DeveloperName);
        }
        String title = plain(body.get('title'), 80);
        if (title == null) { send(400, err('bad_title')); return; }
        Date today = WCF_AppApi.todayEt();
        Date d1 = toDate(body.get('date')), d2 = body.get('endDate') == null ? d1 : toDate(body.get('endDate'));
        if (d1 == null || d2 == null || d2 < d1 || d2 < today || d1 > today.addDays(3 * 366) || d2 > d1.addDays(60)) { send(400, err('bad_date')); return; }
        Map<String, String> typed = new Map<String, String>();
        for (String k : ONE_LINE.keySet()) {
            typed.put(k, plain(body.get(k), ONE_LINE.get(k).max));
            if (body.get(k) != null && typed.get(k) == null) { send(400, err('bad_' + k)); return; }
        }
        for (String k : new List<String>{ 'details', 'know' }) {
            Object t = body.get(k);
            if (t != null && (!(t instanceof String) || String.isBlank((String) t) || ((String) t).length() > (k == 'know' ? 500 : 1000))) { send(400, err('bad_' + k)); return; }
        }
        for (String k : new List<String>{ 'link', 'image' }) if (body.get(k) != null && !isWebAddress(body.get(k))) { send(400, err('bad_' + k)); return; }
        Object b = body.get('button');
        if ((body.get('link') == null) != (b == null) || (b != null && !(b instanceof String && BUTTONS.contains((String) b)))) { send(400, err('bad_button')); return; }
        Object l = body.get('listing');
        if (!(l instanceof String) || !LISTINGS.contains((String) l)) { send(400, err('bad_listing')); return; }

        Campaign c = isNew
            ? new Campaign(RecordTypeId = rtFor(kind), Name = nameFor(title, d1), IsActive = true, Type = 'Other', Status = 'In Progress')
            : new Campaign(Id = old.Id);
        c.StartDate = d1;
        c.EndDate = d2;
        c.App_Title__c = title;
        // A field the app didn't send stays as it is.
        for (String k : ONE_LINE.keySet()) if (body.containsKey(k)) c.put(ONE_LINE.get(k).field, typed.get(k));
        if (body.containsKey('know')) c.App_Know__c = (String) body.get('know');
        c.App_Details__c = (String) body.get('details');
        c.App_Link__c = (String) body.get('link');
        c.App_Button__c = (String) b;
        c.App_Image__c = (String) body.get('image');
        c.App_Listing__c = (String) l;
        if (isNew) Database.insert(c, AccessLevel.USER_MODE);
        else Database.update(c, AccessLevel.USER_MODE);
        send(200, new Map<String, Object>{ 'event' => shape(find(c.Id), signUps(new Set<Id>{ c.Id })) });
    }

    static Id rtFor(String kind) {
        for (String rt : WCF_MemberEvents.KINDS.keySet()) {
            if (kind == null || !WCF_MemberEvents.KINDS.get(rt).equals(kind)) continue;
            Schema.RecordTypeInfo i = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get(rt);
            return i == null ? null : i.getRecordTypeId();
        }
        return null;
    }
    /** "Pantry Day - 3/24/27", the way WCF names event campaigns, inside Salesforce's 80 characters. */
    @TestVisible static String nameFor(String title, Date d) {
        String tail = ' - ' + d.month() + '/' + d.day() + '/' + String.valueOf(d.year()).right(2);
        return title.left(80 - tail.length()).trim() + tail;
    }
    static Boolean isWebAddress(Object o) {
        return o instanceof String && ((String) o).length() <= 255 && Pattern.matches('https://[A-Za-z0-9.\\-]+\\.[A-Za-z]{2,}(/[^\\s<>"\'\\\\]*)?(\\?[^\\s<>"\'\\\\]*)?', (String) o);
    }

    // =========================== helpers ===========================
    /** One line of plain text: control characters become spaces, runs of spaces become one, trimmed. Null if empty or too long. */
    static String plain(Object o, Integer max) {
        if (!(o instanceof String)) return null;
        String s = ((String) o).replaceAll('[\\x00-\\x1F\\x7F]', ' ').normalizeSpace();
        return String.isBlank(s) || s.length() > max ? null : s;
    }
    static Date toDate(Object o) {
        if (!(o instanceof String) || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}', (String) o)) return null;
        try {
            Date d = Date.valueOf((String) o);
            return String.valueOf(d) == (String) o ? d : null;
        } catch (Exception e) { return null; }
    }
    static Id toCampaignId(String s) {
        if (String.isBlank(s) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', s)) return null;
        try {
            Id i = Id.valueOf(s);
            return i.getSObjectType() == Campaign.SObjectType ? i : null;
        } catch (Exception e) { return null; }
    }
    static String day(Date d) { return d == null ? null : String.valueOf(d); }
    static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfpromote/v1/').removeEnd('/').toLowerCase();
    }
    static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    static void send(Integer status, Object body) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
