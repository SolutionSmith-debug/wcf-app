/**
 * WCF_AppGrantAnswers: the facts about WCF that grant forms ask for most, kept up to date in one place, each with where it came from (Seth,
 * Dec 31 2026: "we don't need the grant tab to be filling out any. We just need the information"). It applies for nothing and writes to no funder.
 *
 *   GET  /services/apexrest/wcfapp/v1/grant-answers/now           the numbers counted from WCF's own records right now (WCF_GrantFacts)
 *   GET  /services/apexrest/wcfapp/v1/grant-answers/results       the Resiliency Program's check-in results alone, for their own page
 *   GET  /services/apexrest/wcfapp/v1/grant-answers/list          the newest version of every answer
 *   GET  /services/apexrest/wcfapp/v1/grant-answers/earlier?key=  the earlier versions of one, newest first
 *   POST .../save {key, part, question, answer, short, source, asOf, note, check, confirmed, seen, press}   confirmed: this person says it is right today
 *   POST .../off  {key, seen}   a question someone added comes off the list
 *
 * Who: the Development role (WCF_AppDevelopment.allowed). No permission set opens the object, so the inner class reads and writes it in
 * system mode, after that check. A save adds a version and changes nothing in the earlier ones, except that they stop being the newest:
 * Current_Key__c is on the newest one only, and Salesforce keeps it unique, so two people can't both save the newest. Nothing is deleted.
 * Never an agent tool. Contract mirrored in the app's worker/grant-answers.ts; the questions themselves are in src/lib/grant-answers.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/grant-answers/*')
global with sharing class WCF_AppGrantAnswers {
    static final Set<String> PARTS = new Set<String>{ 'org', 'contact', 'work', 'results', 'money', 'people', 'papers' };
    static final Integer MOST = 400, EARLIER = 50;
    static final Rows SYS = new Rows();

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (!WCF_AppDevelopment.allowed()) throw WCF_AppNextClass.stop(403, 'forbidden');
            String r = route(req);
            if (r == 'now' || r == 'results') {
                WCF_AppNextClass.send(200, r == 'now' ? WCF_GrantFacts.now() : WCF_GrantFacts.measured());
                return;
            }
            List<WCF_Grant_Answer__c> found;
            if (r == 'list') found = SYS.newest();
            else if (r == 'earlier') found = SYS.earlier(keyOf(req.params.get('key')));
            else throw WCF_AppNextClass.stop(404, 'not_found');
            List<Object> out = new List<Object>();
            for (WCF_Grant_Answer__c a : found) out.add(told(a));
            WCF_AppNextClass.send(200, new Map<String, Object>{ 'answers' => out });
        } catch (Exception e) { WCF_AppNextClass.failed('grant-answers GET', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            if (!WCF_AppDevelopment.allowed()) throw WCF_AppNextClass.stop(403, 'forbidden');
            String r = route(req);
            Map<String, Object> b = WCF_AppNextClass.body(req);
            if (r == 'save') WCF_AppNextClass.send(200, new Map<String, Object>{ 'answer' => told(SYS.one(save(b))) });
            else if (r == 'off') {
                off(b);
                WCF_AppNextClass.send(200, new Map<String, Object>{ 'ok' => true });
            } else throw WCF_AppNextClass.stop(404, 'not_found');
        } catch (DmlException e) {
            Database.rollback(sp);
            // Someone else saved the same answer at the same moment.
            WCF_AppNextClass.failed('grant-answers POST', e.getDmlType(0) == StatusCode.DUPLICATE_VALUE ? (Exception) WCF_AppNextClass.stop(409, 'changed') : e);
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_AppNextClass.failed('grant-answers POST', e);
        }
    }

    static Map<String, Object> told(WCF_Grant_Answer__c a) {
        return new Map<String, Object>{ 'id' => a.Id, 'key' => a.Question_Key__c, 'part' => a.Part__c, 'question' => a.Question__c, 'answer' => a.Answer__c, 'short' => a.Short_Answer__c, 'source' => a.Source__c,
            'asOf' => a.As_Of__c == null ? null : String.valueOf(a.As_Of__c), 'note' => a.Note__c, 'check' => a.Check_First__c, 'confirmed' => a.Confirmed__c, 'changedOn' => a.CreatedDate.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\''), 'changedBy' => a.CreatedBy.Name };
    }

    static Id save(Map<String, Object> b) {
        only(b, new Set<String>{ 'key', 'part', 'question', 'answer', 'short', 'source', 'asOf', 'note', 'check', 'confirmed', 'seen', 'press' });
        String key = keyOf(b.get('key')), press = WCF_SaveOnce.key(b.get('press'), UserInfo.getUserId());
        if (press == null || !(b.get('part') instanceof String) || !PARTS.contains((String) b.get('part'))) throw WCF_AppNextClass.stop(400, 'bad_request');
        List<WCF_Grant_Answer__c> had = SYS.byPress(press);
        if (!had.isEmpty()) return had[0].Id;
        WCF_Grant_Answer__c a = new WCF_Grant_Answer__c(Question_Key__c = key, Current_Key__c = key, Part__c = (String) b.get('part'), Question__c = words(b.get('question'), 160), Answer__c = words(b.get('answer'), 5000),
            Short_Answer__c = words(b.get('short'), 600), Source__c = words(b.get('source'), 255), As_Of__c = dayOf(b.get('asOf')), Note__c = words(b.get('note'), 600), Check_First__c = b.get('check') == true, Confirmed__c = b.get('confirmed') == true, Save_Key__c = press);
        if (a.Question__c == null) throw WCF_AppNextClass.stop(400, 'bad_request');
        // The next person has to be able to trust it.
        if (a.Answer__c != null && (a.Source__c == null || a.As_Of__c == null)) throw WCF_AppNextClass.stop(400, 'source_needed');
        // Only an answer can be right, and not while someone still has to check it.
        if (a.Confirmed__c && (a.Answer__c == null || a.Check_First__c)) throw WCF_AppNextClass.stop(400, 'bad_request');
        retire(key, b.get('seen'));
        SYS.add(a);
        return a.Id;
    }

    static void off(Map<String, Object> b) {
        only(b, new Set<String>{ 'key', 'seen' });
        String key = keyOf(b.get('key'));
        if (!key.startsWith('own-') || b.get('seen') == null) throw WCF_AppNextClass.stop(400, 'bad_request');
        retire(key, b.get('seen'));
    }

    /** The version on the person's screen stops being the newest. Another one there means that someone changed it since. */
    static void retire(String key, Object seen) {
        WCF_Grant_Answer__c was = SYS.held(key);
        Id mine = seen == null ? null : WCF_AppNextClass.toId(seen, WCF_Grant_Answer__c.SObjectType);
        if ((was == null ? null : was.Id) != mine || (seen != null && mine == null)) throw WCF_AppNextClass.stop(409, 'changed');
        if (was != null) SYS.retire(was);
    }

    static void only(Map<String, Object> b, Set<String> keys) {
        if (!keys.containsAll(b.keySet())) throw WCF_AppNextClass.stop(400, 'bad_request');
    }
    static String keyOf(Object raw) {
        if (!(raw instanceof String) || !Pattern.matches('[a-z0-9][a-z0-9.-]{1,39}', (String) raw)) throw WCF_AppNextClass.stop(400, 'bad_request');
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
        if (raw instanceof String && Pattern.matches('(19|20)\\d{2}-\\d{2}-\\d{2}', (String) raw)) try { d = Date.valueOf((String) raw); } catch (Exception e) { d = null; }
        if (d == null || String.valueOf(d) != (String) raw || d > WCF_AppApi.todayEt()) throw WCF_AppNextClass.stop(400, 'bad_date');
        return d;
    }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapp/v1/grant-answers/').removeEnd('/').toLowerCase();
    }

    /** The only code that touches the object. */
    without sharing class Rows {
        List<WCF_Grant_Answer__c> newest() {
            return [SELECT Id, Question_Key__c, Part__c, Question__c, Answer__c, Short_Answer__c, Source__c, As_Of__c, Note__c, Check_First__c, Confirmed__c, CreatedDate, CreatedBy.Name
                FROM WCF_Grant_Answer__c WHERE Current_Key__c != null ORDER BY Current_Key__c LIMIT :MOST];
        }
        List<WCF_Grant_Answer__c> earlier(String key) {
            return [SELECT Id, Question_Key__c, Part__c, Question__c, Answer__c, Short_Answer__c, Source__c, As_Of__c, Note__c, Check_First__c, Confirmed__c, CreatedDate, CreatedBy.Name
                FROM WCF_Grant_Answer__c WHERE Question_Key__c = :key AND Current_Key__c = null ORDER BY CreatedDate DESC, Id DESC LIMIT :EARLIER];
        }
        WCF_Grant_Answer__c one(Id id) {
            return [SELECT Id, Question_Key__c, Part__c, Question__c, Answer__c, Short_Answer__c, Source__c, As_Of__c, Note__c, Check_First__c, Confirmed__c, CreatedDate, CreatedBy.Name FROM WCF_Grant_Answer__c WHERE Id = :id];
        }
        /** Held while it is changed, so two people can't change it at the same moment. */
        WCF_Grant_Answer__c held(String key) {
            List<WCF_Grant_Answer__c> found = [SELECT Id FROM WCF_Grant_Answer__c WHERE Current_Key__c = :key FOR UPDATE];
            return found.isEmpty() ? null : found[0];
        }
        List<WCF_Grant_Answer__c> byPress(String press) { return [SELECT Id FROM WCF_Grant_Answer__c WHERE Save_Key__c = :press]; }
        void add(WCF_Grant_Answer__c a) { insert a; }
        void retire(WCF_Grant_Answer__c a) { update new WCF_Grant_Answer__c(Id = a.Id, Current_Key__c = null); }
    }
}
