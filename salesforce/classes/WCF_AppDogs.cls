/**
 * WCF_AppDogs: every dog, for staff in the WCF web app. The list, one dog's page and its family.
 *
 *   GET  /services/apexrest/wcfappdogs/v1/dogs           every dog, who has it now, its litter and parents, and each female's heats
 *   GET  /services/apexrest/wcfappdogs/v1/dog?id=        one dog: facts, handlers, heats, papers with lab results, family
 *   GET  /services/apexrest/wcfappdogs/v1/training?id=   one dog's evaluations, training, commands, training log and its handlers' modules
 *   GET  /services/apexrest/wcfappdogs/v1/labs           every lab paper with its lines typed in, newest first
 *   GET  /services/apexrest/wcfappdogs/v1/handbook       WCF's nutrition handbook, for whoever sees the dogs (WCF_DogHandbook)
 *   GET  /services/apexrest/wcfappdogs/v1/handbook/file?file=   the same as a PDF, or its tracker workbook
 *   GET  /services/apexrest/wcfappdogs/v1/feeding?id=    one dog's feeding tracker: WCF's own, and what each handler kept (WCF_DogFeeding)
 *   POST /services/apexrest/wcfappdogs/v1/feeding/plan | day | day/remove | entry | entry/remove | done | supplies   {dog, ...}   WCF's own only, never a handler's
 *   POST /services/apexrest/wcfappdogs/v1/feeding/review  {dog, handler, copy, decision, note, vet, vetOn, label}   what WCF says about a
 *                                                         handler's plan, or its own (handler null). Never about one's own dog
 *   GET  /services/apexrest/wcfappdogs/v1/feedings       where each placed dog's feeding plan stands, and when its log was last filled in
 *   GET  /services/apexrest/wcfappdogs/v1/foods          the library of dog foods, with each one's history (WCF_DogFoods)
 *   POST /services/apexrest/wcfappdogs/v1/foods          {ref, version, was, status, label}   one food, added or changed
 *   POST /services/apexrest/wcfappdogs/v1/dna            {dog, testedOn, lab, reportNumber, breeds, markers, inbreeding, father, mother}
 *   POST /services/apexrest/wcfappdogs/v1/dna/remove     {dog}
 *   POST /services/apexrest/wcfappdogs/v1/heat           {dog, on, signs, note}   a heat staff saw or were told about
 *   POST /services/apexrest/wcfappdogs/v1/heat/seen      {heat}                   "I've seen it": it leaves Everything waiting
 *   POST /services/apexrest/wcfappdogs/v1/heat/remove    {heat}                   any of them, also one a handler marked by mistake
 *   POST /services/apexrest/wcfappdogs/v1/parents        {dog, sire, dam}         the parents of the dog's whole litter
 *
 * Runs as the signed-in staff user: "with sharing" and every query in user mode, so their permission sets (WCF Handler
 * Uploads) decide what they see. Changes are for whoever holds the role that marks a heat seen; WCF_DogHealth and Writer then
 * write in system mode, because the role itself only reads. Family comes from the litters: a dog's parents are its litter's
 * Sire and Dam. Contract mirrored in the app's worker/dogs.ts.
 */
