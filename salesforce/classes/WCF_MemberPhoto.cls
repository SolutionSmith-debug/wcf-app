/**
 * WCF_MemberPhoto: members' profile photos, for the WCF web app (members have no Salesforce login).
 *
 *   GET  /services/apexrest/wcfmemberphoto/v1/me?contact=<Contact Id>                whether that person has a photo
 *   GET  /services/apexrest/wcfmemberphoto/v1/photo?contact=<Contact Id>             that person's own photo (the JPEG)
 *   GET  /services/apexrest/wcfmemberphoto/v1/peer?contact=<Contact Id>&photo=<Id>   another member's photo (a File Id from
 *                                                                                   WCF_MemberApi's classmates or graduates
 *                                                                                   list), only while that person is
 *                                                                                   listed to them (WCF_MemberApi.canSee)
 *   POST /services/apexrest/wcfmemberphoto/v1/photo?contact=<Contact Id>             body = the JPEG; takes the place of
 *                                                                                   any photo they had
 *   POST /services/apexrest/wcfmemberphoto/v1/remove?contact=<Contact Id>            deletes their photo
 *
 * Seth, Dec 21 2026: members add a photo when they create their account ("Not now" allowed); staff see it, and so do
 * the people who see the member's first name and last initial (classmates, and graduates once both have finished).
 *
 * A photo is a Salesforce File titled TITLE, linked to the Contact, so it shows in the Contact's Files. Staff take one
 * away by deleting the File or removing it from the record: only a File still linked to the Contact counts. Replacing
 * or removing a photo deletes the old File for good (not left in the recycle bin).
 *
 * Called by the one "WCF App Member Service" user (permission set WCF_Member_Service), which can reach no object by
 * itself, so this class runs "without sharing" on purpose. The app sends the Contact Id from the signed-in member's own
 * session and checks it again on every answer: JSON answers name the Contact (contactId), pictures carry it in the
 * X-WCF-Contact header. The app also takes every JPEG apart again before anyone sees it. Mirrored in worker/photo-data.ts.
 */
