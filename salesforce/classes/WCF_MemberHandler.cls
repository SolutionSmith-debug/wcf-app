/**
 * WCF_MemberHandler: what the WCF web app may do for dog handlers, who sign in to the app and have no Salesforce login.
 *
 *   GET  /services/apexrest/wcfmemberhandler/v1/me?contact=<Contact Id>        is this person a handler, and their dogs
 *   GET  /services/apexrest/wcfmemberhandler/v1/uploads?contact=<Contact Id>   what they sent (newest 300) and receipt sums
 *   GET  /services/apexrest/wcfmemberhandler/v1/file?contact=&upload=          one receipt's or record's file (their own)
 *   POST /services/apexrest/wcfmemberhandler/v1/upload?contact=&kind=&dog=&...  a new upload; the body is the file
 *                                                                              (receipts and dog documents) or empty
 *                                                                              (photos and videos stay in app storage)
 *   POST /services/apexrest/wcfmemberhandler/v1/amend   {contact, upload, category, date, amount, vendor, note}
 *   POST /services/apexrest/wcfmemberhandler/v1/remove  {contact, upload}     only until staff have seen it
 *
 * A handler is the Recipient on a Placement whose status is Pending or Active, and can send only for the dogs on those
 * placements. Called by the one "WCF App Member Service" user (permission set WCF_Member_Service), which can reach no
 * object by itself, so this class runs "without sharing" on purpose. The app sends the Contact Id from the signed-in
 * member's own session and checks it again on every answer. Every answer names the Contact it is for.
 * Receipts and dog documents become Files on the upload record, linked to the handler's Contact and to the dog.
 * Contract mirrored in the app's worker/handler-data.ts.
 */
