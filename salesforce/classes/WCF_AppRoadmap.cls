/**
 * WCF_AppRoadmap: the executive roadmap in the web app (Seth, Dec 30 2026: "Make it editable and updatable"). It was a workbook.
 *
 *   GET  /services/apexrest/wcfapp/v1/roadmap/list      every line this person may see
 *   GET  /services/apexrest/wcfapp/v1/roadmap/one?id=   one line, with every change to it
 *   GET  /services/apexrest/wcfapp/v1/roadmap/lines     every line with what the workbook last said (leadership)
 *   POST .../save      {id or null, kind, code, values, note, seen, key}   values: only the fields that change
 *   POST .../off       {id, off, seen, key}                                 off the roadmap, or back on it
 *   POST .../workbook  {rows: [{id or null, kind, code, values, sheet, seen}]}   rows someone ticked (leadership)
 *
 * Who (Seth, Dec 30 2026: "Leadership, plus people I pick"): super admins, and whoever holds WCF_Executive_Roadmap. Relationships,
 * signals, private leads and leadership's own rules and links are for super admins alone: for anyone else those lines don't exist.
 *
 * What a field is called and what it may hold is one list, in the app (src/lib/roadmap.ts), which checks every value before it gets
 * here. This class keeps the lines, who may see them, and every change. It approves, sends and posts nothing. No permission set opens
 * the two objects, so the inner class reads and writes them in system mode, after that check. Never an agent tool.
 * Contract mirrored in the app's worker/roadmap.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/roadmap/*')
global with sharing class WCF_AppRoadmap {
    public static final String PERM = 'WCF_Executive_Roadmap';
    /** Keep in step with ROAD in src/lib/roadmap.ts: a test compares them. */
    public static final Set<String> KINDS = new Set<String>{ 'milestone', 'decision', 'measure', 'project', 'review', 'post', 'relationship', 'signal', 'contact', 'guide' };
    public static final Set<String> LEADERSHIP = new Set<String>{ 'relationship', 'signal', 'contact', 'guide' };
    /** The fields with a column of their own. The rest are kept together in Details__c. */
    static final Map<String, String> COLUMNS = new Map<String, String>{ 'title' => 'Title__c', 'lead' => 'Lead__c', 'status' => 'Status__c', 'due' => 'Due_On__c' };
    static final Integer MOST = 2000, ROWS_MAX = 25, FIELDS_MAX = 30, VALUE_MAX = 2000, NOTE_MAX = 1000, DETAILS_MAX = 32000, HISTORY = 200;
    static final Rows SYS = new Rows();

    static Boolean leads() { return FeatureManagement.checkPermission(WCF_Admins.SUPER_PERM); }
    public static Boolean allowed() { return leads() || FeatureManagement.checkPermission(PERM); }
    /** The kinds this person may see and change. */
    static Set<String> mine() {
        Set<String> k = new Set<String>(KINDS);
        if (!leads()) k.removeAll(LEADERSHIP);
        return k;
    }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (!allowed()) throw WCF_AppNextClass.stop(403, 'forbidden');
            String r = route(req);
            if (r == 'list') WCF_AppNextClass.send(200, everything());
            else if (r == 'one') WCF_AppNextClass.send(200, one(idOf(req.params.get('id'))));
            else if (r == 'lines') WCF_AppNextClass.send(200, lines());
            else throw WCF_AppNextClass.stop(404, 'not_found');
        } catch (Exception e) { WCF_AppNextClass.failed('roadmap GET', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            if (!allowed()) throw WCF_AppNextClass.stop(403, 'forbidden');
            String r = route(req);
            if (!new Set<String>{ 'save', 'off', 'workbook' }.contains(r)) throw WCF_AppNextClass.stop(404, 'not_found');
            Map<String, Object> b = WCF_AppNextClass.body(req);
            WCF_AppNextClass.send(200, r == 'save' ? one(save(b)) : r == 'off' ? one(turn(b)) : bringIn(b));
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_AppNextClass.failed('roadmap POST', e);
        }
    }

    // =========================== reading ===========================

    static Map<String, Object> everything() {
        List<Object> out = new List<Object>();
        for (WCF_Roadmap_Item__c i : SYS.all(mine())) out.add(told(i));
        return new Map<String, Object>{ 'leadership' => leads(), 'items' => out };
    }

    static Map<String, Object> one(Id id) {
        WCF_Roadmap_Item__c i = SYS.one(id, mine());
        List<Object> history = new List<Object>();
        for (WCF_Roadmap_Change__c c : SYS.history(i.Id))
            history.add(new Map<String, Object>{ 'id' => c.Id, 'what' => c.What__c, 'workbook' => c.By_Workbook__c, 'on' => stamp(c.CreatedDate), 'by' => c.CreatedBy.Name, 'note' => c.Note__c,
                'fields' => c.Fields__c == null ? new List<Object>() : (List<Object>) JSON.deserializeUntyped(c.Fields__c) });
        return new Map<String, Object>{ 'item' => told(i), 'history' => history };
    }

    static Map<String, Object> told(WCF_Roadmap_Item__c i) {
        WCF_Roadmap_Change__c last = i.Changes__r.isEmpty() ? null : i.Changes__r[0];
        return new Map<String, Object>{ 'id' => i.Id, 'kind' => i.Kind__c, 'code' => i.Code__c, 'off' => i.Off__c, 'values' => valuesOf(i), 'seen' => stamp(i.LastModifiedDate),
            'changedOn' => last == null ? null : stamp(last.CreatedDate), 'changedBy' => last == null ? null : last.CreatedBy.Name };
    }

    static Map<String, Object> lines() {
        if (!leads()) throw WCF_AppNextClass.stop(403, 'forbidden');
        List<Object> out = new List<Object>();
        for (WCF_Roadmap_Item__c i : SYS.all(KINDS)) out.add(new Map<String, Object>{ 'id' => i.Id, 'kind' => i.Kind__c, 'code' => i.Code__c, 'off' => i.Off__c, 'values' => valuesOf(i),
            'sheet' => i.From_Workbook__c == null ? null : JSON.deserializeUntyped(i.From_Workbook__c), 'seen' => stamp(i.LastModifiedDate) });
        return new Map<String, Object>{ 'lines' => out, 'last' => stamp(SYS.lastBook()) };
    }

    /** Every field of a line that says something, by its name in the app. */
    static Map<String, Object> valuesOf(WCF_Roadmap_Item__c i) {
        Map<String, Object> v = i.Details__c == null ? new Map<String, Object>() : (Map<String, Object>) JSON.deserializeUntyped(i.Details__c);
        for (String k : COLUMNS.keySet()) {
            Object at = i.get(COLUMNS.get(k));
            if (at != null) v.put(k, at instanceof Date ? String.valueOf((Date) at) : at);
        }
        return v;
    }

    // =========================== writing ===========================

    static Id save(Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'kind', 'code', 'values', 'note', 'seen', 'key' });
        String kind = kindOf(b.get('kind')), key = keyOf(b), note = words(b.get('note'), NOTE_MAX);
        Map<String, String> put = fieldsOf(b.get('values'));
        if (b.get('id') != null) {
            WCF_Roadmap_Item__c i = held(b, key);
            if (i == null) return idOf(b.get('id'));
            if (i.Kind__c != kind || b.get('code') != null) throw WCF_AppNextClass.stop(400, 'bad_request');
            if (i.Off__c) throw WCF_AppNextClass.stop(409, 'off');
            List<Object> changed = apply(i, put);
            if (changed.isEmpty() && note == null) throw WCF_AppNextClass.stop(409, 'nothing');
            // A note alone also makes it a new version, so two people can't both answer the same one.
            SYS.put(new List<SObject>{ i });
            SYS.put(new List<SObject>{ change(i, 'change', changed, note, false, key) });
            return i.Id;
        }
        List<WCF_Roadmap_Item__c> had = SYS.byKey(key);
        if (!had.isEmpty()) return had[0].Id;
        WCF_Roadmap_Item__c i = fresh(kind, b.get('code'));
        if (!SYS.at(new Set<String>{ i.Item_Key__c }).isEmpty()) throw WCF_AppNextClass.stop(409, 'exists');
        i.Save_Key__c = key;
        apply(i, put);
        SYS.put(new List<SObject>{ i });
        SYS.put(new List<SObject>{ change(i, 'add', null, note, false, key) });
        return i.Id;
    }

    /** Off the roadmap, or back on it. The line and its history stay. */
    static Id turn(Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'off', 'seen', 'key' });
        if (!(b.get('off') instanceof Boolean)) throw WCF_AppNextClass.stop(400, 'bad_request');
        String key = keyOf(b);
        WCF_Roadmap_Item__c i = held(b, key);
        if (i == null || i.Off__c == (Boolean) b.get('off')) return idOf(b.get('id'));
        i.Off__c = (Boolean) b.get('off');
        SYS.put(new List<SObject>{ i });
        SYS.put(new List<SObject>{ change(i, i.Off__c ? 'off' : 'back', null, null, false, key) });
        return i.Id;
    }

    /** The line, held while it is changed. Null when this very press is already saved. */
    static WCF_Roadmap_Item__c held(Map<String, Object> b, String key) {
        List<WCF_Roadmap_Item__c> is = SYS.held(new Set<Id>{ idOf(b.get('id')) }, mine());
        if (is.isEmpty()) throw WCF_AppNextClass.stop(404, 'not_found');
        List<WCF_Roadmap_Change__c> had = SYS.changeByKey(key);
        if (!had.isEmpty()) {
            if (had[0].Item__c != is[0].Id) throw WCF_AppNextClass.stop(400, 'bad_request');
            return null;
        }
        if (b.get('seen') != stamp(is[0].LastModifiedDate)) throw WCF_AppNextClass.stop(409, 'changed');
        return is[0];
    }

    /**
     * Rows from a newer workbook. "values" is what someone ticked, "sheet" everything the workbook says about the line now, kept so the
     * next one can tell what changed there. A line somebody changed in the app meanwhile is left alone and said so. Sending the same
     * rows again adds nothing: a line is found by its kind and code.
     */
    static Map<String, Object> bringIn(Map<String, Object> b) {
        only(b, new Set<String>{ 'rows' });
        if (!leads()) throw WCF_AppNextClass.stop(403, 'forbidden');
        if (!(b.get('rows') instanceof List<Object>)) throw WCF_AppNextClass.stop(400, 'bad_request');
        List<Object> rows = (List<Object>) b.get('rows');
        if (rows.isEmpty() || rows.size() > ROWS_MAX) throw WCF_AppNextClass.stop(400, 'bad_request');
        Set<Id> ids = new Set<Id>();
        Set<String> keys = new Set<String>();
        for (Object x : rows) {
            if (!(x instanceof Map<String, Object>)) throw WCF_AppNextClass.stop(400, 'bad_request');
            Map<String, Object> r = (Map<String, Object>) x;
            only(r, new Set<String>{ 'id', 'kind', 'code', 'values', 'sheet', 'seen' });
            if (r.get('id') != null) ids.add(idOf(r.get('id')));
            if (!keys.add(itemKey(kindOf(r.get('kind')), codeOf(r.get('code'))).toLowerCase())) throw WCF_AppNextClass.stop(400, 'bad_request');
        }
        Map<Id, WCF_Roadmap_Item__c> known = new Map<Id, WCF_Roadmap_Item__c>(SYS.held(ids, KINDS));
        Set<String> there = new Set<String>();
        for (WCF_Roadmap_Item__c i : SYS.at(keys)) there.add(i.Item_Key__c.toLowerCase());

        List<SObject> lines = new List<SObject>();
        List<Map<String, Object>> done = new List<Map<String, Object>>(), wrote = new List<Map<String, Object>>();
        for (Object x : rows) {
            Map<String, Object> r = (Map<String, Object>) x;
            String kind = (String) r.get('kind'), code = (String) r.get('code'), how;
            Map<String, String> put = fieldsOf(r.get('values')), sheet = fieldsOf(r.get('sheet'));
            WCF_Roadmap_Item__c i;
            List<Object> changed;
            if (r.get('id') == null) {
                // Somebody added it meanwhile, or this is the same press again.
                if (there.contains(itemKey(kind, code).toLowerCase())) how = 'stale';
                else { i = fresh(kind, code); apply(i, put); how = 'added'; }
            } else {
                i = known.get(idOf(r.get('id')));
                if (i == null || i.Off__c || i.Item_Key__c.toLowerCase() != itemKey(kind, code).toLowerCase() || r.get('seen') != stamp(i.LastModifiedDate)) { i = null; how = 'stale'; }
                else { changed = apply(i, put); how = changed.isEmpty() ? 'noted' : 'changed'; }
            }
            done.add(new Map<String, Object>{ 'kind' => kind, 'code' => code, 'how' => how });
            if (i == null) continue;
            i.From_Workbook__c = pack(sheet);
            lines.add(i);
            if (how != 'noted') wrote.add(new Map<String, Object>{ 'item' => i, 'what' => how == 'added' ? 'add' : 'change', 'changed' => changed });
        }
        SYS.put(lines);
        List<SObject> changes = new List<SObject>();
        for (Map<String, Object> w : wrote) changes.add(change((WCF_Roadmap_Item__c) w.get('item'), (String) w.get('what'), (List<Object>) w.get('changed'), null, true, null));
        SYS.put(changes);
        return new Map<String, Object>{ 'done' => done };
    }

    static WCF_Roadmap_Item__c fresh(String kind, Object code) {
        return new WCF_Roadmap_Item__c(Kind__c = kind, Code__c = codeOf(code), Item_Key__c = itemKey(kind, codeOf(code)), Off__c = false);
    }
    static WCF_Roadmap_Change__c change(WCF_Roadmap_Item__c i, String what, List<Object> changed, String note, Boolean book, String key) {
        return new WCF_Roadmap_Change__c(Item__c = i.Id, What__c = what, Fields__c = changed == null || changed.isEmpty() ? null : JSON.serialize(changed), Note__c = note, By_Workbook__c = book, Save_Key__c = key);
    }

    /** Puts these fields on the line, the others stay. Answers with what each said before and after. */
    static List<Object> apply(WCF_Roadmap_Item__c i, Map<String, String> put) {
        Map<String, Object> now = valuesOf(i);
        List<Object> changed = new List<Object>();
        for (String k : put.keySet()) {
            String was = (String) now.get(k), next = put.get(k);
            // equals, because == would call "abc" and "ABC" the same.
            if (was == null ? next == null : was.equals(next)) continue;
            changed.add(new Map<String, Object>{ 'key' => k, 'was' => was, 'now' => next });
            if (next == null) now.remove(k); else now.put(k, next);
        }
        if (now.get('title') == null) throw WCF_AppNextClass.stop(400, 'bad_request');
        for (String k : COLUMNS.keySet()) {
            String v = (String) now.remove(k);
            i.put(COLUMNS.get(k), k == 'due' ? (Object) dayOf(v) : v);
        }
        i.Details__c = pack(now);
        return changed;
    }
    static String pack(Object fields) {
        String s = JSON.serialize(fields);
        if (s.length() > DETAILS_MAX) throw WCF_AppNextClass.stop(400, 'too_long');
        return s;
    }

    // =========================== plumbing ===========================

    static void only(Map<String, Object> b, Set<String> keys) {
        if (!keys.containsAll(b.keySet())) throw WCF_AppNextClass.stop(400, 'bad_request');
    }
    static Map<String, String> fieldsOf(Object raw) {
        if (!(raw instanceof Map<String, Object>)) throw WCF_AppNextClass.stop(400, 'bad_request');
        Map<String, Object> given = (Map<String, Object>) raw;
        if (given.size() > FIELDS_MAX) throw WCF_AppNextClass.stop(400, 'bad_request');
        Map<String, String> out = new Map<String, String>();
        for (String k : given.keySet()) {
            if (!Pattern.matches('[a-z][A-Za-z0-9]{0,29}', k)) throw WCF_AppNextClass.stop(400, 'bad_request');
            String v = words(given.get(k), k == 'status' ? 40 : COLUMNS.containsKey(k) ? 255 : VALUE_MAX);
            if (k == 'due') dayOf(v);
            out.put(k, v);
        }
        return out;
    }
    /** A kind this person may see. Any other is answered the same way as one that doesn't exist. */
    static String kindOf(Object raw) {
        if (!(raw instanceof String) || !mine().contains((String) raw)) throw WCF_AppNextClass.stop(400, 'bad_request');
        return (String) raw;
    }
    static String codeOf(Object raw) {
        if (!(raw instanceof String) || !Pattern.matches('[A-Za-z0-9][A-Za-z0-9._-]{0,79}', (String) raw)) throw WCF_AppNextClass.stop(400, 'bad_request');
        return (String) raw;
    }
    static String itemKey(String kind, String code) { return kind + ':' + code; }
    static String words(Object raw, Integer max) {
        if (raw == null) return null;
        if (!(raw instanceof String) || ((String) raw).length() > max) throw WCF_AppNextClass.stop(400, 'bad_request');
        return String.isBlank((String) raw) ? null : ((String) raw).trim();
    }
    static Date dayOf(String s) {
        if (s == null) return null;
        Date d = null;
        if (Pattern.matches('20\\d{2}-\\d{2}-\\d{2}', s)) try { d = Date.valueOf(s); } catch (Exception e) { d = null; }
        if (d == null || String.valueOf(d) != s) throw WCF_AppNextClass.stop(400, 'bad_date');
        return d;
    }
    static String keyOf(Map<String, Object> b) {
        String key = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
        if (key == null) throw WCF_AppNextClass.stop(400, 'bad_request');
        return key;
    }
    static Id idOf(Object raw) {
        Id i = WCF_AppNextClass.toId(raw, WCF_Roadmap_Item__c.SObjectType);
        if (i == null) throw WCF_AppNextClass.stop(400, 'bad_id');
        return i;
    }
    /** Also which version of a line someone is looking at, so nobody saves over a change they haven't seen. */
    static String stamp(Datetime d) { return d == null ? null : d.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\''); }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapp/v1/roadmap/').removeEnd('/').toLowerCase();
    }

    /** The only code that touches the two objects. */
    without sharing class Rows {
        List<WCF_Roadmap_Item__c> all(Set<String> kinds) {
            return [SELECT Id, Kind__c, Code__c, Title__c, Lead__c, Status__c, Due_On__c, Details__c, From_Workbook__c, Off__c, LastModifiedDate,
                (SELECT Id, CreatedDate, CreatedBy.Name FROM Changes__r ORDER BY CreatedDate DESC, Id DESC LIMIT 1)
                FROM WCF_Roadmap_Item__c WHERE Kind__c IN :kinds ORDER BY Kind__c, Code__c LIMIT :MOST];
        }
        WCF_Roadmap_Item__c one(Id id, Set<String> kinds) {
            List<WCF_Roadmap_Item__c> is = [SELECT Id, Kind__c, Code__c, Title__c, Lead__c, Status__c, Due_On__c, Details__c, Off__c, LastModifiedDate,
                (SELECT Id, CreatedDate, CreatedBy.Name FROM Changes__r ORDER BY CreatedDate DESC, Id DESC LIMIT 1)
                FROM WCF_Roadmap_Item__c WHERE Id = :id AND Kind__c IN :kinds];
            if (is.isEmpty()) throw WCF_AppNextClass.stop(404, 'not_found');
            return is[0];
        }
        List<WCF_Roadmap_Change__c> history(Id item) {
            return [SELECT Id, What__c, By_Workbook__c, Fields__c, Note__c, CreatedDate, CreatedBy.Name FROM WCF_Roadmap_Change__c WHERE Item__c = :item ORDER BY CreatedDate DESC, Id DESC LIMIT :HISTORY];
        }
        /** Held while they are changed, so two people can't change one at the same moment. */
        List<WCF_Roadmap_Item__c> held(Set<Id> ids, Set<String> kinds) {
            return [SELECT Id, Kind__c, Code__c, Item_Key__c, Title__c, Lead__c, Status__c, Due_On__c, Details__c, Off__c, LastModifiedDate FROM WCF_Roadmap_Item__c WHERE Id IN :ids AND Kind__c IN :kinds FOR UPDATE];
        }
        List<WCF_Roadmap_Item__c> at(Set<String> itemKeys) { return [SELECT Id, Item_Key__c FROM WCF_Roadmap_Item__c WHERE Item_Key__c IN :itemKeys]; }
        List<WCF_Roadmap_Item__c> byKey(String key) { return [SELECT Id FROM WCF_Roadmap_Item__c WHERE Save_Key__c = :key]; }
        List<WCF_Roadmap_Change__c> changeByKey(String key) { return [SELECT Id, Item__c FROM WCF_Roadmap_Change__c WHERE Save_Key__c = :key]; }
        Datetime lastBook() {
            List<WCF_Roadmap_Change__c> cs = [SELECT CreatedDate FROM WCF_Roadmap_Change__c WHERE By_Workbook__c = true ORDER BY CreatedDate DESC LIMIT 1];
            return cs.isEmpty() ? null : cs[0].CreatedDate;
        }
        void put(List<SObject> rs) {
            List<SObject> made = new List<SObject>(), had = new List<SObject>();
            for (SObject r : rs) (r.Id == null ? made : had).add(r);
            insert made;
            update had;
        }
    }
}
