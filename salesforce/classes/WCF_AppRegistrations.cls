/**
 * WCF_AppRegistrations: where WCF is registered to ask for gifts, and the filings that keep the corporation in good standing
 * (Seth, Dec 28 2026). It records what people filed. It files, signs and pays nothing.
 *
 *   GET  /services/apexrest/wcfapp/v1/registrations/list     every place, with its newest filing
 *   GET  /services/apexrest/wcfapp/v1/registrations/one?id=  one place, with all its filings
 *   POST .../save   {id or null, kind, place, standing, number, due, next, fee, how, signers, review, notes, seen, key}
 *   POST .../filed  {id, on, confirmation, standing, due, next, key}   someone filed it
 *   POST .../unfile {id, filing}                                       a filing that was recorded by mistake
 *
 * Who: super admins only (WCF_Super_Admin). No permission set opens the two objects, so the inner class reads and writes them in
 * system mode, after that check. "remind" below is the one rule for what Home and Everything waiting show (waiting(), for
 * WCF_AppTodo). There is no field for a user name or a password, and the app refuses one typed into the notes. Never an agent tool.
 * Contract mirrored in the app's worker/registrations.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/registrations/*')
global with sharing class WCF_AppRegistrations {
    /** A reminder starts this many days before a due date, and this many days after a filing the state hasn't answered. */
    public static final Integer REMIND_DAYS = 60;
    static final Set<String> KINDS = new Set<String>{ 'charity', 'corporate' }, REVIEWS = new Set<String>{ 'no', 'maybe', 'likely', 'yes' },
        STANDINGS = new Set<String>{ 'good', 'waiting', 'confirm', 'fix', 'none', 'decide', 'off' };
    static final Integer MOST = 200, NOTES_MAX = 2000;
    static final Rows SYS = new Rows();

    public static Boolean allowed() { return FeatureManagement.checkPermission(WCF_Admins.SUPER_PERM); }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (!allowed()) throw WCF_AppNextClass.stop(403, 'forbidden');
            String r = route(req);
            if (r == 'list') {
                List<Object> out = new List<Object>();
                for (WCF_State_Registration__c g : SYS.all()) out.add(told(g));
                WCF_AppNextClass.send(200, new Map<String, Object>{ 'registrations' => out });
            } else if (r == 'one') WCF_AppNextClass.send(200, one(idOf(req.params.get('id'))));
            else throw WCF_AppNextClass.stop(404, 'not_found');
        } catch (Exception e) { WCF_AppNextClass.failed('registrations GET', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            if (!allowed()) throw WCF_AppNextClass.stop(403, 'forbidden');
            String r = route(req);
            if (!new Set<String>{ 'save', 'filed', 'unfile' }.contains(r)) throw WCF_AppNextClass.stop(404, 'not_found');
            Map<String, Object> b = WCF_AppNextClass.body(req);
            WCF_AppNextClass.send(200, one(r == 'save' ? save(b) : r == 'filed' ? filed(b) : unfile(b)));
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_AppNextClass.failed('registrations POST', e);
        }
    }

    // =========================== reading ===========================

    static Map<String, Object> one(Id id) {
        WCF_State_Registration__c g = SYS.one(id);
        List<Object> filings = new List<Object>();
        for (WCF_State_Filing__c f : g.Filings__r)
            filings.add(new Map<String, Object>{ 'id' => f.Id, 'on' => ymd(f.Filed_On__c), 'confirmation' => f.Confirmation__c, 'dueWas' => ymd(f.Due_Was__c), 'by' => f.CreatedBy.Name });
        return new Map<String, Object>{ 'registration' => told(g), 'filings' => filings };
    }

    static Map<String, Object> told(WCF_State_Registration__c g) {
        WCF_State_Filing__c f = newest(g);
        return new Map<String, Object>{ 'id' => g.Id, 'kind' => g.Kind__c, 'place' => g.Place__c, 'standing' => g.Standing__c, 'number' => g.Number__c, 'due' => ymd(g.Due_On__c), 'next' => g.Next_Step__c,
            'fee' => g.Fee__c, 'how' => g.How_Filed__c, 'signers' => g.Signers__c, 'review' => g.Cpa_Review__c, 'notes' => g.Notes__c, 'filedOn' => f == null ? null : ymd(f.Filed_On__c),
            'confirmation' => f == null ? null : f.Confirmation__c, 'remind' => remind(g), 'changedOn' => seenOf(g), 'changedBy' => g.LastModifiedBy.Name };
    }
    static WCF_State_Filing__c newest(WCF_State_Registration__c g) { return g.Filings__r.isEmpty() ? null : g.Filings__r[0]; }

    /**
     * Why a place needs someone now: "due" from REMIND_DAYS before its date and until that is dealt with, "answer" when it was filed
     * REMIND_DAYS ago and the state hasn't said yes. Null: nothing yet. Once a filing is waiting, the date it was filed for is dealt with.
     */
    @TestVisible static String remind(WCF_State_Registration__c g) {
        if (g.Standing__c == 'off') return null;
        Date today = WCF_AppApi.todayEt();
        WCF_State_Filing__c f = g.Standing__c == 'waiting' ? newest(g) : null;
        if (g.Due_On__c != null && g.Due_On__c <= today.addDays(REMIND_DAYS) && (f == null || f.Due_Was__c != g.Due_On__c)) return 'due';
        return f != null && f.Filed_On__c.addDays(REMIND_DAYS) <= today ? 'answer' : null;
    }

    /** For WCF_AppTodo: the places that need someone now, or null for anyone but a super admin. */
    public static List<Object> waiting() {
        if (!allowed()) return null;
        List<Object> rows = new List<Object>();
        for (WCF_State_Registration__c g : SYS.all()) {
            String why = remind(g);
            if (why != null) rows.add(new Map<String, Object>{ 'id' => g.Id, 'place' => g.Place__c, 'kind' => g.Kind__c, 'why' => why,
                'due' => why == 'due' ? ymd(g.Due_On__c) : null, 'since' => why == 'due' ? null : ymd(newest(g).Filed_On__c) });
        }
        return rows;
    }

    // =========================== writing ===========================

    static Id save(Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'kind', 'place', 'standing', 'number', 'due', 'next', 'fee', 'how', 'signers', 'review', 'notes', 'seen', 'key' });
        WCF_State_Registration__c g = new WCF_State_Registration__c(
            Standing__c = pick(b.get('standing'), STANDINGS), Number__c = words(b.get('number'), 80), Due_On__c = dayOf(b.get('due')), Next_Step__c = words(b.get('next'), 255), Fee__c = words(b.get('fee'), 120),
            How_Filed__c = words(b.get('how'), 160), Signers__c = words(b.get('signers'), 160), Cpa_Review__c = b.get('review') == null ? null : pick(b.get('review'), REVIEWS), Notes__c = words(b.get('notes'), NOTES_MAX));
        if (b.get('id') != null) {
            // Kind and place stay: they are what the record is.
            WCF_State_Registration__c was = SYS.held(idOf(b.get('id')));
            if (b.get('kind') != was.Kind__c || b.get('place') != was.Place__c) throw WCF_AppNextClass.stop(400, 'bad_request');
            if (b.get('seen') != seenOf(was)) throw WCF_AppNextClass.stop(409, 'changed');
            g.Id = was.Id;
            SYS.put(g);
            return g.Id;
        }
        String key = keyOf(b);
        List<WCF_State_Registration__c> had = SYS.byKey(key);
        if (!had.isEmpty()) return had[0].Id;
        g.Kind__c = pick(b.get('kind'), KINDS);
        String place = b.get('place') instanceof String ? (String) b.get('place') : '';
        if (!Pattern.matches('[A-Z]{2}', place)) throw WCF_AppNextClass.stop(400, 'bad_request');
        g.Place__c = place;
        g.Place_Key__c = g.Kind__c + ':' + place;
        g.Save_Key__c = key;
        if (SYS.has(g.Place_Key__c)) throw WCF_AppNextClass.stop(409, 'exists');
        SYS.put(g);
        return g.Id;
    }

    static Id filed(Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'on', 'confirmation', 'standing', 'due', 'next', 'key' });
        String key = keyOf(b), standing = pick(b.get('standing'), new Set<String>{ 'waiting', 'good' });
        Date filedOn = dayOf(b.get('on')), due = dayOf(b.get('due'));
        if (filedOn == null || filedOn > WCF_AppApi.todayEt()) throw WCF_AppNextClass.stop(400, 'bad_date');
        WCF_State_Registration__c g = SYS.held(idOf(b.get('id')));
        List<WCF_State_Filing__c> had = SYS.filingByKey(key);
        if (!had.isEmpty()) {
            if (had[0].Registration__c != g.Id) throw WCF_AppNextClass.stop(400, 'bad_request');
            return g.Id;
        }
        // An accepted filing moves the date on. Without the new one nobody would be reminded next time.
        if (standing == 'good' && (due == null || due <= filedOn)) throw WCF_AppNextClass.stop(400, 'next_due');
        SYS.put(new WCF_State_Filing__c(Registration__c = g.Id, Filed_On__c = filedOn, Confirmation__c = words(b.get('confirmation'), 160), Due_Was__c = g.Due_On__c, Save_Key__c = key));
        SYS.put(new WCF_State_Registration__c(Id = g.Id, Standing__c = standing, Due_On__c = due == null ? g.Due_On__c : due, Next_Step__c = words(b.get('next'), 255)));
        return g.Id;
    }

    /** The filing goes. The standing and the due date stay as they are, for the person to put right. */
    static Id unfile(Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'filing' });
        Id g = idOf(b.get('id')), f = WCF_AppNextClass.toId(b.get('filing'), WCF_State_Filing__c.SObjectType);
        if (f == null) throw WCF_AppNextClass.stop(400, 'bad_id');
        SYS.drop(g, f);
        return g;
    }

    // =========================== plumbing ===========================

    static void only(Map<String, Object> b, Set<String> keys) {
        if (!keys.containsAll(b.keySet())) throw WCF_AppNextClass.stop(400, 'bad_request');
    }
    static String pick(Object raw, Set<String> known) {
        if (!(raw instanceof String) || !known.contains((String) raw)) throw WCF_AppNextClass.stop(400, 'bad_request');
        return (String) raw;
    }
    static String words(Object raw, Integer max) {
        if (raw == null) return null;
        if (!(raw instanceof String) || ((String) raw).length() > max) throw WCF_AppNextClass.stop(400, 'bad_request');
        return String.isBlank((String) raw) ? null : ((String) raw).trim();
    }
    static Date dayOf(Object raw) {
        if (raw == null) return null;
        Date d = null;
        if (raw instanceof String && Pattern.matches('20\\d{2}-\\d{2}-\\d{2}', (String) raw)) try { d = Date.valueOf((String) raw); } catch (Exception e) { d = null; }
        if (d == null || String.valueOf(d) != (String) raw) throw WCF_AppNextClass.stop(400, 'bad_date');
        return d;
    }
    static String keyOf(Map<String, Object> b) {
        String key = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
        if (key == null) throw WCF_AppNextClass.stop(400, 'bad_request');
        return key;
    }
    static Id idOf(Object raw) {
        Id i = WCF_AppNextClass.toId(raw, WCF_State_Registration__c.SObjectType);
        if (i == null) throw WCF_AppNextClass.stop(400, 'bad_id');
        return i;
    }
    static String ymd(Date d) { return d == null ? null : String.valueOf(d); }
    /** Which version of the record someone is looking at, so nobody saves over a change they haven't seen. */
    static String seenOf(WCF_State_Registration__c g) { return g.LastModifiedDate.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\''); }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapp/v1/registrations/').removeEnd('/').toLowerCase();
    }

    /** The only code that touches the two objects. */
    without sharing class Rows {
        List<WCF_State_Registration__c> all() {
            return [SELECT Id, Kind__c, Place__c, Standing__c, Number__c, Due_On__c, Next_Step__c, Fee__c, How_Filed__c, Signers__c, Cpa_Review__c, Notes__c, LastModifiedDate, LastModifiedBy.Name,
                (SELECT Id, Filed_On__c, Confirmation__c, Due_Was__c FROM Filings__r ORDER BY Filed_On__c DESC, CreatedDate DESC, Id DESC LIMIT 1)
                FROM WCF_State_Registration__c ORDER BY Place__c, Kind__c LIMIT :MOST];
        }
        WCF_State_Registration__c one(Id id) {
            List<WCF_State_Registration__c> gs = [SELECT Id, Kind__c, Place__c, Standing__c, Number__c, Due_On__c, Next_Step__c, Fee__c, How_Filed__c, Signers__c, Cpa_Review__c, Notes__c, LastModifiedDate, LastModifiedBy.Name,
                (SELECT Id, Filed_On__c, Confirmation__c, Due_Was__c, CreatedBy.Name FROM Filings__r ORDER BY Filed_On__c DESC, CreatedDate DESC, Id DESC LIMIT 200)
                FROM WCF_State_Registration__c WHERE Id = :id];
            if (gs.isEmpty()) throw WCF_AppNextClass.stop(404, 'not_found');
            return gs[0];
        }
        /** Held while it is changed, so two people can't change it at the same moment. */
        WCF_State_Registration__c held(Id id) {
            List<WCF_State_Registration__c> gs = [SELECT Id, Kind__c, Place__c, Due_On__c, LastModifiedDate FROM WCF_State_Registration__c WHERE Id = :id FOR UPDATE];
            if (gs.isEmpty()) throw WCF_AppNextClass.stop(404, 'not_found');
            return gs[0];
        }
        Boolean has(String placeKey) { return [SELECT COUNT() FROM WCF_State_Registration__c WHERE Place_Key__c = :placeKey] > 0; }
        List<WCF_State_Registration__c> byKey(String key) { return [SELECT Id FROM WCF_State_Registration__c WHERE Save_Key__c = :key]; }
        List<WCF_State_Filing__c> filingByKey(String key) { return [SELECT Id, Registration__c FROM WCF_State_Filing__c WHERE Save_Key__c = :key]; }
        void put(SObject r) { if (r.Id == null) insert r; else update r; }
        void drop(Id g, Id f) {
            List<WCF_State_Filing__c> fs = [SELECT Id FROM WCF_State_Filing__c WHERE Id = :f AND Registration__c = :g];
            if (fs.isEmpty()) throw WCF_AppNextClass.stop(404, 'not_found');
            delete fs;
        }
    }
}