@RestResource(urlMapping='/wcfmemberhandler/v1/*')
global without sharing class WCF_MemberHandler {
    static final Set<String> OPEN = new Set<String>{ 'Pending', 'Active' };
    static final Set<String> KINDS = new Set<String>{ 'Training photo', 'Training video', 'Receipt', 'Dog document' };
    static final Set<String> RECEIPT_CATS = new Set<String>{ 'Food', 'Vet care', 'Medicine', 'Gear', 'Grooming', 'Training', 'Boarding', 'Other' };
    static final Set<String> DOC_CATS = new Set<String>{ 'Vet visit', 'Vaccination record', 'Medication or prescription', 'License or registration', 'Insurance', 'Other' };
    static final Set<String> FILE_TYPES = new Set<String>{ 'application/pdf', 'image/jpeg', 'image/png', 'image/heic' };
    static final Set<String> MEDIA_TYPES = new Set<String>{ 'image/jpeg', 'image/png', 'image/heic', 'video/mp4', 'video/quicktime' };
    static final Map<String, String> EXT = new Map<String, String>{
        'application/pdf' => 'pdf', 'image/jpeg' => 'jpg', 'image/png' => 'png', 'image/heic' => 'heic', 'video/mp4' => 'mp4', 'video/quicktime' => 'mov'
    };
    @TestVisible static final Integer MAX_FILE = 4500000;
    static final Integer PAGE = 300;

    public class StopException extends Exception { public Integer status; public String code; }
    static StopException fail(Integer status, String code) { StopException s = new StopException(code); s.status = status; s.code = code; return s; }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            Contact c = who(req.params.get('contact'));
            if (r == 'me') { send(200, me(c)); return; }
            if (r == 'uploads') { send(200, uploads(c)); return; }
            if (r == 'file') { sendFile(c, req.params.get('upload')); return; }
            throw fail(404, 'not_found');
        } catch (StopException s) {
            send(s.status, err(s.code));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberHandler ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = route(req);
            if (r == 'upload') {
                send(200, newUpload(who(req.params.get('contact')), req.params, req.requestBody));
                return;
            }
            Map<String, Object> b = body(req);
            Contact c = who(b.get('contact') instanceof String ? (String) b.get('contact') : null);
            if (r == 'amend') { send(200, amend(c, b)); return; }
            if (r == 'remove') { send(200, remove(c, b.get('upload') instanceof String ? (String) b.get('upload') : null)); return; }
            throw fail(404, 'not_found');
        } catch (StopException s) {
            Database.rollback(sp);
            send(s.status, err(s.code));
        } catch (Exception e) {
            Database.rollback(sp);
            System.debug(LoggingLevel.ERROR, 'WCF_MemberHandler ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== who and which dogs ===========================
    static Contact who(String raw) {
        Id cid = idOf(raw, Contact.SObjectType);
        if (cid == null) throw fail(400, 'bad_id');
        List<Contact> cs = [SELECT Id FROM Contact WHERE Id = :cid];
        if (cs.isEmpty()) throw fail(404, 'not_found');
        return cs[0];
    }

    /** The open placements that make this person a handler, newest first. */
    static List<Placement__c> placements(Id cid) {
        return [SELECT Id, Dog__c, Dog__r.Name FROM Placement__c
                WHERE Recipient__c = :cid AND Placement_Status__c IN :OPEN AND Dog__c != null
                ORDER BY Placement_Date__c DESC NULLS LAST, CreatedDate DESC LIMIT 10];
    }

    static List<Object> dogList(List<Placement__c> ps) {
        List<Object> dogs = new List<Object>();
        Set<Id> seen = new Set<Id>();
        for (Placement__c p : ps) {
            if (seen.contains(p.Dog__c)) continue;
            seen.add(p.Dog__c);
            dogs.add(new Map<String, Object>{ 'id' => p.Dog__c, 'name' => String.isBlank(p.Dog__r.Name) ? 'Your dog' : p.Dog__r.Name });
        }
        return dogs;
    }

    static Map<String, Object> me(Contact c) {
        List<Placement__c> ps = placements(c.Id);
        return new Map<String, Object>{ 'contactId' => c.Id, 'handler' => !ps.isEmpty(), 'dogs' => dogList(ps) };
    }

    // =========================== what they sent ===========================
    static final String FIELDS = 'Id, Kind__c, Dog__c, Dog__r.Name, Category__c, Taken_On__c, Amount__c, Vendor__c, Handler_Note__c, '
        + 'File_Name__c, File_Type__c, File_Size__c, Stored_In__c, Storage_Key__c, Seen_By_Staff__c, Autofilled__c, Changed_After_Autofill__c, CreatedDate';

    static Map<String, Object> row(WCF_Handler_Upload__c u) {
        return new Map<String, Object>{
            'id' => u.Id, 'kind' => u.Kind__c, 'dogId' => u.Dog__c, 'dogName' => u.Dog__r?.Name, 'category' => u.Category__c,
            'takenOn' => u.Taken_On__c == null ? null : String.valueOf(u.Taken_On__c), 'amount' => u.Amount__c, 'vendor' => u.Vendor__c,
            'note' => u.Handler_Note__c, 'fileName' => u.File_Name__c, 'fileType' => u.File_Type__c, 'fileSize' => u.File_Size__c,
            'storageKey' => u.Stored_In__c == 'App storage' ? u.Storage_Key__c : null, 'seen' => u.Seen_By_Staff__c,
            'createdDate' => u.CreatedDate == null ? null : u.CreatedDate.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\'')
        };
    }

    static WCF_Handler_Upload__c one(Id cid, String raw) {
        Id uid = idOf(raw, WCF_Handler_Upload__c.SObjectType);
        if (uid == null) throw fail(400, 'bad_request');
        List<WCF_Handler_Upload__c> us = Database.query('SELECT ' + FIELDS + ' FROM WCF_Handler_Upload__c WHERE Id = :uid AND Handler__c = :cid');
        if (us.isEmpty()) throw fail(404, 'not_found'); // someone else's reads the same as none at all
        return us[0];
    }

    static Map<String, Object> uploads(Contact c) {
        Id cid = c.Id;
        List<Object> rows = new List<Object>();
        for (WCF_Handler_Upload__c u : Database.query('SELECT ' + FIELDS + ' FROM WCF_Handler_Upload__c WHERE Handler__c = :cid ORDER BY CreatedDate DESC, Id DESC LIMIT ' + PAGE))
            rows.add(row(u));
        List<Object> totals = new List<Object>();
        for (AggregateResult a : [SELECT CALENDAR_YEAR(Taken_On__c) y, CALENDAR_MONTH(Taken_On__c) m, Category__c cat, SUM(Amount__c) amt, COUNT(Id) n
                                  FROM WCF_Handler_Upload__c
                                  WHERE Handler__c = :cid AND Kind__c = 'Receipt' AND Taken_On__c != null AND Amount__c != null
                                  GROUP BY CALENDAR_YEAR(Taken_On__c), CALENDAR_MONTH(Taken_On__c), Category__c LIMIT 2000])
            totals.add(new Map<String, Object>{ 'year' => a.get('y'), 'month' => a.get('m'), 'category' => a.get('cat'), 'amount' => a.get('amt'), 'count' => a.get('n') });
        return new Map<String, Object>{ 'contactId' => cid, 'dogs' => dogList(placements(cid)), 'uploads' => rows, 'totals' => totals };
    }

    // =========================== a new upload ===========================
    static Map<String, Object> newUpload(Contact c, Map<String, String> p, Blob data) {
        String kind = p.get('kind');
        if (!KINDS.contains(kind)) throw fail(400, 'bad_request');
        List<Placement__c> ps = placements(c.Id);
        if (ps.isEmpty()) throw fail(400, 'not_handler');
        Id dogId = idOf(p.get('dog'), Dog__c.SObjectType);
        Placement__c pl;
        for (Placement__c x : ps) if (x.Dog__c == dogId) { pl = x; break; }
        if (pl == null) throw fail(400, 'not_your_dog');

        Boolean media = kind == 'Training photo' || kind == 'Training video';
        String type = p.get('type');
        Integer size = data == null ? 0 : data.size();
        WCF_Handler_Upload__c u = new WCF_Handler_Upload__c(
            Handler__c = c.Id, Dog__c = dogId, Placement__c = pl.Id, Kind__c = kind,
            Taken_On__c = day(p.get('date'), true), Handler_Note__c = text(p.get('note'), 500),
            File_Name__c = text(p.get('name'), 120), File_Type__c = type,
            Stored_In__c = media ? 'App storage' : 'Salesforce Files'
        );
        if (media) {
            String key = p.get('key');
            if (!MEDIA_TYPES.contains(type) || key == null || !Pattern.matches('handler/[0-9a-f-]{36}', key)) throw fail(400, 'bad_request');
            if (kind == 'Training photo' ? !type.startsWith('image/') : !type.startsWith('video/')) throw fail(400, 'bad_file');
            u.Storage_Key__c = key;
            u.File_Size__c = number(p.get('size'));
            if (size > 0) throw fail(400, 'bad_request');
        } else {
            if (!FILE_TYPES.contains(type) || size == 0 || size > MAX_FILE) throw fail(400, 'bad_file');
            u.File_Size__c = size;
            details(u, kind, p.get('category'), p.get('date'), p.get('amount'), p.get('vendor'));
            u.Autofilled__c = kind == 'Receipt' && p.get('autofilled') == '1';
            u.Changed_After_Autofill__c = u.Autofilled__c && p.get('changed') == '1';
        }
        insert u;
        if (!media) attach(u, c.Id, dogId, data);
        return new Map<String, Object>{ 'contactId' => c.Id, 'dogs' => dogList(ps), 'upload' => row(one(c.Id, u.Id)) };
    }

    /** The File lives on the upload record and is shared with the Contact and the dog, so it shows on both. (No Visibility:
     *  without Experience Cloud a link to a Contact allows only the default.) */
    static void attach(WCF_Handler_Upload__c u, Id cid, Id dogId, Blob data) {
        String name = String.isBlank(u.File_Name__c) ? (u.Kind__c == 'Receipt' ? 'Receipt' : 'Dog document') : u.File_Name__c;
        String ext = EXT.get(u.File_Type__c);
        String path = name.replaceAll('[^A-Za-z0-9 ._-]', '_').removeEnd('.' + ext) + '.' + ext;
        ContentVersion v = new ContentVersion(Title = name.left(255), PathOnClient = path, VersionData = data, FirstPublishLocationId = u.Id,
            Description = u.Kind__c + (u.Taken_On__c == null ? '' : ', ' + String.valueOf(u.Taken_On__c)));
        insert v;
        Id docId = [SELECT ContentDocumentId FROM ContentVersion WHERE Id = :v.Id].ContentDocumentId;
        insert new List<ContentDocumentLink>{
            new ContentDocumentLink(ContentDocumentId = docId, LinkedEntityId = cid, ShareType = 'I'),
            new ContentDocumentLink(ContentDocumentId = docId, LinkedEntityId = dogId, ShareType = 'I')
        };
    }

    /** Receipts: category, date and amount are needed; store is optional. Dog documents: category and date. */
    static void details(WCF_Handler_Upload__c u, String kind, String category, String dateRaw, String amountRaw, String vendor) {
        Set<String> cats = kind == 'Receipt' ? RECEIPT_CATS : DOC_CATS;
        if (!cats.contains(category)) throw fail(400, 'bad_request');
        Date d = day(dateRaw, false);
        u.Category__c = category;
        u.Taken_On__c = d;
        if (kind == 'Receipt') {
            Decimal amt = money(amountRaw);
            if (amt == null) throw fail(400, 'bad_request');
            u.Amount__c = amt;
            u.Vendor__c = text(vendor, 80);
        } else if (String.isNotBlank(amountRaw) || String.isNotBlank(vendor)) {
            throw fail(400, 'bad_request');
        }
    }

    // =========================== correct, take back, read the file ===========================
    static Map<String, Object> amend(Contact c, Map<String, Object> b) {
        WCF_Handler_Upload__c u = one(c.Id, b.get('upload') instanceof String ? (String) b.get('upload') : null);
        if (u.Kind__c != 'Receipt' && u.Kind__c != 'Dog document') throw fail(400, 'not_editable');
        String amount = b.get('amount') == null ? null : String.valueOf(b.get('amount'));
        details(u, u.Kind__c, str(b.get('category')), str(b.get('date')), amount, str(b.get('vendor')));
        u.Handler_Note__c = text(str(b.get('note')), 500);
        if (u.Autofilled__c) u.Changed_After_Autofill__c = true;
        u.Amended_On__c = System.now();
        update u;
        return new Map<String, Object>{ 'contactId' => c.Id, 'dogs' => dogList(placements(c.Id)), 'upload' => row(one(c.Id, u.Id)) };
    }

    /** Gone for good, file included, not left in the recycle bin. Not once staff have seen it. */
    static Map<String, Object> remove(Contact c, String raw) {
        WCF_Handler_Upload__c u = one(c.Id, raw);
        if (u.Seen_By_Staff__c) throw fail(400, 'already_seen');
        String key = u.Stored_In__c == 'App storage' ? u.Storage_Key__c : null;
        Set<Id> docIds = new Set<Id>();
        for (ContentDocumentLink l : [SELECT ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId = :u.Id]) docIds.add(l.ContentDocumentId);
        List<ContentDocument> docs = [SELECT Id FROM ContentDocument WHERE Id IN :docIds];
        List<SObject> gone = new List<SObject>();
        gone.addAll(docs);
        gone.add(u);
        delete gone;
        Database.emptyRecycleBin(gone);
        return new Map<String, Object>{ 'contactId' => c.Id, 'removed' => true, 'storageKey' => key };
    }

    static void sendFile(Contact c, String raw) {
        WCF_Handler_Upload__c u = one(c.Id, raw);
        if (u.Stored_In__c != 'Salesforce Files') throw fail(404, 'not_found');
        List<ContentDocumentLink> ls = [SELECT ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId = :u.Id LIMIT 1];
        if (ls.isEmpty()) throw fail(404, 'not_found');
        Id docId = ls[0].ContentDocumentId;
        List<ContentVersion> vs = [SELECT VersionData FROM ContentVersion WHERE ContentDocumentId = :docId AND IsLatest = true LIMIT 1];
        if (vs.isEmpty()) throw fail(404, 'not_found');
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = 200;
        res.addHeader('Content-Type', FILE_TYPES.contains(u.File_Type__c) ? u.File_Type__c : 'application/octet-stream');
        res.addHeader('Cache-Control', 'no-store');
        res.addHeader('X-WCF-Contact', c.Id);
        res.responseBody = vs[0].VersionData;
    }

    // =========================== helpers ===========================
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfmemberhandler/v1/').removeEnd('/').toLowerCase();
    }
    static Id idOf(String raw, Schema.SObjectType t) {
        if (String.isBlank(raw) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', raw)) return null;
        try {
            Id i = Id.valueOf(raw);
            return i.getSobjectType() == t ? i : null;
        } catch (Exception e) {
            return null;
        }
    }
    /** A day from 2000 to tomorrow. Required unless optional is true. */
    static Date day(String raw, Boolean optional) {
        if (String.isBlank(raw)) { if (optional) return null; throw fail(400, 'bad_request'); }
        if (!Pattern.matches('\\d{4}-\\d{2}-\\d{2}', raw)) throw fail(400, 'bad_request');
        Date d;
        try { d = Date.valueOf(raw); } catch (Exception e) { throw fail(400, 'bad_request'); }
        if (String.valueOf(d) != raw || d < Date.newInstance(2000, 1, 1) || d > Date.today().addDays(2)) throw fail(400, 'bad_request');
        return d;
    }
    static Decimal money(String raw) {
        if (String.isBlank(raw) || !Pattern.matches('\\d{1,6}(\\.\\d{1,2})?', raw.trim())) return null;
        Decimal d = Decimal.valueOf(raw.trim());
        return d > 0 && d <= 100000 ? d.setScale(2) : null;
    }
    static Decimal number(String raw) {
        return String.isNotBlank(raw) && Pattern.matches('\\d{1,12}', raw) ? Decimal.valueOf(raw) : null;
    }
    static String text(String raw, Integer max) {
        if (raw == null) return null;
        String t = raw.replaceAll('[\\x00-\\x09\\x0B-\\x1F\\x7F]', '').trim();
        if (t.length() > max) throw fail(400, 'bad_request');
        return String.isBlank(t) ? null : t;
    }
    static String str(Object o) { return o == null ? null : (o instanceof String ? (String) o : String.valueOf(o)); }
    static Map<String, Object> body(RestRequest req) {
        Object o;
        try { o = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString()); } catch (Exception e) { throw fail(400, 'bad_request'); }
        if (!(o instanceof Map<String, Object>)) throw fail(400, 'bad_request');
        return (Map<String, Object>) o;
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
