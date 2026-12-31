/**
 * WCF_MemberDogHealth: a dog handler's "Health and travel" page in the WCF web app.
 *
 *   GET  /services/apexrest/wcfmemberdoghealth/v1/health?contact=<Contact Id>   their dogs, each dog's heats, and the shots,
 *                                                                               licenses, lab results and travel forms they sent
 *   POST /services/apexrest/wcfmemberdoghealth/v1/heat         {contact, dog, on, signs, note}   first signs of a heat
 *   POST /services/apexrest/wcfmemberdoghealth/v1/heat/change  {contact, heat, on, signs, note}   one they marked, put right
 *   POST /services/apexrest/wcfmemberdoghealth/v1/heat/remove  {contact, heat}    one they marked, taken off for good
 *   POST /services/apexrest/wcfmemberdoghealth/v1/tests        {contact, upload, tests: [{test, result, unit, low, high}]}   what a lab result
 *                                                                               they sent was tested for (replaces the list)
 *   GET  /services/apexrest/wcfmemberdoghealth/v1/feeding?contact=<Contact Id>  the feeding tracker they keep for each of their dogs
 *   POST /services/apexrest/wcfmemberdoghealth/v1/feeding/plan | day | day/remove | entry | entry/remove | done | supplies | ask   {contact, dog, ...}   see WCF_DogFeeding
 *
 * The same rules as WCF_MemberHandler, whose refs and uploads it works with: run by the one member service user (permission
 * set WCF_Member_Service), "without sharing" on purpose, the Contact from the member's own session, only dogs on a Pending
 * or Active placement, and every answer names the Contact it is for. A heat another handler or staff marked shows its day
 * only, never who marked it or the note. Papers are the ones this person sent. A lab line keeps
 * the range printed on that paper, and nothing says what a result means. A dog's DNA report comes without its number or what it
 * says about the parents.
 * Contract mirrored in the app's worker/dog-health.ts.
 */
