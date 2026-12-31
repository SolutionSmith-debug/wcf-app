/**
 * WCF_AppTime: staff log their time in the WCF web app (My time), and super admins see what staff time costs (Spending).
 *
 *   GET  /services/apexrest/wcfapptime/v1/mine?from=YYYY-MM-DD&to=YYYY-MM-DD   your own entries on those days (at most 62),
 *                                                                              your running timer, and whether you are a super admin
 *   POST /services/apexrest/wcfapptime/v1/save      {id?, workedOn, minutes, activity, program, note, key?}   add or change one of yours
 *   POST /services/apexrest/wcfapptime/v1/delete    {id}
 *   POST /services/apexrest/wcfapptime/v1/start     {activity, program, note}    start a timer (one at a time)
 *   POST /services/apexrest/wcfapptime/v1/stop      {id}                         stop it: its minutes are worked out here
 *   POST /services/apexrest/wcfapptime/v1/outreach  {outreachId, minutes, key?}  "How long did that take?" after recording outreach:
 *                                                                              person and program come from the outreach record
 *   Super admins only (custom permission WCF_Spending_Admin):
 *   GET  /services/apexrest/wcfapptime/v1/spending?months=6|12|18   hours and cost by month and group, activity and program,
 *                                                                  and person, plus every staff member's hourly costs
 *   POST /services/apexrest/wcfapptime/v1/rate        {userId, hourlyCost, effectiveFrom}   set an hourly cost from a day on
 *   POST /services/apexrest/wcfapptime/v1/rate-delete {id}
 *
 * key: one press of Save (WCF_SaveOnce). New time sent again with the same key answers with the entry it already made.
 *
 * Runs as the signed-in staff user: "with sharing" and user mode, so Salesforce decides what they see. Time Entries are
 * private, so staff see only their own; the WCF Spending Admin permission set adds View All and the Staff Cost Rates.
 * The rules (14-day lock, minutes, one timer, Function) are in WCF_TimeEntries. Contract mirrored in the app's worker/time.ts.
 */
