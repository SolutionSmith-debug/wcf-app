/**
 * WCF_AppDocuments: documents that staff add and change in the WCF web app, for one dog or for a program (Seth, Dec 31 2026:
 * "Add and edit documents from the back office side for dogs and other programs", "Sync docs in salesforce for dogs").
 *
 *   GET  /services/apexrest/wcfappdocs/v1/list?place=     a program's documents (resiliency, k9, community), or every dog's (dogs)
 *   GET  /services/apexrest/wcfappdocs/v1/dog?place=<dog>  one dog's documents, and the shots and vet visits Salesforce has for it
 *   GET  .../file?place=&doc=&version=                    one version of one document, itself. Without a version, the newest
 *   POST .../add?place=&name=&kind=&on=&until=&note=&type=&key=   the file is the body
 *   POST .../newer?place=&doc=&seen=&type=                a newer version, the file is the body. Earlier ones stay
 *   POST .../save   {place, doc, seen, name, kind, on, until, note}
 *   POST .../off    {place, doc}    take it off. The file stays, so it can be put back
 *   POST .../back   {place, doc}
 *
 * place is where a document belongs: a dog's Id, or a program.
 *
 * ONE COPY. A document is a Salesforce File and nothing else holds it. What is on a dog in the app is what is in that dog's Files in
 * Salesforce: a file added, renamed, given a newer version or taken off in either place is the same in the other at once. Its name is
 * the File's title. WCF_Document__c keeps only what a File has no room for (what kind, its dates, a note, who took it off).
 *
 * Who: a dog's documents are for whoever sees what handlers send (WCF Handler Uploads), and changed by whoever may mark those seen
 * (WCF_AppDogs.mayChange). A program's are for its track, or anyone on no track who can read that program's records
 * (WCF_AppTracks.opens). Everything is checked first; then Rows reads and writes in system mode, because a File follows its record and
 * not whoever added it. Left out: a dog's photo, handlers' receipts, and the papers handlers sent, which WCF_AppDogs lists.
 * Contract mirrored in the app's worker/documents.ts. Never an agent tool.
 */
