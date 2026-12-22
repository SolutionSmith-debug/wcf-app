/**
 * WCF_AppSiteEvents: the Salesforce side of the WCF web app's "Website events" page (Seth, Dec 21 2026: post, take
 * down and archive the website's events from the dashboard). The events themselves are website content kept in
 * WordPress; Salesforce keeps the volunteer sign-up campaign behind each volunteer event (record type Volunteers
 * Campaign; the website's sign-up form adds people to it). Always as the signed-in staff member ("with sharing",
 * USER_MODE). Everything needs the custom permission WCF_Website_Events (permission set of the same name); creating a
 * campaign also needs Campaign create access and the user's Marketing User box.
 *
 *   GET  /services/apexrest/wcfsite/v1/overview                 may this user post events, and sign-up campaigns to pick from
 *   GET  /services/apexrest/wcfsite/v1/access                   may this user post events
 *   GET  /services/apexrest/wcfsite/v1/campaign?id=<Campaign>    one sign-up campaign
 *   POST /services/apexrest/wcfsite/v1/campaign         {"name":"...","startDate":"2027-03-24","description":"...","active":true}
 *   POST /services/apexrest/wcfsite/v1/campaign/active  {"id":"<Campaign Id>","active":false}
 *
 * A campaign is Active while its event is on the website's upcoming list (the app opens and closes it as staff post,
 * take down or archive the event), the same rule as "untick Active after the event" in the event how-to.
 * Contract mirrored in the app's worker/website-events-routes.ts.
 */
@RestResource(urlMapping='/wcfsite/v1/*')
global with sharing class WCF_AppSiteEvents {
    public static final String PERM = 'WCF_Website_Events';
    public static final String RECORD_TYPE = 'Volunteers_Campaign';
    static final Integer MAX_NAME = 80;
    static final Integer MAX_DESCRIPTION = 1000;

    public static Id recordTypeId() {
        Schema.RecordTypeInfo i = Schema.SObjectType.Campaign.getRecordTypeInfosByDeveloperName().get(RECORD_TYPE);
        return i == null ? null : i.getRecordTypeId();
    }
    public static Boolean canManage() { return FeatureManagement.checkPermission(PERM); }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r == 'access') { send(200, new Map<String, Object>{ 'canManage' => canManage() }); return; }
            if (r == 'overview') { send(200, overview()); return; }
            if (r == 'campaign') {
                if (!canManage()) { send(403, err('forbidden')); return; }
                Id cid = toCampaignId(req.params.get('id'));
                if (cid == null) { send(400, err('bad_id')); return; }
                Campaign c = find(cid);
                if (c == null) { send(404, err('not_found')); return; }
                send(200, shape(c));
                return;
            }
            send(404, err('not_found'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppSiteEvents GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req.requestURI);
            if (r != 'campaign' && r != 'campaign/active') { send(404, err('not_found')); return; }
            if (!canManage()) { send(403, err('forbidden')); return; }
            Map<String, Object> body;
            try {
                body = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { send(400, err('bad_json')); return; }
            if (body == null) { send(400, err('bad_json')); return; }
            if (r == 'campaign') create(body);
            else setActive(body);
        } catch (System.DmlException e) {
            Boolean denied = e.getDmlType(0) == StatusCode.INSUFFICIENT_ACCESS_OR_READONLY;
            send(denied ? 403 : 400, err(denied ? 'forbidden' : 'rejected'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppSiteEvents POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== reading ===========================

    /** Open sign-up campaigns, and closed ones from the last 60 days or later (an event taken down can be put back). */
    static Map<String, Object> overview() {
        Boolean may = canManage();
        Id rt = recordTypeId();
        List<Object> rows = new List<Object>();
        Boolean available = may && rt != null;
        if (available) {
            Date since = Date.today().addDays(-60);
            try {
                for (Campaign c : [SELECT Id, Name, StartDate, IsActive FROM Campaign
                        WHERE RecordTypeId = :rt AND (IsActive = true OR StartDate >= :since)
                        WITH USER_MODE ORDER BY StartDate ASC NULLS LAST, Name ASC LIMIT 200]) rows.add(shape(c));
            } catch (System.QueryException e) {
                available = false;
            }
        }
        return new Map<String, Object>{ 'canManage' => may, 'available' => available, 'campaigns' => rows };
    }

    static Campaign find(Id cid) {
        Id rt = recordTypeId();
        if (rt == null) return null;
        List<Campaign> got = [SELECT Id, Name, StartDate, IsActive FROM Campaign WHERE Id = :cid AND RecordTypeId = :rt WITH USER_MODE LIMIT 1];
        return got.isEmpty() ? null : got[0];
    }

    // =========================== writing ===========================

    static void create(Map<String, Object> body) {
        Id rt = recordTypeId();
        if (rt == null) { send(400, err('no_record_type')); return; }
        String name = plain(body.get('name'), MAX_NAME);
        if (name == null) { send(400, err('bad_name')); return; }
        Date day = toDate(body.get('startDate'));
        if (day == null || day < Date.today().addDays(-3650) || day > Date.today().addDays(3 * 366)) { send(400, err('bad_date')); return; }
        Object d = body.get('description');
        String description = d == null ? null : plain(d, MAX_DESCRIPTION);
        if (d != null && description == null) { send(400, err('bad_description')); return; }
        Object a = body.get('active');
        if (!(a instanceof Boolean)) { send(400, err('bad_active')); return; }
        Campaign c = new Campaign(Name = name, RecordTypeId = rt, StartDate = day, EndDate = day, Description = description,
            IsActive = (Boolean) a, Type = 'Other', Status = 'In Progress');
        Database.insert(c, AccessLevel.USER_MODE);
        send(200, shape(find(c.Id)));
    }

    static void setActive(Map<String, Object> body) {
        Id cid = toCampaignId(body.get('id') instanceof String ? (String) body.get('id') : null);
        if (cid == null) { send(400, err('bad_id')); return; }
        Object a = body.get('active');
        if (!(a instanceof Boolean)) { send(400, err('bad_active')); return; }
        Campaign c = find(cid);
        if (c == null) { send(404, err('not_found')); return; }
        if (c.IsActive != (Boolean) a) {
            Database.update(new Campaign(Id = c.Id, IsActive = (Boolean) a), AccessLevel.USER_MODE);
            c = find(cid);
        }
        send(200, shape(c));
    }

    // =========================== helpers ===========================

    static Map<String, Object> shape(Campaign c) {
        return new Map<String, Object>{
            'id' => c.Id, 'name' => c.Name, 'active' => c.IsActive == true,
            'startDate' => c.StartDate == null ? null : String.valueOf(c.StartDate)
        };
    }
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
    static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfsite/v1/').removeEnd('/').toLowerCase();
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