@RestResource(urlMapping='/wcfappdogs/v1/*')
global with sharing class WCF_AppDogs {
    public static final Set<String> HAS_IT = new Set<String>{ 'Pending', 'Active' };
    public class StopException extends Exception { public Integer status; public String code; }
    static StopException fail(Integer status, String code) { StopException s = new StopException(code); s.status = status; s.code = code; return s; }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            if (r == 'dogs') { send(200, dogs()); return; }
            if (r == 'labs') { send(200, labs()); return; }
            if (r == 'dog') { send(200, dog(theDog(req.params.get('id')))); return; }
            if (r == 'training') { send(200, training(theDog(req.params.get('id')))); return; }
            if (r == 'feeding') { send(200, feeding(theDog(req.params.get('id')))); return; }
            if (r == 'feedings') { send(200, feedings()); return; }
            if (r == 'foods') { send(200, foods()); return; }
            if (r == 'handbook') { maySee(); send(200, WCF_DogHandbook.book()); return; }
            if (r == 'handbook/file') { maySee(); sendHandbook(req.params.get('file')); return; }
            throw fail(404, 'not_found');
        } catch (StopException s) {
            send(s.status, err(s.code));
        } catch (QueryException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppDogs ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            if (!mayChange()) throw fail(403, 'forbidden');
            Map<String, Object> b = body(req);
            String r = route(req);
            Id dogId;
            if (r == 'foods') { WCF_DogFoods.save(b, UserInfo.getName()); send(200, foods()); return; }
            if (r.startsWith('feeding/')) {
                dogId = theDog(b.get('dog'));
                if (r == 'feeding/plan') WCF_DogFeeding.savePlan(dogId, null, b);
                else if (r == 'feeding/day') WCF_DogFeeding.saveDay(dogId, null, b);
                else if (r == 'feeding/day/remove') WCF_DogFeeding.removeDay(dogId, null, b);
                else if (r == 'feeding/entry') WCF_DogFeeding.addEntry(dogId, null, b);
                else if (r == 'feeding/entry/remove') WCF_DogFeeding.removeEntry(dogId, null, b);
                else if (r == 'feeding/done') WCF_DogFeeding.done(dogId, null, b);
                else if (r == 'feeding/supplies') WCF_DogFeeding.saveSupplies(dogId, null, b);
                else if (r == 'feeding/review') {
                    Id handler = b.get('handler') == null ? null : WCF_DogHealth.idOf(b.get('handler'), Contact.SObjectType);
                    if (b.get('handler') != null && handler == null) throw fail(400, 'bad_request');
                    if (WCF_AppSafety.isOwn(handler)) throw fail(400, 'own_record');
                    WCF_DogFeeding.review(dogId, handler, b, UserInfo.getName());
                }
                else throw fail(404, 'not_found');
                send(200, feeding(dogId));
                return;
            }
            if (r == 'heat') {
                dogId = theDog(b.get('dog'));
                WCF_DogHealth.addHeat(dogId, null, str(b.get('on')), b.get('signs'), str(b.get('note')));
            } else if (r == 'heat/seen') {
                WCF_Dog_Heat__c h = theHeat(b.get('heat'));
                dogId = h.Dog__c;
                if (!h.Seen_By_Staff__c) WCF_DogHealth.seen(h.Id);
            } else if (r == 'heat/remove') {
                WCF_Dog_Heat__c h = theHeat(b.get('heat'));
                dogId = h.Dog__c;
                WCF_DogHealth.removeHeat(h.Id);
            } else if (r == 'parents') {
                dogId = theDog(b.get('dog'));
                new Writer().setParents(dogId, b.get('sire') == null ? null : theDog(b.get('sire')), b.get('dam') == null ? null : theDog(b.get('dam')));
            } else if (r == 'dna') {
                dogId = theDog(b.get('dog'));
                WCF_DogHealth.saveDna(dogId, b);
            } else if (r == 'dna/remove') {
                dogId = theDog(b.get('dog'));
                WCF_DogHealth.removeDna(dogId);
            } else throw fail(404, 'not_found');
            send(200, dog(dogId));
        } catch (StopException s) {
            Database.rollback(sp);
            send(s.status, err(s.code));
        } catch (WCF_DogHealth.NoException n) {
            Database.rollback(sp);
            send(400, err(n.code));
        } catch (QueryException e) {
            Database.rollback(sp);
            send(403, err('forbidden'));
        } catch (Exception e) {
            Database.rollback(sp);
            System.debug(LoggingLevel.ERROR, 'WCF_AppDogs ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    public static Boolean mayChange() { return Schema.SObjectType.WCF_Dog_Heat__c.fields.Seen_By_Staff__c.isUpdateable(); }

    // =========================== the list ===========================
    static Map<String, Object> dogs() {
        Map<Id, Placement__c> withWhom = new Map<Id, Placement__c>();
        for (Placement__c p : [SELECT Dog__c, Recipient__c, Recipient__r.Name FROM Placement__c WHERE Placement_Status__c IN :HAS_IT AND Dog__c != null
                AND Recipient__c != null WITH USER_MODE ORDER BY Placement_Date__c ASC NULLS FIRST LIMIT 2000]) withWhom.put(p.Dog__c, p);
        List<Dog__c> ds = [SELECT Id, Name, Sex__c, Status__c, Breed__c, Date_of_Birth__c, Litter__c, Litter__r.Name, Litter__r.Sire__c, Litter__r.Dam__c FROM Dog__c WITH USER_MODE ORDER BY Name LIMIT 2000];
        Map<Id, List<Object>> heats = new Map<Id, List<Object>>();
        for (WCF_Dog_Heat__c h : [SELECT Id, Dog__c, First_Signs_On__c, Seen_By_Staff__c FROM WCF_Dog_Heat__c WHERE Dog__c != null WITH USER_MODE
                ORDER BY First_Signs_On__c DESC LIMIT 5000]) {
            if (!heats.containsKey(h.Dog__c)) heats.put(h.Dog__c, new List<Object>());
            heats.get(h.Dog__c).add(new Map<String, Object>{ 'id' => h.Id, 'on' => WCF_DogHealth.ymd(h.First_Signs_On__c), 'seen' => h.Seen_By_Staff__c });
        }
        List<Object> out = new List<Object>();
        for (Dog__c d : ds) {
            Placement__c p = withWhom.get(d.Id);
            Map<String, Object> m = facts(d);
            m.put('handlerId', p?.Recipient__c);
            m.put('handlerName', p?.Recipient__r?.Name);
            m.put('litter', d.Litter__r?.Name);
            m.put('litterId', d.Litter__c);
            m.put('sireId', d.Litter__r?.Sire__c);
            m.put('damId', d.Litter__r?.Dam__c);
            m.put('heats', heats.containsKey(d.Id) ? heats.get(d.Id) : new List<Object>());
            out.add(m);
        }
        return new Map<String, Object>{ 'dogs' => out, 'mayChange' => mayChange() };
    }

    static Map<String, Object> facts(Dog__c d) {
        return new Map<String, Object>{ 'id' => d.Id, 'name' => d.Name, 'sex' => d.Sex__c, 'status' => d.Status__c, 'breed' => d.Breed__c, 'bornOn' => WCF_DogHealth.etDay(d.Date_of_Birth__c) };
    }

    // =========================== one dog ===========================
    static Map<String, Object> dog(Id dogId) {
        Dog__c d = [SELECT Id, Name, Sex__c, Status__c, Breed__c, Date_of_Birth__c, Microchip_Number__c, Program_Dog_ID__c, Earlier_Names__c, Litter__c, Litter__r.Name, Litter__r.Date_of_Birth__c,
                Litter__r.Sire__c, Litter__r.Dam__c FROM Dog__c WHERE Id = :dogId WITH USER_MODE];
        Map<String, Object> m = facts(d);
        m.put('photo', WCF_DogPhoto.photoOf(dogId) != null);
        m.put('chip', d.Microchip_Number__c);
        m.put('programId', d.Program_Dog_ID__c);
        m.put('earlierNames', d.Earlier_Names__c);
        List<Object> handlers = new List<Object>(), heats = new List<Object>(), papers = new List<Object>();
        for (Placement__c p : [SELECT Recipient__c, Recipient__r.Name, Placement_Status__c, Placement_Date__c FROM Placement__c WHERE Dog__c = :dogId AND Recipient__c != null
                WITH USER_MODE ORDER BY Placement_Date__c DESC NULLS LAST LIMIT 20])
            handlers.add(new Map<String, Object>{ 'personId' => p.Recipient__c, 'name' => p.Recipient__r?.Name, 'status' => p.Placement_Status__c,
                'on' => WCF_DogHealth.ymd(p.Placement_Date__c), 'now' => HAS_IT.contains(p.Placement_Status__c) });
        for (WCF_Dog_Heat__c h : [SELECT Id, First_Signs_On__c, Signs__c, Note__c, Seen_By_Staff__c, Handler__c, Handler__r.Name FROM WCF_Dog_Heat__c WHERE Dog__c = :dogId
                WITH USER_MODE ORDER BY First_Signs_On__c DESC LIMIT 100])
            heats.add(new Map<String, Object>{ 'id' => h.Id, 'on' => WCF_DogHealth.ymd(h.First_Signs_On__c), 'signs' => WCF_DogHealth.parts(h.Signs__c), 'note' => h.Note__c,
                'seen' => h.Seen_By_Staff__c, 'byHandler' => h.Handler__r?.Name, 'byStaff' => h.Handler__c == null });
        List<WCF_Handler_Upload__c> us = [SELECT Id, Category__c, Taken_On__c, Due_On__c, Due_For__c, Handler_Note__c, Handler__r.Name, CreatedDate,
                (SELECT Tested_For__c, Result__c, Unit__c, Low__c, High__c FROM WCF_Dog_Tests__r ORDER BY Line__c, Name) FROM WCF_Handler_Upload__c
                WHERE Dog__c = :dogId AND Kind__c = 'Dog document' WITH USER_MODE ORDER BY Taken_On__c DESC NULLS LAST, CreatedDate DESC LIMIT 200];
        Map<Id, Id> docOf = new Map<Id, Id>();
        Set<Id> upIds = new Map<Id, WCF_Handler_Upload__c>(us).keySet();
        if (!upIds.isEmpty()) for (ContentDocumentLink l : [SELECT LinkedEntityId, ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId IN :upIds]) docOf.put(l.LinkedEntityId, l.ContentDocumentId);
        for (WCF_Handler_Upload__c u : us)
            papers.add(new Map<String, Object>{ 'id' => u.Id, 'category' => u.Category__c, 'takenOn' => WCF_DogHealth.ymd(u.Taken_On__c), 'dueOn' => WCF_DogHealth.ymd(u.Due_On__c),
                'dueFor' => u.Due_For__c, 'note' => u.Handler_Note__c, 'handlerName' => u.Handler__r?.Name, 'documentId' => docOf.get(u.Id), 'tests' => WCF_DogHealth.tests(u.WCF_Dog_Tests__r) });
        m.put('handlers', handlers);
        m.put('heats', heats);
        m.put('papers', papers);
        Map<String, Object> kin = family(d);
        m.put('family', kin);
        List<WCF_Dog_DNA__c> own = [SELECT Tested_On__c, Lab__c, Report_Number__c, Breeds__c, Markers__c, Inbreeding__c, Father_Match__c, Mother_Match__c FROM WCF_Dog_DNA__c
            WHERE Dog__c = :dogId WITH USER_MODE ORDER BY CreatedDate LIMIT 1];
        m.put('dna', own.isEmpty() ? null : WCF_DogHealth.dna(own[0], true));
        m.put('familyDna', familyDna(d, kin));
        m.put('mayChange', mayChange());
        return m;
    }

    // =========================== one dog's training record ===========================
    /** How many sessions the page gets: the newest. The totals beside them count every one. */
    @TestVisible static Integer SESSIONS_MAX = 300;

    /**
     * Everything on record about this dog's training, whoever had it at the time. A part this user's role doesn't open is null,
     * so the page can say so instead of "none". Never a score, a summary or who evaluated: those stay in Salesforce.
     */
    static Map<String, Object> training(Id dogId) {
        List<Object> evaluations, courses, handlers, levels = new List<Object>(), sessions = new List<Object>();
        if (Schema.SObjectType.Evaluation__c.isAccessible()) {
            evaluations = new List<Object>();
            for (Evaluation__c e : [SELECT Id, Evaluation_Type__c, Evaluation_Standard_Test_Name__c, Result__c, Restrictions_Conditions__c, Evaluation_Date__c, Expiration_Date__c FROM Evaluation__c
                    WHERE Dog__c = :dogId WITH USER_MODE ORDER BY Evaluation_Date__c DESC NULLS LAST, CreatedDate DESC LIMIT 100])
                evaluations.add(new Map<String, Object>{ 'id' => e.Id, 'kind' => e.Evaluation_Type__c, 'test' => e.Evaluation_Standard_Test_Name__c, 'result' => e.Result__c,
                    'conditions' => e.Restrictions_Conditions__c, 'on' => WCF_DogHealth.ymd(e.Evaluation_Date__c), 'until' => WCF_DogHealth.ymd(e.Expiration_Date__c) });
        }
        if (Schema.SObjectType.Training_Record__c.isAccessible()) {
            courses = new List<Object>();
            for (Training_Record__c t : [SELECT Id, Training_Type__c, Certification_Qualification__c, Certification_Date__c, Expiration_Date__c, Start_Date__c, End_Date__c, Hours__c FROM Training_Record__c
                    WHERE Dog__c = :dogId WITH USER_MODE ORDER BY Start_Date__c DESC NULLS LAST, CreatedDate DESC LIMIT 200])
                courses.add(new Map<String, Object>{ 'id' => t.Id, 'kind' => t.Training_Type__c, 'earned' => t.Certification_Qualification__c, 'earnedOn' => WCF_DogHealth.ymd(t.Certification_Date__c),
                    'until' => WCF_DogHealth.ymd(t.Expiration_Date__c), 'startedOn' => WCF_DogHealth.ymd(t.Start_Date__c), 'endedOn' => WCF_DogHealth.ymd(t.End_Date__c), 'hours' => t.Hours__c });
        }
        // Modules are the Handler training role's to see. WCF_Training reads in system mode, so the role is checked here.
        if (Schema.SObjectType.WCF_Module_Progress__c.isAccessible()) {
            handlers = new List<Object>();
            Set<Id> had = new Set<Id>();
            for (Placement__c p : [SELECT Recipient__c, Recipient__r.Name FROM Placement__c WHERE Dog__c = :dogId AND Recipient__c != null AND Placement_Status__c IN :HAS_IT
                    WITH USER_MODE ORDER BY Placement_Date__c DESC NULLS LAST LIMIT 5])
                if (had.add(p.Recipient__c)) handlers.add(new Map<String, Object>{ 'personId' => p.Recipient__c, 'name' => p.Recipient__r?.Name, 'modules' => modulesPassed(p.Recipient__c) });
        }
        Set<String> skills = new Set<String>();
        for (WCF_Command_Level__c l : [SELECT Skill__c, Percent__c, Set_On__c, Handler__r.Name FROM WCF_Command_Level__c WHERE Dog__c = :dogId
                WITH USER_MODE ORDER BY Set_On__c DESC, CreatedDate DESC LIMIT 2000])
            if (skills.add(l.Skill__c)) levels.add(new Map<String, Object>{ 'skill' => l.Skill__c, 'percent' => l.Percent__c, 'on' => WCF_DogHealth.etDay(l.Set_On__c), 'handlerName' => l.Handler__r?.Name });
        for (WCF_Practice_Session__c s : [SELECT Id, Practice_Date__c, Minutes__c, Skills__c, Handler_Note__c, Handler__r.Name, Start_Time__c, Time_Zone__c, Place__c, Place_Name__c, Temperature_F__c,
                Humidity__c, Dew_Point_F__c, Pressure_InHg__c, Wind_Mph__c, Wind_From__c, Sky__c, Weather_Station__c, Station_Miles__c, Weather_At__c FROM WCF_Practice_Session__c
                WHERE Dog__c = :dogId WITH USER_MODE ORDER BY Practice_Date__c DESC, CreatedDate DESC LIMIT :SESSIONS_MAX])
            sessions.add(new Map<String, Object>{ 'id' => s.Id, 'on' => WCF_DogHealth.ymd(s.Practice_Date__c), 'minutes' => s.Minutes__c, 'skills' => String.isBlank(s.Skills__c) ? new List<String>() : s.Skills__c.split(';'),
                'note' => s.Handler_Note__c, 'handlerName' => s.Handler__r?.Name, 'where' => WCF_PracticePlace.out(s) });
        AggregateResult every = [SELECT COUNT(Id) n, SUM(Minutes__c) minutes, MIN(Practice_Date__c) firstOn, MAX(Practice_Date__c) lastOn FROM WCF_Practice_Session__c WHERE Dog__c = :dogId WITH USER_MODE];
        return new Map<String, Object>{
            'dogId' => dogId, 'evaluations' => evaluations, 'courses' => courses, 'handlers' => handlers, 'levels' => levels, 'sessions' => sessions,
            'logged' => new Map<String, Object>{ 'sessions' => every.get('n'), 'minutes' => every.get('minutes'), 'first' => WCF_DogHealth.ymd((Date) every.get('firstOn')), 'last' => WCF_DogHealth.ymd((Date) every.get('lastOn')) }
        };
    }
    static List<Object> modulesPassed(Id person) {
        List<Object> out = new List<Object>();
        WCF_Training.Person who = WCF_Training.load(person);
        for (WCF_Training_Module__c m : who.modules) {
            WCF_Quiz_Attempt__c q = who.passedTry(m);
            if (q == null) continue;
            WCF_Module_Progress__c g = who.progress.get(m.Id);
            out.add(new Map<String, Object>{ 'n' => m.Number__c.intValue(), 'title' => m.Title__c, 'passedOn' => g != null && g.Passed_On__c != null ? String.valueOf(g.Passed_On__c).left(10) : WCF_DogHealth.etDay(q.Submitted_At__c),
                'signedOn' => who.ackSigned(m) ? WCF_DogHealth.etDay(g.Ack_At__c) : null });
        }
        return out;
    }

    /** Lab papers with their lines, for every dog. Papers nobody typed the lines of stay on the dog's own page. */
    static Map<String, Object> labs() {
        List<Object> rows = new List<Object>();
        for (WCF_Handler_Upload__c u : [SELECT Id, Dog__c, Dog__r.Name, Handler__r.Name, Taken_On__c, (SELECT Tested_For__c, Result__c, Unit__c, Low__c, High__c FROM WCF_Dog_Tests__r ORDER BY Line__c, Name)
                FROM WCF_Handler_Upload__c WHERE Kind__c = 'Dog document' AND Category__c = 'Lab result' AND Dog__c != null AND Id IN (SELECT Upload__c FROM WCF_Dog_Test__c)
                WITH USER_MODE ORDER BY Taken_On__c DESC NULLS LAST, CreatedDate DESC LIMIT 200])
            rows.add(new Map<String, Object>{ 'id' => u.Id, 'dogId' => u.Dog__c, 'dogName' => u.Dog__r?.Name, 'handlerName' => u.Handler__r?.Name, 'takenOn' => WCF_DogHealth.ymd(u.Taken_On__c), 'tests' => WCF_DogHealth.tests(u.WCF_Dog_Tests__r) });
        return new Map<String, Object>{ 'rows' => rows };
    }

    // =========================== the feeding tracker ===========================
    /** What a handler typed for prices is theirs: their supply list never leaves here. */
    static Map<String, Object> feeding(Id dogId) {
        if (!Schema.SObjectType.WCF_Feeding_Plan__c.isAccessible() || !Schema.SObjectType.WCF_Feeding_Day__c.isAccessible()) throw fail(403, 'forbidden');
        Dog__c d = [SELECT Id, Name FROM Dog__c WHERE Id = :dogId WITH USER_MODE];
        Set<Id> now = new Set<Id>();
        for (Placement__c p : [SELECT Recipient__c FROM Placement__c WHERE Dog__c = :dogId AND Placement_Status__c IN :HAS_IT AND Recipient__c != null WITH USER_MODE LIMIT 20]) now.add(p.Recipient__c);
        List<Object> handlers = new List<Object>();
        Set<String> named = new Set<String>();
        for (Contact k : WCF_DogFeeding.keepers(dogId)) {
            Map<String, Object> m = WCF_DogFeeding.book(dogId, k.Id, true);
            named.addAll(WCF_DogFeeding.foodsIn(m));
            m.remove('supplies');
            m.putAll(new Map<String, Object>{ 'personId' => k.Id, 'name' => k.Name, 'now' => now.contains(k.Id), 'own' => WCF_AppSafety.isOwn(k.Id) });
            handlers.add(m);
        }
        Map<String, Object> ours = WCF_DogFeeding.book(dogId, null, true);
        named.addAll(WCF_DogFeeding.foodsIn(ours));
        return new Map<String, Object>{ 'id' => d.Id, 'name' => d.Name, 'mayChange' => mayChange(), 'wcf' => ours, 'handlers' => handlers, 'foods' => WCF_DogFoods.toPick(named) };
    }

    static Map<String, Object> foods() {
        if (!Schema.SObjectType.WCF_Dog_Food__c.isAccessible()) throw fail(403, 'forbidden');
        return new Map<String, Object>{ 'mayChange' => mayChange(), 'foods' => WCF_DogFoods.all() };
    }

    static final Integer LOG_LOOK_DAYS = 90;
    /** One line for each dog and whoever has it now, and for a dog nobody has that WCF keeps a plan for. No amounts: a plan opens for that. */
    static Map<String, Object> feedings() {
        if (!Schema.SObjectType.WCF_Feeding_Plan__c.isAccessible() || !Schema.SObjectType.WCF_Feeding_Day__c.isAccessible()) throw fail(403, 'forbidden');
        Map<String, Map<String, Object>> rows = new Map<String, Map<String, Object>>();
        Set<Id> placed = new Set<Id>(), dogs = new Set<Id>();
        for (Placement__c p : [SELECT Dog__c, Dog__r.Name, Recipient__c, Recipient__r.Name FROM Placement__c WHERE Placement_Status__c IN :HAS_IT AND Dog__c != null AND Recipient__c != null
                WITH USER_MODE ORDER BY Dog__r.Name LIMIT 1000]) {
            placed.add(p.Dog__c);
            rows.put(p.Dog__c + '|' + p.Recipient__c, new Map<String, Object>{ 'dogId' => p.Dog__c, 'dog' => p.Dog__r?.Name, 'handlerId' => p.Recipient__c, 'handler' => p.Recipient__r?.Name, 'own' => WCF_AppSafety.isOwn(p.Recipient__c) });
        }
        // The newest plan of each, and then only those plans' own words.
        Map<Id, String> newest = new Map<Id, String>();
        Set<String> done = new Set<String>();
        for (WCF_Feeding_Plan__c p : [SELECT Id, Dog__c, Dog__r.Name, Handler__c, Starts_On__c, Review__c, Asked_On__c, Main_Food_Grams__c FROM WCF_Feeding_Plan__c WHERE Dog__c != null
                WITH USER_MODE ORDER BY Starts_On__c DESC, CreatedDate DESC LIMIT 5000]) {
            String key = p.Dog__c + '|' + p.Handler__c;
            if (!done.add(key)) continue;
            if (p.Handler__c == null && !placed.contains(p.Dog__c)) rows.put(key, new Map<String, Object>{ 'dogId' => p.Dog__c, 'dog' => p.Dog__r?.Name, 'own' => false });
            if (!rows.containsKey(key)) continue;
            newest.put(p.Id, key);
            rows.get(key).putAll(new Map<String, Object>{ 'startsOn' => WCF_DogHealth.ymd(p.Starts_On__c), 'state' => p.Review__c, 'askedOn' => WCF_AppApi.iso(p.Asked_On__c), 'amount' => p.Main_Food_Grams__c != null });
        }
        Map<String, String> held = WCF_DogFoods.heldNow();
        if (!held.isEmpty()) for (WCF_Feeding_Plan__c p : [SELECT Id, Details__c FROM WCF_Feeding_Plan__c WHERE Id IN :newest.keySet() WITH USER_MODE]) {
            Object d = WCF_DogFeeding.read(p.Details__c);
            for (String f : WCF_DogFoods.named(d instanceof Map<String, Object> ? (Map<String, Object>) d : null)) if (held.containsKey(f) && rows.get(newest.get(p.Id)).get('food') != 'Recalled') rows.get(newest.get(p.Id)).put('food', held.get(f));
        }
        for (Map<String, Object> m : rows.values()) dogs.add((Id) m.get('dogId'));
        Date since = WCF_DogHealth.todayEt().addDays(-LOG_LOOK_DAYS);
        for (AggregateResult r : [SELECT Dog__c d, Handler__c h, MAX(Day__c) latest FROM WCF_Feeding_Day__c WHERE Dog__c IN :dogs AND Day__c >= :since WITH USER_MODE GROUP BY Dog__c, Handler__c])
            if (rows.containsKey(r.get('d') + '|' + r.get('h'))) rows.get(r.get('d') + '|' + r.get('h')).put('loggedOn', WCF_DogHealth.ymd((Date) r.get('latest')));
        for (AggregateResult r : [SELECT Dog__c d, Handler__c h, MAX(Day__c) latest FROM WCF_Feeding_Day__c WHERE Dog__c IN :dogs AND Day__c >= :since AND Weight_Lb__c != null WITH USER_MODE GROUP BY Dog__c, Handler__c])
            if (rows.containsKey(r.get('d') + '|' + r.get('h'))) rows.get(r.get('d') + '|' + r.get('h')).put('weighedOn', WCF_DogHealth.ymd((Date) r.get('latest')));
        return new Map<String, Object>{ 'rows' => rows.values(), 'days' => LOG_LOOK_DAYS };
    }

    // =========================== family ===========================
    /** The parents' health markers, and which relatives on the tree have a report. */
    static Map<String, Object> familyDna(Dog__c d, Map<String, Object> kin) {
        Set<Id> ids = new Set<Id>();
        idsIn(kin, ids);
        Map<String, Object> out = new Map<String, Object>{ 'sire' => null, 'dam' => null };
        List<Object> onFile = new List<Object>();
        for (WCF_Dog_DNA__c r : [SELECT Dog__c, Markers__c FROM WCF_Dog_DNA__c WHERE Dog__c IN :ids WITH USER_MODE LIMIT 1000]) {
            onFile.add(r.Dog__c);
            if (r.Dog__c == d.Litter__r?.Sire__c) out.put('sire', WCF_DogHealth.markers(r));
            if (r.Dog__c == d.Litter__r?.Dam__c) out.put('dam', WCF_DogHealth.markers(r));
        }
        out.put('onFile', onFile);
        return out;
    }
    static void idsIn(Object x, Set<Id> ids) {
        if (x instanceof List<Object>) for (Object o : (List<Object>) x) idsIn(o, ids);
        if (!(x instanceof Map<String, Object>)) return;
        Map<String, Object> m = (Map<String, Object>) x;
        if (m.get('id') != null) ids.add((Id) m.get('id'));
        for (Object o : m.values()) if (o instanceof List<Object> || o instanceof Map<String, Object>) idsIn(o, ids);
    }

    static final Integer KIN_MAX = 300;

    /** Everyone related to this dog that the litters tell: up two steps, down two, and to the side. */
    static Map<String, Object> family(Dog__c d) {
        Id me = d.Id, sire = d.Litter__r?.Sire__c, dam = d.Litter__r?.Dam__c;
        Set<Id> parents = new Set<Id>{ sire, dam };
        parents.remove(null);
        Map<Id, Dog__c> up = new Map<Id, Dog__c>([SELECT Id, Name, Sex__c, Status__c, Breed__c, Date_of_Birth__c, Litter__r.Sire__c, Litter__r.Dam__c FROM Dog__c WHERE Id IN :parents WITH USER_MODE]);
        Set<Id> grand = new Set<Id>();
        for (Dog__c p : up.values()) { grand.add(p.Litter__r?.Sire__c); grand.add(p.Litter__r?.Dam__c); }
        grand.remove(null);
        Map<Id, Dog__c> top = new Map<Id, Dog__c>([SELECT Id, Name, Sex__c, Status__c, Breed__c, Date_of_Birth__c FROM Dog__c WHERE Id IN :grand WITH USER_MODE]);

        List<Object> kin = new List<Object>();
        if (d.Litter__c != null || !parents.isEmpty())
            for (Dog__c x : [SELECT Id, Name, Sex__c, Status__c, Breed__c, Date_of_Birth__c, Litter__c, Litter__r.Sire__c, Litter__r.Dam__c FROM Dog__c
                    WHERE Id != :me AND Litter__c != null AND (Litter__c = :d.Litter__c OR Litter__r.Sire__c IN :parents OR Litter__r.Dam__c IN :parents)
                    WITH USER_MODE ORDER BY Date_of_Birth__c DESC NULLS LAST, Name LIMIT :KIN_MAX]) {
                Boolean both = sire != null && dam != null && x.Litter__r.Sire__c == sire && x.Litter__r.Dam__c == dam;
                kin.add(node(x, x.Litter__c == d.Litter__c ? 'littermate' : both ? 'full' : 'half'));
            }
        List<Object> puppies = new List<Object>(), grandpuppies = new List<Object>();
        Set<Id> pups = new Set<Id>();
        for (Dog__c x : [SELECT Id, Name, Sex__c, Status__c, Breed__c, Date_of_Birth__c, Litter__r.Sire__c, Litter__r.Sire__r.Name, Litter__r.Dam__c, Litter__r.Dam__r.Name FROM Dog__c
                WHERE Litter__r.Sire__c = :me OR Litter__r.Dam__c = :me WITH USER_MODE ORDER BY Date_of_Birth__c DESC NULLS LAST, Name LIMIT :KIN_MAX]) {
            Map<String, Object> n = node(x, 'puppy');
            Boolean asSire = x.Litter__r.Sire__c == me;
            n.put('withId', asSire ? x.Litter__r.Dam__c : x.Litter__r.Sire__c);
            n.put('withName', asSire ? x.Litter__r.Dam__r?.Name : x.Litter__r.Sire__r?.Name);
            puppies.add(n);
            pups.add(x.Id);
        }
        if (!pups.isEmpty())
            for (Dog__c x : [SELECT Id, Name, Sex__c, Status__c, Breed__c, Date_of_Birth__c FROM Dog__c WHERE Litter__r.Sire__c IN :pups OR Litter__r.Dam__c IN :pups
                    WITH USER_MODE ORDER BY Date_of_Birth__c DESC NULLS LAST, Name LIMIT :KIN_MAX]) grandpuppies.add(node(x, 'grandpuppy'));
        return new Map<String, Object>{
            'litter' => d.Litter__c == null ? null : new Map<String, Object>{ 'name' => d.Litter__r.Name, 'bornOn' => WCF_DogHealth.etDay(d.Litter__r.Date_of_Birth__c) },
            'sire' => parent(up.get(sire), top), 'dam' => parent(up.get(dam), top), 'siblings' => kin, 'puppies' => puppies, 'grandpuppies' => grandpuppies
        };
    }
    static Map<String, Object> parent(Dog__c p, Map<Id, Dog__c> top) {
        if (p == null) return null;
        Map<String, Object> m = node(p, 'parent');
        m.put('sire', node(top.get(p.Litter__r?.Sire__c), 'grandparent'));
        m.put('dam', node(top.get(p.Litter__r?.Dam__c), 'grandparent'));
        return m;
    }
    static Map<String, Object> node(Dog__c d, String kin) {
        if (d == null) return null;
        Map<String, Object> m = facts(d);
        m.put('kin', kin);
        return m;
    }

    /** Parents are kept on the litter, so they are set for every dog in it at once. A dog with no litter gets one of its own. */
    without sharing class Writer {
        void setParents(Id dogId, Id sire, Id dam) {
            Dog__c d = [SELECT Id, Name, Date_of_Birth__c, Litter__c FROM Dog__c WHERE Id = :dogId FOR UPDATE];
            if (sire != null && sire == dam) throw fail(400, 'same_dog');
            Set<Id> litter = new Set<Id>{ d.Id };
            if (d.Litter__c != null) for (Dog__c x : [SELECT Id FROM Dog__c WHERE Litter__c = :d.Litter__c]) litter.add(x.Id);
            for (Dog__c p : [SELECT Id, Sex__c FROM Dog__c WHERE Id IN (:sire, :dam)]) {
                if (p.Sex__c == (p.Id == sire ? 'Female' : 'Male')) throw fail(400, 'wrong_sex');
            }
            // Nobody can be their own ancestor: walk up from the new parents.
            Set<Id> look = new Set<Id>{ sire, dam };
            look.remove(null);
            for (Integer i = 0; i < 12 && !look.isEmpty(); i++) {
                for (Id x : look) if (litter.contains(x)) throw fail(400, 'own_family');
                Set<Id> next = new Set<Id>();
                for (Dog__c x : [SELECT Litter__r.Sire__c, Litter__r.Dam__c FROM Dog__c WHERE Id IN :look AND Litter__c != null]) { next.add(x.Litter__r.Sire__c); next.add(x.Litter__r.Dam__c); }
                next.remove(null);
                look = next;
            }
            if (d.Litter__c != null) {
                update new Litter__c(Id = d.Litter__c, Sire__c = sire, Dam__c = dam);
            } else if (sire != null || dam != null) {
                Litter__c l = new Litter__c(Name = (d.Name + ' litter').left(80), Date_of_Birth__c = d.Date_of_Birth__c, Sire__c = sire, Dam__c = dam);
                insert l;
                update new Dog__c(Id = d.Id, Litter__c = l.Id);
            }
        }
    }

    // =========================== helpers ===========================
    /** A dog this user can see. */
    static Id theDog(Object raw) {
        Id x = WCF_DogHealth.idOf(raw, Dog__c.SObjectType);
        if (x == null) throw fail(400, 'bad_request');
        if ([SELECT Id FROM Dog__c WHERE Id = :x WITH USER_MODE].isEmpty()) throw fail(404, 'not_found');
        return x;
    }
    static WCF_Dog_Heat__c theHeat(Object raw) {
        Id x = WCF_DogHealth.idOf(raw, WCF_Dog_Heat__c.SObjectType);
        if (x == null) throw fail(400, 'bad_request');
        List<WCF_Dog_Heat__c> hs = [SELECT Id, Dog__c, Handler__c, Seen_By_Staff__c FROM WCF_Dog_Heat__c WHERE Id = :x AND Dog__c != null WITH USER_MODE];
        if (hs.isEmpty()) throw fail(404, 'not_found');
        return hs[0];
    }

    static String str(Object o) { return o instanceof String ? (String) o : null; }
    static Map<String, Object> body(RestRequest req) {
        try {
            Object o = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            if (o instanceof Map<String, Object>) return (Map<String, Object>) o;
        } catch (Exception e) { throw fail(400, 'bad_request'); }
        throw fail(400, 'bad_request');
    }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfappdogs/v1/').removeEnd('/').toLowerCase();
    }
    /** The handbook is no record, so nothing else would refuse someone who can't see the dogs. */
    static void maySee() { if (!Schema.SObjectType.Dog__c.isAccessible()) throw fail(403, 'forbidden'); }
    static void sendHandbook(String f) {
        Blob b = WCF_DogHandbook.file(f);
        if (b == null) throw fail(404, 'not_found');
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = 200;
        res.addHeader('Content-Type', WCF_DogHandbook.TYPES.get(f));
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = b;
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