@RestResource(urlMapping='/wcfmemberphoto/v1/*')
global without sharing class WCF_MemberPhoto {
    public static final String TITLE = 'Profile photo (WCF app)';
    public static final Integer MAX_BYTES = 1000000;
    static final Set<String> JPEG = new Set<String>{ 'JPG', 'JPEG' };

    public class StopException extends Exception { public Integer status; public String code; }
    static StopException fail(Integer status, String code) { StopException s = new StopException(code); s.status = status; s.code = code; return s; }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            if (r == 'me') {
                Contact c = who(req, 1);
                send(200, new Map<String, Object>{ 'contactId' => c.Id, 'photo' => photoOf(c.Id) != null });
                return;
            }
            if (r == 'photo') { Contact c = who(req, 1); sendPicture(c.Id, photoOf(c.Id)); return; }
            if (r == 'peer') { Contact c = who(req, 2); sendPicture(c.Id, peer(c.Id, req.params.get('photo'))); return; }
            throw fail(404, 'not_found');
        } catch (StopException s) {
            send(s.status, err(s.code));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_MemberPhoto ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        Savepoint sp = Database.setSavepoint();
        try {
            String r = route(req);
            if (r != 'photo' && r != 'remove') throw fail(404, 'not_found');
            Contact c = who(req, 1);
            if (r == 'photo') save(c.Id, req.requestBody);
            else drop(c.Id);
            send(200, new Map<String, Object>{ 'contactId' => c.Id, 'photo' => r == 'photo' });
        } catch (StopException s) {
            Database.rollback(sp);
            send(s.status, err(s.code));
        } catch (Exception e) {
            Database.rollback(sp);
            System.debug(LoggingLevel.ERROR, 'WCF_MemberPhoto POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    // =========================== whose photo ===========================
    /** The newest File titled TITLE still linked to each of these Contacts. Contacts without one are left out. */
    public static Map<Id, Id> photosFor(Set<Id> cids) {
        Map<Id, Id> out = new Map<Id, Id>();
        if (cids == null || cids.isEmpty()) return out;
        Map<Id, DateTime> newest = new Map<Id, DateTime>();
        // Salesforce lets a File link query filter on the File's title only for one record at a time, so the title is
        // checked here instead.
        for (ContentDocumentLink l : [SELECT LinkedEntityId, ContentDocumentId, ContentDocument.Title, ContentDocument.CreatedDate
                FROM ContentDocumentLink WHERE LinkedEntityId IN :cids]) {
            if (l.ContentDocument.Title != TITLE) continue;
            DateTime t = l.ContentDocument.CreatedDate;
            if (newest.containsKey(l.LinkedEntityId) && newest.get(l.LinkedEntityId) >= t) continue;
            newest.put(l.LinkedEntityId, t);
            out.put(l.LinkedEntityId, l.ContentDocumentId);
        }
        return out;
    }
    static Id photoOf(Id cid) { return photosFor(new Set<Id>{ cid }).get(cid); }

    /**
     * A photo from one of the viewer's lists: only one Contact's current photo, and only while the viewer may see that
     * person. Every other case reads as "not found", so nobody learns whose a File is.
     */
    static Id peer(Id viewer, String raw) {
        Id docId = idOf(raw, ContentDocument.SObjectType);
        if (docId == null) throw fail(404, 'not_found');
        Set<Id> people = new Set<Id>();
        for (ContentDocumentLink l : [SELECT LinkedEntityId FROM ContentDocumentLink WHERE ContentDocumentId = :docId])
            if (l.LinkedEntityId.getSObjectType() == Contact.SObjectType) people.add(l.LinkedEntityId);
        if (people.size() != 1) throw fail(404, 'not_found');
        Id other = new List<Id>(people)[0];
        // photoOf checks the title: only that person's current photo File passes.
        if (photoOf(other) != docId || !WCF_MemberApi.canSee(viewer, other)) throw fail(404, 'not_found');
        return docId;
    }

    // =========================== save, remove, send ===========================
    static void save(Id cid, Blob body) {
        if (body == null || body.size() == 0) throw fail(400, 'no_file');
        if (body.size() > MAX_BYTES) throw fail(400, 'too_big');
        if (!EncodingUtil.base64Encode(body).startsWith('/9j/')) throw fail(400, 'bad_file'); // FF D8 FF: a JPEG
        drop(cid);
        ContentVersion v = new ContentVersion(Title = TITLE, PathOnClient = 'profile-photo.jpg', VersionData = body,
            Description = 'Added by the member in the WCF app. Delete it, or remove it from the record, to take it off the app.');
        insert v;
        Id docId = [SELECT ContentDocumentId FROM ContentVersion WHERE Id = :v.Id].ContentDocumentId;
        // No Visibility: without Experience Cloud a link to a Contact allows only the default.
        insert new ContentDocumentLink(ContentDocumentId = docId, LinkedEntityId = cid, ShareType = 'I');
    }

    /** Every photo File on this Contact, gone for good. */
    static void drop(Id cid) {
        Set<Id> docIds = new Set<Id>();
        for (ContentDocumentLink l : [SELECT ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId = :cid AND ContentDocument.Title = :TITLE])
            docIds.add(l.ContentDocumentId);
        if (docIds.isEmpty()) return;
        List<ContentDocument> docs = [SELECT Id FROM ContentDocument WHERE Id IN :docIds];
        delete docs;
        Database.emptyRecycleBin(docs);
    }

    /** The picture itself, for `viewer` (the signed-in member), if it is a JPEG the app can show. WCF_MemberForum sends a post's photo with it too. */
    public static void sendPicture(Id viewer, Id docId) {
        if (docId == null) throw fail(404, 'not_found');
        List<ContentVersion> vs = [SELECT Id, ContentSize, FileType FROM ContentVersion WHERE ContentDocumentId = :docId AND IsLatest = true LIMIT 1];
        if (vs.isEmpty() || vs[0].ContentSize == null || vs[0].ContentSize > MAX_BYTES || !JPEG.contains(vs[0].FileType)) throw fail(404, 'not_found');
        Blob data = [SELECT VersionData FROM ContentVersion WHERE Id = :vs[0].Id].VersionData;
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = 200;
        res.addHeader('Content-Type', 'image/jpeg');
        res.addHeader('Cache-Control', 'no-store');
        res.addHeader('X-WCF-Contact', viewer);
        res.responseBody = data;
    }

    // =========================== helpers ===========================
    /** The Contact named by ?contact=, with exactly `params` parameters in all (so nothing else can be asked). */
    static Contact who(RestRequest req, Integer params) {
        if (req.params.size() != params) throw fail(400, 'bad_request');
        Id cid = idOf(req.params.get('contact'), Contact.SObjectType);
        if (cid == null) throw fail(400, 'bad_id');
        List<Contact> cs = [SELECT Id FROM Contact WHERE Id = :cid];
        if (cs.isEmpty()) throw fail(404, 'not_found');
        return cs[0];
    }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfmemberphoto/v1/').removeEnd('/').toLowerCase();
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