@RestResource(urlMapping='/wcfapptime/v1/*')
global with sharing class WCF_AppTime {
    public class StopException extends Exception { public Integer status; public String code; }
    static StopException fail(Integer status, String code) { StopException s = new StopException(code); s.status = status; s.code = code; return s; }

    static final Integer MAX_RANGE_DAYS = 62;
    static final Integer ROW_CAP = 45000;
    static final Integer NOTE_MAX = 255;
    static final Decimal MAX_HOURLY = 1000;
    // A lookup to an object the user can't read is "no such column" in USER_MODE, so the person and outreach
    // links are asked for only when this user can read them (found in the sandbox: staff without outreach access).
    static String tfields() {
        String f = 'SELECT Id, OwnerId, Worked_On__c, Minutes__c, Started_At__c, Activity__c, Program__c, Function__c, Note__c, Source__c';
        if (Schema.SObjectType.Contact.isAccessible() && Schema.SObjectType.WCF_Time_Entry__c.fields.Contact__c.isAccessible()) {
            f += ', Contact__c, Contact__r.Name';
        }
        if (Schema.SObjectType.WCF_Outreach__c.isAccessible() && Schema.SObjectType.WCF_Time_Entry__c.fields.Outreach__c.isAccessible()) {
            f += ', Outreach__c';
        }
        return f + ' FROM WCF_Time_Entry__c ';
    }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            if (r == 'mine') { send(200, mine(req.params.get('from'), req.params.get('to'))); return; }
            if (r == 'spending') { send(200, spending(req.params.get('months'))); return; }
            throw fail(404, 'not_found');
        } catch (StopException s) {
            send(s.status, err(s.code));
        } catch (QueryException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppTime ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            Object o;
            try { o = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString()); } catch (Exception e) { throw fail(400, 'bad_request'); }
            if (!(o instanceof Map<String, Object>)) throw fail(400, 'bad_request');
            Map<String, Object> b = (Map<String, Object>) o;
            if (r == 'save') { send(200, save(b)); return; }
            if (r == 'delete') { remove(b); send(200, new Map<String, Object>{ 'ok' => true }); return; }
            if (r == 'start') { send(200, start(b)); return; }
            if (r == 'stop') { send(200, stop(b)); return; }
            if (r == 'outreach') { send(200, afterOutreach(b)); return; }
            if (r == 'rate') { setRate(b); send(200, new Map<String, Object>{ 'ok' => true }); return; }
            if (r == 'rate-delete') { deleteRate(b); send(200, new Map<String, Object>{ 'ok' => true }); return; }
            throw fail(404, 'not_found');
        } catch (StopException s) {
            send(s.status, err(s.code));
        } catch (QueryException e) {
            send(403, err('forbidden'));
        } catch (DmlException e) {
            String m = e.getNumDml() > 0 ? e.getDmlMessage(0) : '';
            StatusCode c = e.getNumDml() > 0 ? e.getDmlType(0) : null;
            if (c == StatusCode.INSUFFICIENT_ACCESS_OR_READONLY || c == StatusCode.INSUFFICIENT_ACCESS_ON_CROSS_REFERENCE_ENTITY) send(403, err('forbidden'));
            else send(400, err(m == WCF_TimeEntries.LOCKED_MESSAGE ? 'locked' : m == WCF_TimeEntries.RUNNING_MESSAGE ? 'running' : 'rejected'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppTime ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // ── My time ───────────────────────────────────────────────────────────────

    static Map<String, Object> mine(String fromRaw, String toRaw) {
        Date f = day(fromRaw);
        Date t = day(toRaw);
        if (f == null || t == null || t < f || f.daysBetween(t) > MAX_RANGE_DAYS) throw fail(400, 'bad_request');
        Id me = UserInfo.getUserId();
        List<Object> entries = new List<Object>();
        for (WCF_Time_Entry__c e : (List<WCF_Time_Entry__c>) Database.query(tfields()
                + 'WHERE OwnerId = :me AND Worked_On__c >= :f AND Worked_On__c <= :t AND Minutes__c != null '
                + 'ORDER BY Worked_On__c DESC, CreatedDate DESC LIMIT 500', AccessLevel.USER_MODE)) entries.add(out(e));
        List<WCF_Time_Entry__c> run = Database.query(tfields()
            + 'WHERE OwnerId = :me AND Minutes__c = null AND Started_At__c != null ORDER BY CreatedDate DESC LIMIT 1', AccessLevel.USER_MODE);
        return new Map<String, Object>{
            'asOf' => WCF_AppApi.nowIso(), 'today' => String.valueOf(WCF_TimeEntries.todayEt()), 'lockDays' => WCF_TimeEntries.LOCK_DAYS,
            'spendingAdmin' => WCF_TimeEntries.isAdmin(), 'running' => run.isEmpty() ? null : out(run[0]), 'entries' => entries
        };
    }

    static Map<String, Object> save(Map<String, Object> b) {
        Date d = day(b.get('workedOn'));
        Integer minutes = whole(b.get('minutes'));
        String activity = oneOf(b.get('activity'), WCF_TimeEntries.ACTIVITIES);
        String program = oneOf(b.get('program'), WCF_TimeEntries.PROGRAMS);
        String note = note(b.get('note'));
        if (d == null || minutes == null || minutes < 1 || minutes > WCF_TimeEntries.MAX_MINUTES || activity == null || program == null) throw fail(400, 'bad_request');
        if (d > WCF_TimeEntries.todayEt()) throw fail(400, 'bad_date');
        if (!WCF_TimeEntries.isAdmin() && WCF_TimeEntries.locked(d)) throw fail(400, 'locked');
        WCF_Time_Entry__c e;
        if (b.get('id') != null) {
            e = own(b.get('id'));
            if (WCF_TimeEntries.running(e)) throw fail(400, 'running');
            if (!WCF_TimeEntries.isAdmin() && WCF_TimeEntries.locked(e.Worked_On__c)) throw fail(400, 'locked');
            // Only the fields being changed: a queried record also carries fields this user can only read (Function),
            // and USER_MODE refuses an update that holds them.
            e = new WCF_Time_Entry__c(Id = e.Id);
        } else {
            e = new WCF_Time_Entry__c(Source__c = 'Entered');
        }
        e.Worked_On__c = d;
        e.Minutes__c = minutes;
        e.Activity__c = activity;
        e.Program__c = program;
        e.Note__c = note;
        if (e.Id == null) return new Map<String, Object>{ 'entry' => out(load(addOnce(e, b.get('key')))) };
        Database.update(e, AccessLevel.USER_MODE);
        return new Map<String, Object>{ 'entry' => out(load(e.Id)) };
    }

    /** Adds a new entry, or finds the one this same press of Save already made. The key starts with the person's own Id, so it is always theirs. */
    static Id addOnce(WCF_Time_Entry__c e, Object raw) {
        String key = WCF_SaveOnce.key(raw, UserInfo.getUserId());
        Id had = byKey(key);
        if (had != null) return had;
        WCF_TimeEntries.pressKey = key;
        try {
            Database.insert(e, AccessLevel.USER_MODE);
        } catch (DmlException x) {
            // Both presses arrived together: the other one is saved by now.
            had = byKey(key);
            if (had == null) throw x;
            return had;
        } finally {
            WCF_TimeEntries.pressKey = null;
        }
        return e.Id;
    }
    static Id byKey(String key) {
        if (key == null) return null;
        List<WCF_Time_Entry__c> had = [SELECT Id FROM WCF_Time_Entry__c WHERE Save_Key__c = :key WITH SYSTEM_MODE LIMIT 1];
        return had.isEmpty() ? null : had[0].Id;
    }

    static void remove(Map<String, Object> b) {
        WCF_Time_Entry__c e = own(b.get('id'));
        if (!WCF_TimeEntries.running(e) && !WCF_TimeEntries.isAdmin() && WCF_TimeEntries.locked(e.Worked_On__c)) throw fail(400, 'locked');
        Database.delete(e, AccessLevel.USER_MODE);
    }

    static Map<String, Object> start(Map<String, Object> b) {
        String activity = oneOf(b.get('activity'), WCF_TimeEntries.ACTIVITIES);
        String program = oneOf(b.get('program'), WCF_TimeEntries.PROGRAMS);
        if (activity == null || program == null) throw fail(400, 'bad_request');
        Id me = UserInfo.getUserId();
        if (!Database.query('SELECT Id FROM WCF_Time_Entry__c WHERE OwnerId = :me AND Minutes__c = null AND Started_At__c != null LIMIT 1', AccessLevel.USER_MODE).isEmpty()) {
            throw fail(409, 'running');
        }
        WCF_Time_Entry__c e = new WCF_Time_Entry__c(Source__c = 'Timer', Started_At__c = System.now(), Worked_On__c = WCF_TimeEntries.todayEt(),
            Activity__c = activity, Program__c = program, Note__c = note(b.get('note')));
        Database.insert(e, AccessLevel.USER_MODE);
        return new Map<String, Object>{ 'entry' => out(load(e.Id)) };
    }

    static Map<String, Object> stop(Map<String, Object> b) {
        WCF_Time_Entry__c e = own(b.get('id'));
        if (!WCF_TimeEntries.running(e)) throw fail(409, 'not_running');
        Long ms = System.now().getTime() - e.Started_At__c.getTime();
        Decimal raw = Decimal.valueOf(ms).divide(60000, 2);
        Boolean tooLong = raw > WCF_TimeEntries.MAX_MINUTES;
        Integer minutes = Math.max(1, Math.min(WCF_TimeEntries.MAX_MINUTES, raw.round(System.RoundingMode.HALF_UP).intValue()));
        Database.update(new WCF_Time_Entry__c(Id = e.Id, Minutes__c = minutes), AccessLevel.USER_MODE);
        return new Map<String, Object>{ 'entry' => out(load(e.Id)), 'capped' => tooLong };
    }

    /** One quick entry after recording outreach: the person and program come from the outreach record, as this user sees it. */
    static Map<String, Object> afterOutreach(Map<String, Object> b) {
        Id oid = idOf(b.get('outreachId'), WCF_Outreach__c.SObjectType);
        Integer minutes = whole(b.get('minutes'));
        if (oid == null || minutes == null || minutes < 1 || minutes > 480) throw fail(400, 'bad_request');
        List<WCF_Outreach__c> os = [SELECT Id, Reason__c, Contact__c FROM WCF_Outreach__c WHERE Id = :oid WITH USER_MODE];
        if (os.isEmpty()) throw fail(404, 'not_found');
        String trackKey = WCF_AppApi.track(os[0].Reason__c);
        WCF_Time_Entry__c e = new WCF_Time_Entry__c(Source__c = 'After outreach', Worked_On__c = WCF_TimeEntries.todayEt(), Minutes__c = minutes,
            Activity__c = WCF_TimeEntries.OUTREACH, Outreach__c = oid, Contact__c = os[0].Contact__c,
            Program__c = trackKey == 'k9' ? 'Service Dog' : trackKey == 'resiliency' ? 'Resiliency' : 'Community');
        return new Map<String, Object>{ 'entry' => out(load(addOnce(e, b.get('key')))) };
    }

    // ── Spending (super admins) ───────────────────────────────────────────────

    static Map<String, Object> spending(String monthsRaw) {
        requireAdmin();
        Integer n = monthsRaw == '6' ? 6 : monthsRaw == '12' ? 12 : monthsRaw == '18' ? 18 : null;
        if (n == null) throw fail(400, 'bad_request');
        Date today = WCF_TimeEntries.todayEt();
        Date since = today.toStartOfMonth().addMonths(1 - n);

        Map<Id, List<WCF_Staff_Cost_Rate__c>> rates = new Map<Id, List<WCF_Staff_Cost_Rate__c>>();
        for (WCF_Staff_Cost_Rate__c r : [SELECT Id, Staff_User__c, Hourly_Cost__c, Effective_From__c FROM WCF_Staff_Cost_Rate__c
                                         WHERE Staff_User__c != null AND Effective_From__c != null AND Hourly_Cost__c != null
                                         WITH USER_MODE ORDER BY Effective_From__c ASC, CreatedDate ASC LIMIT 5000]) {
            if (!rates.containsKey(r.Staff_User__c)) rates.put(r.Staff_User__c, new List<WCF_Staff_Cost_Rate__c>());
            rates.get(r.Staff_User__c).add(r);
        }

        Map<String, Total> byMonth = new Map<String, Total>();
        Map<String, Total> byGroup = new Map<String, Total>();
        Map<Id, Total> byPerson = new Map<Id, Total>();
        Map<Id, String> names = new Map<Id, String>();
        Integer rows = 0;
        for (WCF_Time_Entry__c t : [SELECT OwnerId, Owner.Name, Worked_On__c, Minutes__c, Activity__c, Program__c, Function__c FROM WCF_Time_Entry__c
                                    WHERE Minutes__c != null AND Worked_On__c >= :since AND Worked_On__c <= :today
                                    WITH USER_MODE LIMIT :ROW_CAP]) {
            rows++;
            Decimal rate = rateOn(rates.get(t.OwnerId), t.Worked_On__c);
            String fn = String.isBlank(t.Function__c) ? WCF_TimeEntries.functionOf(t.Activity__c, t.Program__c) : t.Function__c;
            String month = String.valueOf(t.Worked_On__c.year()) + '-' + String.valueOf(t.Worked_On__c.month()).leftPad(2, '0');
            add(byMonth, month + '|' + fn, t.Minutes__c, rate);
            add(byGroup, t.Activity__c + '|' + t.Program__c, t.Minutes__c, rate);
            if (!byPerson.containsKey(t.OwnerId)) byPerson.put(t.OwnerId, new Total());
            byPerson.get(t.OwnerId).add(t.Minutes__c, rate);
            names.put(t.OwnerId, t.Owner.Name);
        }

        List<Object> months = new List<Object>();
        for (String k : byMonth.keySet()) {
            Map<String, Object> m = byMonth.get(k).out();
            m.put('month', k.substringBefore('|'));
            m.put('function', k.substringAfter('|'));
            months.add(m);
        }
        List<Object> groups = new List<Object>();
        for (String k : byGroup.keySet()) {
            Map<String, Object> m = byGroup.get(k).out();
            String activity = k.substringBefore('|');
            String program = k.substringAfter('|');
            m.put('activity', activity);
            m.put('program', program);
            m.put('function', WCF_TimeEntries.functionOf(activity, program));
            groups.add(m);
        }
        List<Object> people = new List<Object>();
        for (Id u : byPerson.keySet()) {
            Map<String, Object> m = byPerson.get(u).out();
            m.put('userId', u);
            m.put('name', names.get(u));
            people.add(m);
        }

        // Hourly costs: everyone who can use the app, and anyone with time in the period.
        Map<Id, String> staff = new Map<Id, String>();
        for (Object o : WCF_AppStaff.everyone()) {
            Map<String, Object> s = (Map<String, Object>) o;
            staff.put((Id) s.get('id'), (String) s.get('name'));
        }
        for (Id u : names.keySet()) if (!staff.containsKey(u)) staff.put(u, names.get(u));
        Set<Id> missing = new Set<Id>();
        for (Id u : rates.keySet()) if (!staff.containsKey(u)) missing.add(u);
        if (!missing.isEmpty()) for (User u : [SELECT Id, Name FROM User WHERE Id IN :missing AND IsActive = true]) staff.put(u.Id, u.Name);
        List<Object> costs = new List<Object>();
        for (Id u : staff.keySet()) {
            List<Object> history = new List<Object>();
            List<WCF_Staff_Cost_Rate__c> rs = rates.containsKey(u) ? rates.get(u) : new List<WCF_Staff_Cost_Rate__c>();
            for (Integer i = rs.size() - 1; i >= 0 && history.size() < 20; i--) {
                history.add(new Map<String, Object>{ 'id' => rs[i].Id, 'hourlyCost' => rs[i].Hourly_Cost__c, 'from' => String.valueOf(rs[i].Effective_From__c) });
            }
            costs.add(new Map<String, Object>{ 'userId' => u, 'name' => staff.get(u), 'current' => rateOn(rs, today), 'history' => history });
        }

        return new Map<String, Object>{
            'asOf' => WCF_AppApi.nowIso(), 'from' => String.valueOf(since), 'to' => String.valueOf(today), 'monthsBack' => n,
            'truncated' => rows >= ROW_CAP, 'months' => months, 'groups' => groups, 'people' => people, 'rates' => costs
        };
    }

    static void setRate(Map<String, Object> b) {
        requireAdmin();
        Id uid = idOf(b.get('userId'), User.SObjectType);
        Date d = day(b.get('effectiveFrom'));
        Decimal cost = b.get('hourlyCost') instanceof Decimal ? (Decimal) b.get('hourlyCost')
            : b.get('hourlyCost') instanceof Integer ? Decimal.valueOf((Integer) b.get('hourlyCost')) : null;
        if (uid == null || d == null || cost == null || cost < 0 || cost > MAX_HOURLY || cost.scale() > 2) throw fail(400, 'bad_request');
        if (d.year() < 2020 || d > WCF_TimeEntries.todayEt().addDays(366)) throw fail(400, 'bad_date');
        if ([SELECT COUNT() FROM User WHERE Id = :uid] == 0) throw fail(400, 'bad_user');
        List<WCF_Staff_Cost_Rate__c> same = [SELECT Id FROM WCF_Staff_Cost_Rate__c WHERE Staff_User__c = :uid AND Effective_From__c = :d WITH USER_MODE LIMIT 1];
        if (same.isEmpty()) {
            Database.insert(new WCF_Staff_Cost_Rate__c(Staff_User__c = uid, Effective_From__c = d, Hourly_Cost__c = cost), AccessLevel.USER_MODE);
        } else {
            same[0].Hourly_Cost__c = cost;
            Database.update(same[0], AccessLevel.USER_MODE);
        }
    }

    static void deleteRate(Map<String, Object> b) {
        requireAdmin();
        Id rid = idOf(b.get('id'), WCF_Staff_Cost_Rate__c.SObjectType);
        if (rid == null) throw fail(400, 'bad_request');
        List<WCF_Staff_Cost_Rate__c> rs = [SELECT Id FROM WCF_Staff_Cost_Rate__c WHERE Id = :rid WITH USER_MODE];
        if (rs.isEmpty()) throw fail(404, 'not_found');
        Database.delete(rs[0], AccessLevel.USER_MODE);
    }

    /** Minutes and cost; minutes with no hourly cost on file are counted apart, so a missing cost never reads as free. */
    class Total {
        Decimal minutes = 0;
        Decimal cost = 0;
        Decimal uncosted = 0;
        void add(Decimal m, Decimal rate) {
            minutes += m;
            if (rate == null) uncosted += m;
            else cost += m * rate / 60;
        }
        Map<String, Object> out() {
            return new Map<String, Object>{ 'minutes' => minutes.intValue(), 'cost' => cost.setScale(2, System.RoundingMode.HALF_UP), 'uncostedMinutes' => uncosted.intValue() };
        }
    }
    static void add(Map<String, Total> m, String k, Decimal minutes, Decimal rate) {
        if (!m.containsKey(k)) m.put(k, new Total());
        m.get(k).add(minutes, rate);
    }

    /** The hourly cost in effect on a day: the latest rate that starts on or before it. Rates arrive oldest first. */
    @TestVisible static Decimal rateOn(List<WCF_Staff_Cost_Rate__c> rs, Date d) {
        Decimal r = null;
        if (rs != null) for (WCF_Staff_Cost_Rate__c x : rs) if (x.Effective_From__c <= d) r = x.Hourly_Cost__c;
        return r;
    }

    static void requireAdmin() {
        if (!WCF_TimeEntries.isAdmin()) throw fail(403, 'forbidden');
    }

    // ── plumbing ──────────────────────────────────────────────────────────────

    static Map<String, Object> out(WCF_Time_Entry__c e) {
        Boolean run = WCF_TimeEntries.running(e);
        Map<String, Object> f = e.getPopulatedFieldsAsMap();
        Contact person = (Contact) f.get('Contact__r');
        return new Map<String, Object>{
            'id' => e.Id, 'workedOn' => String.valueOf(e.Worked_On__c), 'minutes' => e.Minutes__c == null ? null : e.Minutes__c.intValue(),
            'startedAt' => WCF_AppApi.iso(e.Started_At__c), 'activity' => e.Activity__c, 'program' => e.Program__c, 'function' => e.Function__c,
            'note' => e.Note__c, 'personId' => f.get('Contact__c'), 'personName' => person?.Name, 'outreachId' => f.get('Outreach__c'), 'source' => e.Source__c,
            'locked' => !run && !WCF_TimeEntries.isAdmin() && WCF_TimeEntries.locked(e.Worked_On__c)
        };
    }

    static WCF_Time_Entry__c load(Id eid) {
        List<WCF_Time_Entry__c> es = Database.query(tfields() + 'WHERE Id = :eid LIMIT 1', AccessLevel.USER_MODE);
        if (es.isEmpty()) throw fail(404, 'not_found');
        return es[0];
    }

    /** One of this user's own entries (a super admin may reach anyone's through View All). */
    static WCF_Time_Entry__c own(Object raw) {
        Id eid = idOf(raw, WCF_Time_Entry__c.SObjectType);
        if (eid == null) throw fail(400, 'bad_request');
        WCF_Time_Entry__c e = load(eid);
        if (e.OwnerId != UserInfo.getUserId() && !WCF_TimeEntries.isAdmin()) throw fail(404, 'not_found');
        return e;
    }

    static Id idOf(Object raw, Schema.SObjectType t) {
        if (!(raw instanceof String) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', (String) raw)) return null;
        try {
            Id i = Id.valueOf((String) raw);
            return i.getSObjectType() == t ? i : null;
        } catch (Exception e) { return null; }
    }
    static Date day(Object raw) {
        if (!(raw instanceof String) || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}', (String) raw)) return null;
        try {
            Date d = Date.valueOf((String) raw);
            return String.valueOf(d) == raw ? d : null;
        } catch (Exception e) { return null; }
    }
    static Integer whole(Object raw) {
        if (raw instanceof Integer) return (Integer) raw;
        if (raw instanceof Decimal && ((Decimal) raw).scale() == 0) return ((Decimal) raw).intValue();
        return null;
    }
    static String oneOf(Object raw, List<String> allowed) {
        return raw instanceof String && allowed.contains((String) raw) ? (String) raw : null;
    }
    static String note(Object raw) {
        if (raw == null) return null;
        if (!(raw instanceof String)) throw fail(400, 'bad_request');
        String s = ((String) raw).normalizeSpace();
        if (s.length() > NOTE_MAX) throw fail(400, 'bad_request');
        return String.isBlank(s) ? null : s;
    }

    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapptime/v1/').removeEnd('/').toLowerCase();
    }
    static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    static void send(Integer status, Object o) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(o));
    }
}
