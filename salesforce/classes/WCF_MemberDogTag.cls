/**
 * WCF_MemberDogTag: a dog's emergency page, opened by the code on its vest patch, and the record of a dog's training for
 * the WCF web app (Seth and A.J., Dec 24 2026).
 *
 *   GET  /services/apexrest/wcfmemberdogtag/v1/me?contact=<Contact Id>       their dogs, each with its page and insurance
 *   GET  /services/apexrest/wcfmemberdogtag/v1/record?contact=&dog=          everything on record about that dog's training
 *   POST /services/apexrest/wcfmemberdogtag/v1/save       {contact, dog, shows, care, health, kinName, kinRelation, kinPhone, vetName, vetPhone, own}
 *   POST /services/apexrest/wcfmemberdogtag/v1/start      {contact, dog, terms}   put the page up
 *   POST /services/apexrest/wcfmemberdogtag/v1/stop       {contact, dog}          take it down; the same patch works again later
 *   POST /services/apexrest/wcfmemberdogtag/v1/lost       {contact, dog}          take it down and end that patch's code for good
 *   POST /services/apexrest/wcfmemberdogtag/v1/insurance  {contact, dog, insurer, policy, phone, ends}
 *   POST /services/apexrest/wcfmemberdogtag/v1/open       {code}   ANYONE with the patch: what the handler chose to show
 *   POST /services/apexrest/wcfmemberdogtag/v1/photo      {code}   the same, for the dog's photo
 *
 * open and photo answer a stranger, so shown() alone decides what leaves: only the parts ticked in Shows__c, never the
 * handler's address, program or insurance. Their full name and own health (Own_Health__c) are parts they tick like the others
 * (Seth, Dec 24 2026), and leave only once they agreed to the words that say so (OWN_TERMS). A code that was never made, one that was retired, a page that is
 * down and a dog that is no longer placed with that handler all read as the same "not_found".
 * The code is 16 characters out of 32 (80 bits, made by Crypto), so it can't be guessed; the app also limits how often one
 * network may ask. Each opening adds one to a count the handler sees. Nothing about who opened it is kept.
 *
 * record: WCF's own evaluations only when passed, and it says so. Never notes, scores, conditions, incidents, staff names,
 * lab results or anything about the handler's own health or program.
 *
 * Called by the one "WCF App Member Service" user (permission set WCF_Member_Service), which can reach no object by itself, so
 * this class runs "without sharing" on purpose. Except for open and photo, the app sends the Contact Id from the signed-in
 * member's own session. Contract mirrored in the app's worker/dog-tag-data.ts.
 */