@RestResource(urlMapping='/wcfmemberdoghealth/v1/*')
global without sharing class WCF_MemberDogHealth {
    public static final Integer TESTS_MAX = WCF_Labs.LINES_MAX;
    static final Set<String> PAPER_KINDS = new Set<String>{ 'Vaccination record', 'License or registration', 'Lab result', 'DNA report', 'Travel form' };

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            if (r != 'health' && r != 'feeding') throw WCF_MemberHandler.fail(404, 'not_found');
            Id cid = WCF_MemberHandler.who(req.params.get('contact')).Id;
            send(200, r == 'feeding' ? feeding(cid) : health(cid));
        } catch (WCF_MemberHandler.StopException s) {
            send(s.status, err(s.code));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberDogHealth ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            Map<String, Object> b = body(req);
            Id cid = WCF_MemberHandler.who(str(b.get('contact'))).Id;
            String r = route(req);
            if (r.startsWith('feeding/')) {
                Id dogId = WCF_MemberHandler.theirDog(cid, str(b.get('dog')));
                if (r == 'feeding/plan') WCF_DogFeeding.savePlan(dogId, cid, b);
                else if (r == 'feeding/day') WCF_DogFeeding.saveDay(dogId, cid, b);
                else if (r == 'feeding/day/remove') WCF_DogFeeding.removeDay(dogId, cid, b);
                else if (r == 'feeding/entry') WCF_DogFeeding.addEntry(dogId, cid, b);
                else if (r == 'feeding/entry/remove') WCF_DogFeeding.removeEntry(dogId, cid, b);
                else if (r == 'feeding/done') WCF_DogFeeding.done(dogId, cid, b);
                else if (r == 'feeding/supplies') WCF_DogFeeding.saveSupplies(dogId, cid, b);
                else if (r == 'feeding/ask') WCF_DogFeeding.ask(dogId, cid, b);
                else throw WCF_MemberHandler.fail(404, 'not_found');
                send(200, feeding(cid));
                return;
            }
            if (r == 'heat') WCF_DogHealth.addHeat(WCF_MemberHandler.theirDog(cid, str(b.get('dog'))), cid, str(b.get('on')), b.get('signs'), str(b.get('note')));
            else if (r == 'heat/remove') WCF_DogHealth.removeHeat(theirHeat(cid, b.get('heat')));
            else if (r == 'heat/change') WCF_DogHealth.changeHeat(theirHeat(cid, b.get('heat')), str(b.get('on')), b.get('signs'), str(b.get('note')));
            else if (r == 'tests') saveTests(cid, b);
            else throw WCF_MemberHandler.fail(404, 'not_found');
            send(200, health(cid));
        } catch (WCF_MemberHandler.StopException s) {
            Database.rollback(sp);
            send(s.status, err(s.code));
        } catch (WCF_DogHealth.NoException n) {
            Database.rollback(sp);
            send(400, err(n.code));
        } catch (Exception e) {
            Database.rollback(sp);
            System.debug(LoggingLevel.ERROR, 'WCF_MemberDogHealth ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    static Map<String, Object> health(Id cid) {
        Set<Id> dogIds = new Set<Id>();
        for (Placement__c p : WCF_MemberHandler.placements(cid)) dogIds.add(p.Dog__c);
        List<Object> dogs = new List<Object>(), heats = new List<Object>(), papers = new List<Object>();
        Map<Id, WCF_Dog_DNA__c> dna = new Map<Id, WCF_Dog_DNA__c>();
        for (WCF_Dog_DNA__c r : [SELECT Dog__c, Tested_On__c, Lab__c, Breeds__c, Markers__c, Inbreeding__c FROM WCF_Dog_DNA__c WHERE Dog__c IN :dogIds]) dna.put(r.Dog__c, r);
        for (Dog__c d : [SELECT Id, Name, Sex__c FROM Dog__c WHERE Id IN :dogIds ORDER BY Name])
            dogs.add(new Map<String, Object>{ 'id' => d.Id, 'name' => String.isBlank(d.Name) ? 'Your dog' : d.Name, 'sex' => d.Sex__c, 'dna' => WCF_DogHealth.dna(dna.get(d.Id), false) });
        for (WCF_Dog_Heat__c h : [SELECT Id, Dog__c, Handler__c, First_Signs_On__c, Signs__c, Note__c FROM WCF_Dog_Heat__c
                WHERE Dog__c IN :dogIds ORDER BY First_Signs_On__c DESC LIMIT 200]) {
            Boolean mine = h.Handler__c == cid;
            heats.add(new Map<String, Object>{ 'id' => h.Id, 'dogId' => h.Dog__c, 'on' => WCF_DogHealth.ymd(h.First_Signs_On__c), 'mine' => mine,
                'signs' => mine ? WCF_DogHealth.parts(h.Signs__c) : new List<String>(), 'note' => mine ? h.Note__c : null });
        }
        for (WCF_Handler_Upload__c u : [SELECT Id, Dog__c, Category__c, Taken_On__c, Due_On__c, Due_For__c, File_Name__c, CreatedDate,
                (SELECT Tested_For__c, Result__c, Unit__c, Low__c, High__c FROM WCF_Dog_Tests__r ORDER BY Line__c, Name) FROM WCF_Handler_Upload__c
                WHERE Handler__c = :cid AND Dog__c IN :dogIds AND Kind__c = 'Dog document' AND Category__c IN :PAPER_KINDS
                ORDER BY Taken_On__c DESC NULLS LAST, CreatedDate DESC LIMIT 200])
            papers.add(new Map<String, Object>{ 'id' => u.Id, 'dogId' => u.Dog__c, 'category' => u.Category__c, 'takenOn' => WCF_DogHealth.ymd(u.Taken_On__c),
                'dueOn' => WCF_DogHealth.ymd(u.Due_On__c), 'dueFor' => u.Due_For__c, 'fileName' => u.File_Name__c, 'tests' => WCF_DogHealth.tests(u.WCF_Dog_Tests__r) });
        return new Map<String, Object>{ 'contactId' => cid, 'handler' => !dogIds.isEmpty(), 'dogs' => dogs, 'heats' => heats, 'papers' => papers };
    }

    /** Only what this person filled in, for a dog they have now: never an earlier handler's, or WCF's own. */
    static Map<String, Object> feeding(Id cid) {
        List<Object> dogs = new List<Object>();
        Set<Id> seen = new Set<Id>();
        Set<String> foods = new Set<String>();
        for (Placement__c p : WCF_MemberHandler.placements(cid)) {
            if (!seen.add(p.Dog__c)) continue;
            Map<String, Object> m = WCF_DogFeeding.book(p.Dog__c, cid, false);
            foods.addAll(WCF_DogFeeding.foodsIn(m));
            m.put('id', p.Dog__c);
            m.put('name', String.isBlank(p.Dog__r?.Name) ? 'Your dog' : p.Dog__r.Name);
            dogs.add(m);
        }
        return new Map<String, Object>{ 'contactId' => cid, 'handler' => !dogs.isEmpty(), 'dogs' => dogs, 'foods' => dogs.isEmpty() ? new List<Object>() : WCF_DogFoods.toPick(foods) };
    }

    /** A heat they marked, for a dog they have now. Whether staff have seen it makes no difference (Seth, Dec 24 2026). */
    static Id theirHeat(Id cid, Object raw) {
        Id hid = WCF_DogHealth.idOf(raw, WCF_Dog_Heat__c.SObjectType);
        List<WCF_Dog_Heat__c> hs = [SELECT Id, Dog__c FROM WCF_Dog_Heat__c WHERE Id = :hid AND Handler__c = :cid FOR UPDATE];
        if (hid == null || hs.isEmpty()) throw WCF_MemberHandler.fail(404, 'not_found');
        WCF_MemberHandler.theirDog(cid, hs[0].Dog__c);
        return hid;
    }

    /** The lines on one lab result they sent. The whole list is replaced, so taking a line off the page takes it off here. */
    static void saveTests(Id cid, Map<String, Object> b) {
        Id uid = WCF_DogHealth.idOf(b.get('upload'), WCF_Handler_Upload__c.SObjectType);
        List<WCF_Handler_Upload__c> us = [SELECT Id, Category__c FROM WCF_Handler_Upload__c WHERE Id = :uid AND Handler__c = :cid AND Kind__c = 'Dog document' FOR UPDATE];
        if (uid == null || us.isEmpty()) throw WCF_MemberHandler.fail(404, 'not_found');
        if (us[0].Category__c != 'Lab result' || !(b.get('tests') instanceof List<Object>)) throw WCF_MemberHandler.fail(400, 'bad_request');
        List<Object> rows = (List<Object>) b.get('tests');
        if (rows.size() > TESTS_MAX) throw WCF_MemberHandler.fail(400, 'bad_request');
        List<WCF_Dog_Test__c> fresh = new List<WCF_Dog_Test__c>();
        for (Object o : rows) {
            WCF_Dog_Test__c t = new WCF_Dog_Test__c(Upload__c = uid);
            if (!WCF_Labs.fill(t, o, fresh.size() + 1)) throw WCF_MemberHandler.fail(400, 'bad_request');
            fresh.add(t);
        }
        delete [SELECT Id FROM WCF_Dog_Test__c WHERE Upload__c = :uid];
        insert fresh;
    }

    static String str(Object o) { return o instanceof String ? (String) o : null; }
    static Map<String, Object> body(RestRequest req) {
        try {
            Object o = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            if (o instanceof Map<String, Object>) return (Map<String, Object>) o;
        } catch (Exception e) { throw WCF_MemberHandler.fail(400, 'bad_request'); }
        throw WCF_MemberHandler.fail(400, 'bad_request');
    }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfmemberdoghealth/v1/').removeEnd('/').toLowerCase();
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