@RestResource(urlMapping='/wcfappdocs/v1/*')
global with sharing class WCF_AppDocuments {
    public static final String ALL_DOGS = 'dogs';
    public static final Set<String> PROGRAMS = new Set<String>{ WCF_AppTracks.RESILIENCY, WCF_AppTracks.K9, WCF_AppTracks.COMMUNITY };
    /** Keep in step with src/lib/documents.ts: a test compares them. */
    public static final List<String> DOG_KINDS = new List<String>{ 'Vet visit', 'Vaccination record', 'Medication or prescription', 'License or registration', 'Insurance', 'Lab result',
        'DNA report', 'Travel form', 'Training or certificate', 'Breeder or ownership papers', 'Other' };
    public static final List<String> PROGRAM_KINDS = new List<String>{ 'Policy or procedure', 'Form or template', 'Handout or guide', 'Teaching material', 'Agreement or contract',
        'Insurance or license', 'Report', 'Other' };
    public static final Set<String> TYPES = new Set<String>{ 'pdf', 'jpg', 'png', 'heic', 'docx', 'xlsx', 'pptx' };
    /** Salesforce takes and gives about this much in one piece (MAX_DOC_BYTES in the app). A bigger file opens in Salesforce. */
    static final Integer MAX_FILE = 4500000, NAME_MAX = 255, NOTE_MAX = 255, MOST = 2000;
    static final Rows SYS = new Rows();

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            Place p = placeOf(req.params.get('place'));
            if (r == 'list' && p.dog == null) WCF_AppNextClass.send(200, documents(p));
            else if (r == 'dog' && p.dog != null) {
                Map<String, Object> m = documents(p);
                m.putAll(recorded(p.dog));
                WCF_AppNextClass.send(200, m);
            } else if (r == 'file' && p.area != ALL_DOGS) sendFile(p, req.params.get('doc'), req.params.get('version'));
            else throw stop(404, 'not_found');
        } catch (Exception e) { WCF_AppNextClass.failed('documents GET', e); }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = route(req);
            Boolean file = r == 'add' || r == 'newer';
            if (!file && r != 'save' && r != 'off' && r != 'back') throw stop(404, 'not_found');
            Map<String, Object> b = new Map<String, Object>();
            if (file) for (String k : req.params.keySet()) b.put(k, req.params.get(k));
            else b = WCF_AppNextClass.body(req);
            Place p = placeOf(b.get('place'));
            if (p.area == ALL_DOGS || !p.mayChange()) throw stop(403, 'forbidden');
            Id doc = r == 'add' ? add(p, b, req.requestBody) : change(r, p, b, req.requestBody);
            Map<String, Object> m = documents(p);
            m.put('doc', doc);
            WCF_AppNextClass.send(200, m);
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_AppNextClass.failed('documents POST', e);
        }
    }

    // =========================== whose ===========================

    /** A dog, every dog, or a program: with who may see and change what is there. */
    public class Place {
        public Id dog;
        public String area;
        public Boolean mayChange() { return dog == null && area != ALL_DOGS ? WCF_AppTracks.opens(area) : WCF_AppDogs.mayChange(); }
        /** The value of Area__c on its records. */
        public String kept() { return dog == null ? area : ALL_DOGS; }
    }
    static Place placeOf(Object raw) {
        Place p = new Place();
        String s = raw instanceof String ? (String) raw : null;
        if (PROGRAMS.contains(s)) {
            if (!WCF_AppTracks.opens(s)) throw stop(403, 'forbidden');
            p.area = s;
            return p;
        }
        if (s != ALL_DOGS) {
            p.dog = WCF_AppNextClass.toId(s, Dog__c.SObjectType);
            if (p.dog == null) throw stop(400, 'bad_request');
        } else p.area = ALL_DOGS;
        if (WCF_AppTracks.closed(WCF_AppTracks.K9) || !Schema.SObjectType.Dog__c.isAccessible() || !Schema.SObjectType.WCF_Handler_Upload__c.isAccessible()) throw stop(403, 'forbidden');
        if (p.dog != null && [SELECT COUNT() FROM Dog__c WHERE Id = :p.dog WITH USER_MODE] == 0) throw stop(404, 'not_found');
        return p;
    }

    // =========================== reading ===========================

    /** One document: the File, what is kept about it, and where it is. */
    class Paper {
        Id doc, dog;
        WCF_Document__c kept;
        /** The record it hangs on instead of the dog itself, such as a vaccination. Staff change it there. */
        String under;
        Boolean here = true;
        List<ContentVersion> versions = new List<ContentVersion>();
        ContentVersion now() { return versions[0]; }
        /** What someone was looking at, so nobody saves over a change they haven't seen. */
        String seen() {
            String all = now().Id + '|' + now().Title + '|' + (kept == null ? '' : kept.LastModifiedDate.formatGmt('yyyy-MM-dd HH:mm:ss.SSS'));
            return EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', Blob.valueOf(all))).left(24);
        }
    }

    static Map<String, Object> documents(Place p) {
        List<Object> here = new List<Object>(), off = new List<Object>();
        Map<Id, String> dogs = new Map<Id, String>();
        if (p.area == ALL_DOGS) for (Dog__c d : [SELECT Id, Name FROM Dog__c WITH USER_MODE ORDER BY Name LIMIT :MOST]) dogs.put(d.Id, d.Name);
        for (Paper x : p.area == ALL_DOGS ? SYS.onDogs(dogs.keySet(), new Map<Id, String>()) : papers(p)) (x.here ? here : off).add(told(x, dogs.get(x.dog)));
        return new Map<String, Object>{ 'place' => p.dog == null ? p.area : (String) p.dog, 'mayChange' => p.mayChange(), 'documents' => here, 'off' => off };
    }
    static List<Paper> papers(Place p) { return p.dog == null ? SYS.ofProgram(p.area) : SYS.onDogs(new Set<Id>{ p.dog }, records(p.dog)); }

    static Map<String, Object> told(Paper x, String dogName) {
        ContentVersion v = x.now();
        List<Object> earlier = new List<Object>();
        for (Integer i = 1; i < x.versions.size(); i++) earlier.add(version(x.versions[i]));
        Map<String, Object> m = version(v);
        m.putAll(new Map<String, Object>{ 'doc' => x.doc, 'version' => v.Id, 'name' => v.Title, 'dogId' => x.dog, 'dogName' => dogName, 'under' => x.under, 'earlier' => earlier, 'seen' => x.seen(),
            'kind' => x.kept?.Kind__c, 'on' => ymd(x.kept?.Dated_On__c), 'until' => ymd(x.kept?.Good_Until__c), 'note' => x.kept?.Note__c,
            'offAt' => x.here ? null : iso(x.kept?.Removed_On__c), 'offBy' => x.here ? null : x.kept?.Removed_By__r?.Name });
        return m;
    }
    static Map<String, Object> version(ContentVersion v) {
        return new Map<String, Object>{ 'version' => v.Id, 'type' => v.FileExtension == null ? null : v.FileExtension.toLowerCase(), 'size' => v.ContentSize, 'addedAt' => iso(v.CreatedDate), 'addedBy' => v.CreatedBy.Name };
    }

    /** The document someone named, only where they named it. */
    static Paper one(Place p, Object raw) {
        Id doc = WCF_AppNextClass.toId(raw, ContentDocument.SObjectType);
        if (doc == null) throw stop(400, 'bad_request');
        for (Paper x : papers(p)) if (x.doc == doc) return x;
        throw stop(404, 'not_found');
    }

    static void sendFile(Place p, Object rawDoc, Object rawVersion) {
        Id v = WCF_AppNextClass.toId(rawVersion, ContentVersion.SObjectType), doc = WCF_AppNextClass.toId(rawDoc, ContentDocument.SObjectType);
        if (doc == null || (rawVersion != null && v == null)) throw stop(400, 'bad_request');
        ContentVersion found;
        // A paper its handler sent is on the dog too. WCF_AppDogs lists those, so they open here as well; a receipt never does.
        if (p.dog != null && SYS.fromHandlers(new Set<Id>{ p.dog }, true).contains(doc)) found = SYS.latest(doc);
        else for (ContentVersion x : one(p, doc).versions) if (x.Id == v || (v == null && found == null)) found = x;
        if (found == null) throw stop(404, 'not_found');
        if (found.ContentSize == null || found.ContentSize > MAX_FILE) throw stop(409, 'too_big');
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = 200;
        res.addHeader('Content-Type', 'application/octet-stream');
        res.addHeader('Cache-Control', 'no-store');
        res.addHeader('X-WCF-Contact', doc);
        res.addHeader('X-WCF-Type', found.FileExtension == null ? '' : found.FileExtension.toLowerCase());
        res.addHeader('X-WCF-Name', EncodingUtil.urlEncode(found.Title, 'UTF-8'));
        res.responseBody = SYS.read(found.Id);
    }

    // --------------------------- what Salesforce has about a dog, beside its documents ---------------------------

    /** Records of a dog that a file can hang on, with what to call each. Only the kinds this person's Salesforce access opens. */
    static Map<Id, String> records(Id dog) {
        Map<Id, String> out = new Map<Id, String>();
        if (Schema.SObjectType.Vaccination_Name__c.isAccessible())
            for (Vaccination_Name__c x : [SELECT Id FROM Vaccination_Name__c WHERE Dog__c = :dog WITH USER_MODE LIMIT 500]) out.put(x.Id, 'Vaccination');
        if (Schema.SObjectType.Medical_Visit__c.isAccessible())
            for (Medical_Visit__c x : [SELECT Id FROM Medical_Visit__c WHERE Dog__c = :dog WITH USER_MODE LIMIT 500]) out.put(x.Id, 'Vet visit');
        if (Schema.SObjectType.Evaluation__c.isAccessible())
            for (Evaluation__c x : [SELECT Id FROM Evaluation__c WHERE Dog__c = :dog WITH USER_MODE LIMIT 500]) out.put(x.Id, 'Evaluation');
        if (Schema.SObjectType.Training_Record__c.isAccessible())
            for (Training_Record__c x : [SELECT Id FROM Training_Record__c WHERE Dog__c = :dog WITH USER_MODE LIMIT 500]) out.put(x.Id, 'Training record');
        return out;
    }
    /** Shots and vet visits typed in Salesforce. null: this person's Salesforce access doesn't open them, which is not the same as none. */
    static Map<String, Object> recorded(Id dog) {
        List<Object> shots, visits;
        if (Schema.SObjectType.Vaccination_Name__c.isAccessible()) {
            shots = new List<Object>();
            for (Vaccination_Name__c x : [SELECT Id, Vaccine_Type__c, Date_Given__c, Due_Date__c, Valid_Until__c FROM Vaccination_Name__c WHERE Dog__c = :dog
                    WITH USER_MODE ORDER BY Date_Given__c DESC NULLS LAST, Vaccine_Type__c LIMIT 500])
                shots.add(new Map<String, Object>{ 'id' => x.Id, 'what' => x.Vaccine_Type__c, 'on' => ymd(x.Date_Given__c), 'due' => ymd(x.Due_Date__c == null ? x.Valid_Until__c : x.Due_Date__c) });
        }
        if (Schema.SObjectType.Medical_Visit__c.isAccessible()) {
            visits = new List<Object>();
            for (Medical_Visit__c x : [SELECT Id, Visit_Date__c, Reason_Chief_Complaint__c, Follow_Up_Date__c FROM Medical_Visit__c WHERE Dog__c = :dog
                    WITH USER_MODE ORDER BY Visit_Date__c DESC NULLS LAST LIMIT 500])
                visits.add(new Map<String, Object>{ 'id' => x.Id, 'what' => x.Reason_Chief_Complaint__c, 'on' => ymd(x.Visit_Date__c), 'due' => ymd(x.Follow_Up_Date__c) });
        }
        return new Map<String, Object>{ 'shots' => shots, 'visits' => visits };
    }

    // =========================== writing ===========================

    static Id add(Place p, Map<String, Object> b, Blob data) {
        only(b, new Set<String>{ 'place', 'name', 'kind', 'on', 'until', 'note', 'type', 'key' });
        String key = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId()), type = fileType(b, data), name = nameOf(b);
        if (key == null) throw stop(400, 'bad_request');
        WCF_Document__c d = details(p, b);
        d.Save_Key__c = key;
        // Sent again because the answer was lost: the document made the first time is the answer.
        Id had = SYS.byKey(key);
        return had != null ? had : SYS.add(p, d, name, type, data);
    }

    /** Off and back do nothing when it is already so: the first answer may have been lost. */
    static Id change(String step, Place p, Map<String, Object> b, Blob data) {
        Paper x = one(p, b.get('doc'));
        if (x.under != null) throw stop(409, 'elsewhere');
        if (step == 'off' || step == 'back') {
            only(b, new Set<String>{ 'place', 'doc' });
            if (x.here && step == 'off') SYS.off(p, x);
            else if (!x.here && step == 'back') SYS.back(p, x);
            return x.doc;
        }
        if (!x.here) throw stop(409, 'changed');
        if (step == 'newer') newer(x, b, data); else save(p, x, b);
        return x.doc;
    }

    static void newer(Paper x, Map<String, Object> b, Blob data) {
        only(b, new Set<String>{ 'place', 'doc', 'seen', 'type' });
        String type = fileType(b, data);
        // The same file again, because the first answer was lost: it is already the newest.
        if (x.now().Checksum == EncodingUtil.convertToHex(Crypto.generateDigest('MD5', data))) return;
        if (b.get('seen') != x.seen()) throw stop(409, 'changed');
        SYS.newer(x, type, data);
    }

    static void save(Place p, Paper x, Map<String, Object> b) {
        only(b, new Set<String>{ 'place', 'doc', 'seen', 'name', 'kind', 'on', 'until', 'note' });
        String name = nameOf(b);
        WCF_Document__c d = details(p, b);
        if (b.get('seen') != x.seen()) throw stop(409, 'changed');
        d.Id = SYS.kept(p, x);
        SYS.put(d);
        if (x.now().Title != name) SYS.rename(x, name);
    }

    static WCF_Document__c details(Place p, Map<String, Object> b) {
        String kind = words(b.get('kind'), 60);
        if (kind == null || !(p.dog == null ? PROGRAM_KINDS : DOG_KINDS).contains(kind)) throw stop(400, 'bad_request');
        return new WCF_Document__c(Kind__c = kind, Dated_On__c = dayOf(b.get('on')), Good_Until__c = dayOf(b.get('until')), Note__c = words(b.get('note'), NOTE_MAX));
    }
    static String nameOf(Map<String, Object> b) {
        String n = words(b.get('name'), NAME_MAX);
        // The dog's photo is found by its title, so no document may take that name.
        if (n == null || n == WCF_DogPhoto.TITLE) throw stop(400, 'bad_name');
        return n;
    }
    static String fileType(Map<String, Object> b, Blob data) {
        if (data == null || data.size() == 0) throw stop(400, 'no_file');
        if (data.size() > MAX_FILE) throw stop(400, 'too_big');
        if (!(b.get('type') instanceof String) || !TYPES.contains((String) b.get('type'))) throw stop(400, 'bad_file');
        return (String) b.get('type');
    }

    // =========================== plumbing ===========================

    static WCF_AppNextClass.StopException stop(Integer status, String code) { return WCF_AppNextClass.stop(status, code); }
    static void only(Map<String, Object> b, Set<String> keys) { if (!keys.containsAll(b.keySet())) throw stop(400, 'bad_request'); }
    static String words(Object raw, Integer max) {
        if (raw == null) return null;
        if (!(raw instanceof String) || ((String) raw).length() > max) throw stop(400, 'bad_request');
        return String.isBlank((String) raw) ? null : ((String) raw).trim();
    }
    static Date dayOf(Object raw) {
        if (raw == null || raw == '') return null;
        Date d;
        if (raw instanceof String && Pattern.matches('(19|20)\\d{2}-\\d{2}-\\d{2}', (String) raw)) try { d = Date.valueOf((String) raw); } catch (Exception e) { d = null; }
        if (d == null || String.valueOf(d) != (String) raw) throw stop(400, 'bad_date');
        return d;
    }
    static String ymd(Date d) { return d == null ? null : String.valueOf(d); }
    static String iso(DateTime t) { return t == null ? null : t.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''); }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfappdocs/v1/').removeEnd('/').toLowerCase();
    }

    /** Files and what is kept about them, after the checks above. Nothing here decides who may. */
    without sharing class Rows {
        // --- reading ---
        List<Paper> ofProgram(String area) {
            Map<Id, WCF_Document__c> kept = new Map<Id, WCF_Document__c>();
            for (WCF_Document__c d : [SELECT Id, File_Id__c, Dog__c, Kind__c, Dated_On__c, Good_Until__c, Note__c, Removed_On__c, Removed_By__r.Name, LastModifiedDate FROM WCF_Document__c
                    WHERE Area__c = :area AND File_Id__c != null ORDER BY CreatedDate DESC LIMIT :MOST]) kept.put((Id) d.File_Id__c, d);
            List<Paper> out = new List<Paper>();
            for (Id doc : kept.keySet()) {
                Paper x = new Paper();
                x.doc = doc;
                x.kept = kept.get(doc);
                x.here = x.kept.Removed_On__c == null;
                out.add(x);
            }
            return withVersions(out);
        }

        /** The Files on these dogs, and on their records: whoever added them, in the app or in Salesforce. Then the ones staff took off. */
        List<Paper> onDogs(Set<Id> dogs, Map<Id, String> records) {
            // A File can be on two dogs, such as one paper for a whole litter.
            Map<String, Paper> out = new Map<String, Paper>();
            if (dogs.isEmpty()) return new List<Paper>();
            Set<Id> theirs = fromHandlers(dogs, false), spots = new Set<Id>(dogs);
            Set<String> docs = new Set<String>();
            spots.addAll(records.keySet());
            for (ContentDocumentLink l : [SELECT LinkedEntityId, ContentDocumentId, ContentDocument.Title FROM ContentDocumentLink WHERE LinkedEntityId IN :spots LIMIT 10000]) {
                if (theirs.contains(l.ContentDocumentId) || l.ContentDocument.Title == WCF_DogPhoto.TITLE) continue;
                Paper x = new Paper();
                x.under = records.get(l.LinkedEntityId);
                x.doc = l.ContentDocumentId;
                x.dog = x.under == null ? l.LinkedEntityId : new List<Id>(dogs)[0];
                if (x.under == null || !out.containsKey(x.doc + ':' + x.dog)) out.put(x.doc + ':' + x.dog, x);
                docs.add(x.doc);
            }
            Map<String, WCF_Document__c> kept = new Map<String, WCF_Document__c>();
            for (WCF_Document__c d : [SELECT Id, File_Id__c, Dog__c, Kind__c, Dated_On__c, Good_Until__c, Note__c, Removed_On__c, Removed_By__r.Name, LastModifiedDate FROM WCF_Document__c
                    WHERE (Dog__c IN :dogs OR File_Id__c IN :docs) AND File_Id__c != null ORDER BY CreatedDate DESC LIMIT :MOST]) {
                kept.put(d.File_Id__c, d);
                if (!dogs.contains(d.Dog__c) || out.containsKey(d.File_Id__c + ':' + d.Dog__c)) continue;
                // Off the dog: taken off here, or in Salesforce.
                Paper x = new Paper();
                x.doc = (Id) d.File_Id__c;
                x.dog = d.Dog__c;
                x.here = false;
                out.put(x.doc + ':' + x.dog, x);
            }
            for (Paper x : out.values()) x.kept = kept.get(x.doc);
            return withVersions(out.values());
        }

        /** The Files handlers sent about these dogs. papers: without the receipts. */
        Set<Id> fromHandlers(Set<Id> dogs, Boolean papers) {
            Set<Id> ups = new Set<Id>(), out = new Set<Id>();
            for (WCF_Handler_Upload__c u : [SELECT Id, Kind__c FROM WCF_Handler_Upload__c WHERE Dog__c IN :dogs AND Stored_In__c = 'Salesforce Files' LIMIT 10000])
                if (!papers || u.Kind__c == 'Dog document') ups.add(u.Id);
            if (!ups.isEmpty()) for (ContentDocumentLink l : [SELECT ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId IN :ups LIMIT 10000]) out.add(l.ContentDocumentId);
            return out;
        }

        /** Newest version first. A File that was deleted in Salesforce has none and is left out. */
        List<Paper> withVersions(List<Paper> all) {
            Map<Id, List<ContentVersion>> byDoc = new Map<Id, List<ContentVersion>>();
            for (Paper x : all) {
                if (!byDoc.containsKey(x.doc)) byDoc.put(x.doc, x.versions);
                x.versions = byDoc.get(x.doc);
            }
            if (!byDoc.isEmpty()) for (ContentVersion v : [SELECT Id, ContentDocumentId, Title, FileExtension, ContentSize, Checksum, CreatedDate, CreatedBy.Name FROM ContentVersion
                    WHERE ContentDocumentId IN :byDoc.keySet() ORDER BY IsLatest DESC, CreatedDate DESC, Id DESC LIMIT 10000]) byDoc.get(v.ContentDocumentId).add(v);
            List<Paper> out = new List<Paper>();
            for (Paper x : all) if (!x.versions.isEmpty()) out.add(x);
            return out;
        }
        ContentVersion latest(Id doc) {
            List<ContentVersion> vs = [SELECT Id, Title, FileExtension, ContentSize FROM ContentVersion WHERE ContentDocumentId = :doc AND IsLatest = true LIMIT 1];
            return vs.isEmpty() ? null : vs[0];
        }
        Blob read(Id version) { return [SELECT VersionData FROM ContentVersion WHERE Id = :version].VersionData; }
        Id byKey(String key) {
            List<WCF_Document__c> ds = [SELECT File_Id__c FROM WCF_Document__c WHERE Save_Key__c = :key AND File_Id__c != null];
            return ds.isEmpty() ? null : (Id) ds[0].File_Id__c;
        }

        // --- writing ---
        void put(WCF_Document__c d) { if (d.Id == null) insert d; else update d; }

        /** The File belongs to our own record first, so taking it off a dog never leaves it without a home. */
        Id add(Place p, WCF_Document__c d, String name, String type, Blob data) {
            d.Area__c = p.kept();
            d.Dog__c = p.dog;
            insert d;
            ContentVersion v = new ContentVersion(Title = name, PathOnClient = path(name, type), VersionData = data, FirstPublishLocationId = d.Id, Description = 'Added in the WCF web app.');
            insert v;
            Id doc = [SELECT ContentDocumentId FROM ContentVersion WHERE Id = :v.Id].ContentDocumentId;
            update new WCF_Document__c(Id = d.Id, File_Id__c = doc);
            if (p.dog != null) insert new ContentDocumentLink(ContentDocumentId = doc, LinkedEntityId = p.dog, ShareType = 'I');
            return doc;
        }
        /** Our record of a document, made now for one that was added in Salesforce. */
        Id kept(Place p, Paper x) {
            if (x.kept != null) return x.kept.Id;
            WCF_Document__c d = new WCF_Document__c(Area__c = p.kept(), Dog__c = p.dog, File_Id__c = x.doc);
            insert d;
            insert new ContentDocumentLink(ContentDocumentId = x.doc, LinkedEntityId = d.Id, ShareType = 'I');
            return d.Id;
        }
        void newer(Paper x, String type, Blob data) {
            insert new ContentVersion(ContentDocumentId = x.doc, Title = x.now().Title, PathOnClient = path(x.now().Title, type), VersionData = data, Description = 'Added in the WCF web app.');
        }
        void rename(Paper x, String name) { update new ContentVersion(Id = x.now().Id, Title = name); }
        void off(Place p, Paper x) {
            Id k = kept(p, x);
            if (p.dog != null) delete [SELECT Id FROM ContentDocumentLink WHERE ContentDocumentId = :x.doc AND LinkedEntityId = :p.dog];
            update new WCF_Document__c(Id = k, Dog__c = p.dog, Removed_On__c = System.now(), Removed_By__c = UserInfo.getUserId());
        }
        void back(Place p, Paper x) {
            if (p.dog != null) insert new ContentDocumentLink(ContentDocumentId = x.doc, LinkedEntityId = p.dog, ShareType = 'I');
            update new WCF_Document__c(Id = x.kept.Id, Removed_On__c = null, Removed_By__c = null);
        }
        String path(String name, String type) { return name.replaceAll('[^A-Za-z0-9 ._-]', '_').removeEndIgnoreCase('.' + type).left(200) + '.' + type; }
    }
}