@RestResource(urlMapping='/wcfmemberdogtag/v1/*')
global without sharing class WCF_MemberDogTag {
    /** What a handler can show. The same list as TAG_PARTS in the app's src/lib/dog-tag.ts. */
    @TestVisible static final List<String> PARTS = new List<String>{ 'name', 'photo', 'care', 'health', 'kin', 'vet', 'person', 'born', 'blood', 'allergy', 'meds', 'devices', 'doctor', 'seizure', 'diabetes', 'heart', 'breath', 'tbi', 'ptsd', 'hearing', 'sight', 'speech', 'mobility', 'other', 'more' };
    /** The questions in each part about the handler, with the most characters each keeps. The same as OWN_BLOCKS in the app's src/lib/about-you.ts. */
    @TestVisible static final Map<String, Map<String, Integer>> OWN_FIELDS = new Map<String, Map<String, Integer>>{
        'born' => new Map<String, Integer>{ 'born' => 4 },
        'blood' => new Map<String, Integer>{ 'blood' => 11 },
        'allergy' => new Map<String, Integer>{ 'allergyWhat' => 500, 'allergyEpi' => 200 },
        'meds' => new Map<String, Integer>{ 'medsThinner' => 200, 'medsList' => 1000 },
        'devices' => new Map<String, Integer>{ 'devices' => 500 },
        'doctor' => new Map<String, Integer>{ 'doctorName' => 80, 'doctorPhone' => 30 },
        'seizure' => new Map<String, Integer>{ 'seizureLooks' => 300, 'seizureHelp' => 300, 'seizureMeds' => 200, 'seizureCall' => 200 },
        'diabetes' => new Map<String, Integer>{ 'diabetesType' => 12, 'diabetesInsulin' => 200, 'diabetesLow' => 300, 'diabetesHelp' => 300 },
        'heart' => new Map<String, Integer>{ 'heartWhat' => 200, 'heartHelp' => 300 },
        'breath' => new Map<String, Integer>{ 'breathWhat' => 200, 'breathHelp' => 300 },
        'tbi' => new Map<String, Integer>{ 'tbiSigns' => 300, 'tbiHelp' => 300 },
        'ptsd' => new Map<String, Integer>{ 'ptsdSigns' => 300, 'ptsdHelp' => 300, 'ptsdAvoid' => 300 },
        'hearing' => new Map<String, Integer>{ 'hearingHow' => 300 },
        'sight' => new Map<String, Integer>{ 'sightHow' => 300 },
        'speech' => new Map<String, Integer>{ 'speechHow' => 300 },
        'mobility' => new Map<String, Integer>{ 'mobilityWhat' => 200, 'mobilityMove' => 300 },
        'other' => new Map<String, Integer>{ 'otherWhat' => 200, 'otherHelp' => 300 },
        'more' => new Map<String, Integer>{ 'more' => 1000 }
    };
    /** The first words that say a name and health details are public. Someone who agreed only to older ones shows neither. */
    static final String OWN_TERMS = '2026-12-25';
    static final String LETTERS = '23456789abcdefghjkmnopqrstuvwxyz';
    static final Integer CODE_LENGTH = 16, MOST_SESSIONS = 2000;

    static WCF_MemberHandler.StopException fail(Integer status, String code) { return WCF_MemberHandler.fail(status, code); }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            Contact c = WCF_MemberHandler.who(req.params.get('contact'));
            if (r == 'me') { send(200, me(c.Id)); return; }
            if (r == 'record') { send(200, record(c.Id, WCF_MemberHandler.theirDog(c.Id, req.params.get('dog')), req.params)); return; }
            throw fail(404, 'not_found');
        } catch (WCF_MemberHandler.StopException s) {
            send(s.status, new Map<String, Object>{ 'error' => s.code });
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberDogTag ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, new Map<String, Object>{ 'error' => 'server_error' });
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = route(req);
            Map<String, Object> b = body(req);
            if (r == 'open') { send(200, opened(str(b, 'code'))); return; }
            if (r == 'photo') { photo(str(b, 'code')); return; }
            Contact c = WCF_MemberHandler.who(str(b, 'contact'));
            Id dogId = WCF_MemberHandler.theirDog(c.Id, str(b, 'dog'));
            if (r == 'save') savePage(c.Id, dogId, b);
            else if (r == 'start') putUp(c.Id, dogId, str(b, 'terms'));
            else if (r == 'stop') takeDown(c.Id, dogId, false);
            else if (r == 'lost') takeDown(c.Id, dogId, true);
            else if (r == 'insurance') saveInsurance(c.Id, dogId, b);
            else throw fail(404, 'not_found');
            send(200, me(c.Id));
        } catch (WCF_MemberPhoto.StopException s) {
            send(s.status, new Map<String, Object>{ 'error' => s.code }); // a dog without a photo
        } catch (WCF_MemberHandler.StopException s) {
            Database.rollback(sp);
            send(s.status, new Map<String, Object>{ 'error' => s.code });
        } catch (Exception e) {
            Database.rollback(sp);
            System.debug(LoggingLevel.ERROR, 'WCF_MemberDogTag ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, new Map<String, Object>{ 'error' => 'server_error' });
        }
    }

    // =========================== the handler's own ===========================
    /** Newest first: after two records of one person are merged there can be two for one dog, and the newest counts. */
    static List<WCF_Dog_Emergency__c> rows(Id cid) {
        return [SELECT Id, Dog__c, Code__c, Code_Made_On__c, Page_On__c, Shows__c, Care__c, Dog_Health__c, Kin_Name__c, Kin_Relation__c, Kin_Phone__c,
                Vet_Name__c, Vet_Phone__c, Own_Health__c, Agreed_Version__c, Times_Opened__c, Last_Opened__c, Insurer__c, Policy_Number__c, Insurer_Phone__c, Policy_Ends__c
                FROM WCF_Dog_Emergency__c WHERE Handler__c = :cid AND Dog__c != null ORDER BY Page_On__c DESC, LastModifiedDate DESC, Id DESC LIMIT 100];
    }
    static WCF_Dog_Emergency__c row(Id cid, Id dogId) {
        for (WCF_Dog_Emergency__c x : rows(cid)) if (x.Dog__c == dogId) return x;
        return new WCF_Dog_Emergency__c(Handler__c = cid, Dog__c = dogId, Times_Opened__c = 0);
    }

    static Map<String, Object> me(Id cid) {
        Map<Id, WCF_Dog_Emergency__c> byDog = new Map<Id, WCF_Dog_Emergency__c>();
        for (WCF_Dog_Emergency__c x : rows(cid)) if (!byDog.containsKey(x.Dog__c)) byDog.put(x.Dog__c, x);
        List<Placement__c> ps = WCF_MemberHandler.placements(cid);
        List<Object> pages = new List<Object>();
        for (Placement__c p : ps) {
            WCF_Dog_Emergency__c x = byDog.remove(p.Dog__c);
            if (x == null) continue;
            pages.add(new Map<String, Object>{
                'dogId' => x.Dog__c, 'code' => x.Code__c, 'madeOn' => gmt(x.Code_Made_On__c), 'up' => x.Page_On__c, 'shows' => ticked(x.Shows__c),
                'care' => x.Care__c, 'health' => x.Dog_Health__c, 'kinName' => x.Kin_Name__c, 'kinRelation' => x.Kin_Relation__c, 'kinPhone' => x.Kin_Phone__c,
                'vetName' => x.Vet_Name__c, 'vetPhone' => x.Vet_Phone__c, 'own' => answers(x), 'agreed' => x.Agreed_Version__c,
                'times' => x.Times_Opened__c == null ? 0 : x.Times_Opened__c.intValue(), 'last' => gmt(x.Last_Opened__c),
                'insurer' => x.Insurer__c, 'policy' => x.Policy_Number__c, 'insurerPhone' => x.Insurer_Phone__c, 'policyEnds' => ymd(x.Policy_Ends__c)
            });
        }
        return new Map<String, Object>{ 'contactId' => cid, 'fullName' => [SELECT Name FROM Contact WHERE Id = :cid].Name, 'dogs' => WCF_MemberHandler.dogList(ps), 'pages' => pages };
    }

    static void savePage(Id cid, Id dogId, Map<String, Object> b) {
        WCF_Dog_Emergency__c x = row(cid, dogId);
        if (!(b.get('shows') instanceof List<Object>)) throw fail(400, 'bad_request');
        List<String> picked = new List<String>();
        for (Object o : (List<Object>) b.get('shows')) {
            if (!(o instanceof String) || !PARTS.contains((String) o) || picked.contains((String) o)) throw fail(400, 'bad_request');
            picked.add((String) o);
        }
        x.Shows__c = String.join(picked, ',');
        x.Care__c = text(b, 'care', 1000);
        x.Dog_Health__c = text(b, 'health', 500);
        x.Kin_Name__c = text(b, 'kinName', 80);
        x.Kin_Relation__c = text(b, 'kinRelation', 40);
        x.Kin_Phone__c = phone(b, 'kinPhone');
        x.Vet_Name__c = text(b, 'vetName', 80);
        x.Vet_Phone__c = phone(b, 'vetPhone');
        x.Own_Health__c = ownFrom(b.get('own'));
        if (x.Page_On__c == true && !useful(x)) throw fail(400, 'nothing_shown');
        if (x.Page_On__c == true && !agreedOwn(x)) for (String p : picked) if (p == 'person' || OWN_FIELDS.containsKey(p)) throw fail(400, 'agree_first');
        upsert x;
    }

    /** A page has to tell the person who scans it something they can act on: what to do with the dog, who to call, or the handler's health. */
    static Boolean useful(WCF_Dog_Emergency__c x) {
        Set<String> t = new Set<String>(ticked(x.Shows__c));
        Map<String, Object> own = ownShown(x);
        own.remove('born');
        return !own.isEmpty() || (t.contains('care') && String.isNotBlank(x.Care__c)) || (t.contains('kin') && String.isNotBlank(x.Kin_Phone__c));
    }

    static Boolean agreedOwn(WCF_Dog_Emergency__c x) { return x.Agreed_Version__c != null && x.Agreed_Version__c.compareTo(OWN_TERMS) >= 0; }
    static Map<String, Object> answers(WCF_Dog_Emergency__c x) {
        return String.isBlank(x.Own_Health__c) ? new Map<String, Object>() : (Map<String, Object>) JSON.deserializeUntyped(x.Own_Health__c);
    }
    /** Their answers in the parts they ticked. */
    static Map<String, Object> ownShown(WCF_Dog_Emergency__c x) {
        Map<String, Object> all = answers(x), out = new Map<String, Object>();
        for (String p : ticked(x.Shows__c)) if (OWN_FIELDS.containsKey(p)) for (String k : OWN_FIELDS.get(p).keySet()) if (all.get(k) != null) out.put(k, all.get(k));
        return out;
    }
    /** What they typed about themselves, as it is kept: known questions only. Null when there is nothing. */
    static String ownFrom(Object raw) {
        if (raw == null) return null;
        if (!(raw instanceof Map<String, Object>)) throw fail(400, 'bad_request');
        Map<String, Object> b = (Map<String, Object>) raw, keep = new Map<String, Object>();
        Map<String, Integer> known = new Map<String, Integer>();
        for (Map<String, Integer> m : OWN_FIELDS.values()) known.putAll(m);
        for (String k : b.keySet()) {
            if (!known.containsKey(k)) throw fail(400, 'bad_request');
            String s = k == 'doctorPhone' ? phone(b, k) : text(b, k, known.get(k));
            if (s != null) keep.put(k, s);
        }
        return keep.isEmpty() ? null : JSON.serialize(keep);
    }

    static void putUp(Id cid, Id dogId, String terms) {
        if (terms == null || !Pattern.matches('[0-9.-]{10,20}', terms)) throw fail(400, 'bad_request');
        WCF_Dog_Emergency__c x = row(cid, dogId);
        if (!useful(x)) throw fail(400, 'nothing_shown');
        if (x.Code__c == null) newCode(x);
        x.Page_On__c = true;
        x.Agreed_Version__c = terms;
        x.Agreed_On__c = System.now();
        upsert x;
        others(cid, dogId, x.Id);
    }

    /** lost: that patch's code stops working for good, and the next one starts its count again. */
    static void takeDown(Id cid, Id dogId, Boolean lost) {
        WCF_Dog_Emergency__c x = row(cid, dogId);
        x.Page_On__c = false;
        if (lost) {
            newCode(x);
            x.Times_Opened__c = 0;
            x.Last_Opened__c = null;
        }
        upsert x;
        others(cid, dogId, x.Id);
    }

    /** A merge can leave an older page for the same dog, with a patch of its own. Only the newest may ever be up. */
    static void others(Id cid, Id dogId, Id kept) {
        List<WCF_Dog_Emergency__c> down = [SELECT Id FROM WCF_Dog_Emergency__c WHERE Handler__c = :cid AND Dog__c = :dogId AND Id != :kept AND Page_On__c = true];
        for (WCF_Dog_Emergency__c x : down) x.Page_On__c = false;
        update down;
    }

    static void newCode(WCF_Dog_Emergency__c x) {
        String hex = EncodingUtil.convertToHex(Crypto.generateAesKey(128)), code = '';
        for (Integer i = 0; i < CODE_LENGTH; i++) {
            Integer at = Math.mod('0123456789abcdef'.indexOf(hex.substring(2 * i, 2 * i + 1)), 2) * 16 + '0123456789abcdef'.indexOf(hex.substring(2 * i + 1, 2 * i + 2));
            code += LETTERS.substring(at, at + 1);
        }
        x.Code__c = code;
        x.Code_Made_On__c = System.now();
    }

    static void saveInsurance(Id cid, Id dogId, Map<String, Object> b) {
        WCF_Dog_Emergency__c x = row(cid, dogId);
        x.Insurer__c = text(b, 'insurer', 80);
        x.Policy_Number__c = text(b, 'policy', 60);
        x.Insurer_Phone__c = phone(b, 'phone');
        String ends = str(b, 'ends');
        x.Policy_Ends__c = null;
        if (String.isNotBlank(ends)) {
            if (!Pattern.matches('\\d{4}-\\d{2}-\\d{2}', ends)) throw fail(400, 'bad_request');
            Date d;
            try { d = Date.valueOf(ends); } catch (Exception e) { throw fail(400, 'bad_request'); }
            if (String.valueOf(d) != ends || d < Date.newInstance(2000, 1, 1) || d > Date.today().addYears(10)) throw fail(400, 'bad_request');
            x.Policy_Ends__c = d;
        }
        upsert x;
    }

    // =========================== whoever scans the patch ===========================
    /** The page this code opens, or "not_found" for every reason there is not to. */
    static WCF_Dog_Emergency__c byCode(String code) {
        if (code == null || !Pattern.matches('[' + LETTERS + ']{16}', code)) throw fail(404, 'not_found');
        List<WCF_Dog_Emergency__c> xs = [SELECT Id, Handler__c, Handler__r.Name, Dog__c, Dog__r.Name, Page_On__c, Shows__c, Care__c, Dog_Health__c, Kin_Name__c,
            Kin_Relation__c, Kin_Phone__c, Vet_Name__c, Vet_Phone__c, Own_Health__c, Agreed_Version__c, Times_Opened__c FROM WCF_Dog_Emergency__c WHERE Code__c = :code AND Page_On__c = true LIMIT 1];
        if (xs.isEmpty() || xs[0].Handler__c == null || xs[0].Dog__c == null) throw fail(404, 'not_found');
        for (Placement__c p : WCF_MemberHandler.placements(xs[0].Handler__c)) if (p.Dog__c == xs[0].Dog__c) return xs[0];
        throw fail(404, 'not_found');
    }

    /** The only thing a stranger ever gets. A part that isn't ticked, or is empty, is null. */
    @TestVisible static Map<String, Object> shown(WCF_Dog_Emergency__c x) {
        Set<String> t = new Set<String>(ticked(x.Shows__c));
        Boolean kin = t.contains('kin') && String.isNotBlank(x.Kin_Phone__c), vet = t.contains('vet') && (String.isNotBlank(x.Vet_Name__c) || String.isNotBlank(x.Vet_Phone__c));
        return new Map<String, Object>{
            'dogName' => t.contains('name') ? x.Dog__r.Name : null,
            'photo' => t.contains('photo') && WCF_DogPhoto.photoOf(x.Dog__c) != null,
            'care' => t.contains('care') ? x.Care__c : null,
            'health' => t.contains('health') ? x.Dog_Health__c : null,
            'kinName' => kin ? x.Kin_Name__c : null, 'kinRelation' => kin ? x.Kin_Relation__c : null, 'kinPhone' => kin ? x.Kin_Phone__c : null,
            'vetName' => vet ? x.Vet_Name__c : null, 'vetPhone' => vet ? x.Vet_Phone__c : null,
            'person' => t.contains('person') && agreedOwn(x) ? x.Handler__r.Name : null,
            'own' => agreedOwn(x) ? ownShown(x) : new Map<String, Object>()
        };
    }

    static Map<String, Object> opened(String code) {
        WCF_Dog_Emergency__c x = byCode(code);
        Map<String, Object> out = shown(x);
        out.put('code', code);
        try {
            update new WCF_Dog_Emergency__c(Id = x.Id, Times_Opened__c = (x.Times_Opened__c == null ? 0 : x.Times_Opened__c) + 1, Last_Opened__c = System.now());
        } catch (DmlException e) {
            // Someone else opened it at the same moment. The page matters more than the count.
            System.debug(LoggingLevel.WARN, 'WCF_MemberDogTag count: ' + e.getDmlType(0));
        }
        return out;
    }

    static void photo(String code) {
        WCF_Dog_Emergency__c x = byCode(code);
        if (!ticked(x.Shows__c).contains('photo')) throw fail(404, 'not_found');
        WCF_MemberPhoto.sendPicture(x.Dog__c, WCF_DogPhoto.photoOf(x.Dog__c));
        if (RestContext.response == null) return;
        // The app checks the answer is for the code it asked about; no record Id goes with a stranger's picture.
        RestContext.response.addHeader('X-WCF-Contact', code);
    }

    // =========================== the record of a dog's training ===========================
    /** ask: from and to are the days of the training history (both or neither), and notes = 1 puts the handler's own notes in it. */
    static Map<String, Object> record(Id cid, Id dogId, Map<String, String> ask) {
        Boolean history = ask.get('from') != null || ask.get('to') != null;
        Date first = history ? WCF_MemberHandler.day(ask.get('from'), false) : Date.newInstance(1900, 1, 1), last = history ? WCF_MemberHandler.day(ask.get('to'), false) : Date.newInstance(4000, 1, 1);
        if (first > last) throw fail(400, 'bad_request');
        Contact c = [SELECT Name FROM Contact WHERE Id = :cid];
        Dog__c d = [SELECT Name, Breed__c, Sex__c, Date_of_Birth__c, Microchip_Number__c, Program_Dog_ID__c FROM Dog__c WHERE Id = :dogId];
        Placement__c p = [SELECT Placement_Date__c FROM Placement__c WHERE Recipient__c = :cid AND Dog__c = :dogId AND Placement_Status__c IN :WCF_MemberHandler.OPEN
                          ORDER BY Placement_Date__c DESC NULLS LAST, CreatedDate DESC LIMIT 1];
        List<Object> passed = new List<Object>(), training = new List<Object>(), modules = new List<Object>(), papers = new List<Object>(), sessions = new List<Object>(), levels = new List<Object>();
        for (Evaluation__c e : [SELECT Evaluation_Type__c, Evaluation_Standard_Test_Name__c, Evaluation_Date__c, Expiration_Date__c FROM Evaluation__c
                                WHERE Dog__c = :dogId AND Result__c = 'Pass' ORDER BY Evaluation_Date__c DESC NULLS LAST LIMIT 100])
            passed.add(new Map<String, Object>{ 'kind' => e.Evaluation_Type__c, 'test' => e.Evaluation_Standard_Test_Name__c, 'passedOn' => ymd(e.Evaluation_Date__c), 'until' => ymd(e.Expiration_Date__c) });
        for (Training_Record__c t : [SELECT Training_Type__c, Certification_Qualification__c, Certification_Date__c, Expiration_Date__c, Start_Date__c, End_Date__c, Hours__c FROM Training_Record__c
                                     WHERE Dog__c = :dogId ORDER BY Start_Date__c DESC NULLS LAST, CreatedDate DESC LIMIT 200])
            training.add(new Map<String, Object>{ 'kind' => t.Training_Type__c, 'earned' => t.Certification_Qualification__c, 'earnedOn' => ymd(t.Certification_Date__c), 'until' => ymd(t.Expiration_Date__c),
                'startedOn' => ymd(t.Start_Date__c), 'endedOn' => ymd(t.End_Date__c), 'hours' => t.Hours__c });
        WCF_Training.Person who = WCF_Training.load(cid);
        for (WCF_Training_Module__c m : who.modules) {
            if (!who.passed(m)) continue;
            WCF_Module_Progress__c g = who.progress.get(m.Id);
            WCF_Quiz_Attempt__c q = who.passedTry(m);
            Boolean signed = g != null && who.ackSigned(m);
            modules.add(new Map<String, Object>{ 'n' => m.Number__c.intValue(), 'title' => m.Title__c,
                'passedOn' => g != null && g.Passed_On__c != null ? String.valueOf(g.Passed_On__c).left(10) : easternDay(q.Submitted_At__c), 'signedOn' => signed ? easternDay(g.Ack_At__c) : null });
        }
        for (WCF_Handler_Upload__c u : [SELECT Category__c, Taken_On__c, Due_On__c, Due_For__c FROM WCF_Handler_Upload__c WHERE Handler__c = :cid AND Dog__c = :dogId AND Kind__c = 'Dog document'
                                        AND Category__c IN ('Vaccination record', 'License or registration', 'Insurance') ORDER BY Taken_On__c DESC NULLS LAST, CreatedDate DESC LIMIT 100])
            papers.add(new Map<String, Object>{ 'kind' => u.Category__c, 'what' => u.Due_For__c, 'dated' => ymd(u.Taken_On__c), 'due' => ymd(u.Due_On__c) });
        for (WCF_Practice_Session__c s : [SELECT Practice_Date__c, Minutes__c, Skills__c, Handler_Note__c, CreatedDate,
                                          Start_Time__c, Time_Zone__c, Place__c, Place_Name__c, Latitude__c, Longitude__c, Temperature_F__c, Humidity__c, Dew_Point_F__c, Pressure_InHg__c, Wind_Mph__c, Wind_From__c, Sky__c, Weather_Station__c, Station_Miles__c, Weather_At__c
                                          FROM WCF_Practice_Session__c WHERE Handler__c = :cid AND Dog__c = :dogId AND Practice_Date__c >= :first AND Practice_Date__c <= :last
                                          ORDER BY Practice_Date__c DESC, CreatedDate DESC LIMIT :MOST_SESSIONS]) {
            Map<String, Object> one = new Map<String, Object>{ 'day' => ymd(s.Practice_Date__c), 'minutes' => s.Minutes__c, 'skills' => String.isBlank(s.Skills__c) ? new List<String>() : s.Skills__c.split(';') };
            if (history) {
                one.put('where', WCF_PracticePlace.out(s));
                one.put('loggedAt', WCF_MemberHandler.gmt(s.CreatedDate));
                if (ask.get('notes') == '1') one.put('note', s.Handler_Note__c);
            }
            sessions.add(one);
        }
        Set<String> had = new Set<String>();
        for (WCF_Command_Level__c l : [SELECT Skill__c, Percent__c, Set_On__c FROM WCF_Command_Level__c WHERE Handler__c = :cid AND Dog__c = :dogId ORDER BY Set_On__c DESC, CreatedDate DESC LIMIT 200])
            if (had.add(l.Skill__c)) levels.add(new Map<String, Object>{ 'skill' => l.Skill__c, 'percent' => l.Percent__c, 'setOn' => easternDay(l.Set_On__c) });
        WCF_Dog_Emergency__c x = row(cid, dogId);
        return new Map<String, Object>{
            'contactId' => cid, 'dogId' => dogId, 'handler' => c.Name, 'dogName' => d.Name, 'breed' => d.Breed__c, 'sex' => d.Sex__c, 'born' => easternDay(d.Date_of_Birth__c),
            'microchip' => d.Microchip_Number__c, 'programId' => d.Program_Dog_ID__c, 'placedOn' => ymd(p.Placement_Date__c), 'passed' => passed, 'training' => training,
            'modules' => modules, 'papers' => papers, 'sessions' => sessions, 'more' => sessions.size() == MOST_SESSIONS, 'levels' => levels,
            'insurer' => x.Insurer__c, 'policy' => x.Policy_Number__c, 'insurerPhone' => x.Insurer_Phone__c, 'policyEnds' => ymd(x.Policy_Ends__c)
        };
    }

    // =========================== helpers ===========================
    static List<String> ticked(String raw) { return String.isBlank(raw) ? new List<String>() : raw.split(','); }
    static String ymd(Date d) { return d == null ? null : String.valueOf(d); }
    static String easternDay(Datetime t) { return t == null ? null : t.format('yyyy-MM-dd', 'America/New_York'); }
    static String gmt(Datetime t) { return t == null ? null : t.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''); }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfmemberdogtag/v1/').removeEnd('/').toLowerCase();
    }
    static Map<String, Object> body(RestRequest req) {
        try {
            Object o = JSON.deserializeUntyped(req.requestBody.toString());
            if (o instanceof Map<String, Object>) return (Map<String, Object>) o;
        } catch (Exception e) {
            System.debug(LoggingLevel.INFO, 'WCF_MemberDogTag body: ' + e.getTypeName());
        }
        throw fail(400, 'bad_request');
    }
    static String str(Map<String, Object> b, String key) {
        Object o = b.get(key);
        if (o != null && !(o instanceof String)) throw fail(400, 'bad_request');
        return (String) o;
    }
    static String text(Map<String, Object> b, String key, Integer most) {
        String s = str(b, key);
        if (String.isBlank(s)) return null;
        s = s.trim();
        if (s.length() > most) throw fail(400, 'bad_request');
        return s;
    }
    static String phone(Map<String, Object> b, String key) {
        String s = text(b, key, 30);
        if (s != null && (!Pattern.matches('\\+?[0-9() .x-]{7,29}', s) || s.replaceAll('[^0-9]', '').length() < 7)) throw fail(400, 'bad_phone');
        return s;
    }
    static void send(Integer status, Map<String, Object> o) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(o));
    }
}
