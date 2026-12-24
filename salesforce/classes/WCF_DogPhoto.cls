/**
 * WCF_DogPhoto: one photo for each dog, for the WCF web app (Seth, Dec 23 2026: "The dogs should have pictures too").
 *
 * A Salesforce File titled TITLE, linked to the Dog, so it shows in the dog's Files. Staff take one away by deleting the
 * File or removing it from the record. A new photo takes the place of the old one, which is deleted for good.
 *
 * No route of its own. WCF_MemberHandler calls it for a handler, only for a dog placed with them, and WCF_AppHandler for
 * staff who can see that dog. Both decide first; this class runs "without sharing" because a File follows the dog, not
 * whoever added it. The app takes every JPEG apart again before anyone sees it (worker/jpeg.ts).
 */
public without sharing class WCF_DogPhoto {
    public static final String TITLE = 'Dog photo (WCF app)';

    /** The newest File titled TITLE on each of these dogs. Dogs without one are left out. */
    public static Map<Id, Id> photosFor(Set<Id> dogIds) {
        Map<Id, Id> out = new Map<Id, Id>();
        if (dogIds == null || dogIds.isEmpty()) return out;
        Map<Id, DateTime> newest = new Map<Id, DateTime>();
        // As in WCF_MemberPhoto: a link query over several records can't filter on the File's title.
        for (ContentDocumentLink l : [SELECT LinkedEntityId, ContentDocumentId, ContentDocument.Title, ContentDocument.CreatedDate
                FROM ContentDocumentLink WHERE LinkedEntityId IN :dogIds]) {
            if (l.ContentDocument.Title != TITLE) continue;
            DateTime t = l.ContentDocument.CreatedDate;
            if (newest.containsKey(l.LinkedEntityId) && newest.get(l.LinkedEntityId) >= t) continue;
            newest.put(l.LinkedEntityId, t);
            out.put(l.LinkedEntityId, l.ContentDocumentId);
        }
        return out;
    }
    public static Id photoOf(Id dogId) { return photosFor(new Set<Id>{ dogId }).get(dogId); }

    /** Why this can't be a dog's photo, or null when it can. */
    public static String problem(Blob body) {
        if (body == null || body.size() == 0) return 'no_file';
        if (body.size() > WCF_MemberPhoto.MAX_BYTES) return 'too_big';
        return EncodingUtil.base64Encode(body).startsWith('/9j/') ? null : 'bad_file'; // FF D8 FF: a JPEG
    }

    /** Put this photo on the dog, in place of any it had. Check problem() first. */
    public static void save(Id dogId, Blob body) {
        List<ContentDocument> old = new List<ContentDocument>();
        for (ContentDocumentLink l : [SELECT ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId = :dogId AND ContentDocument.Title = :TITLE])
            old.add(new ContentDocument(Id = l.ContentDocumentId));
        if (!old.isEmpty()) {
            // Salesforce may keep someone from deleting a File another person added. Then the old one stays on the record, and
            // the newest is still the one shown (photosFor).
            List<ContentDocument> gone = new List<ContentDocument>();
            List<Database.DeleteResult> rs = Database.delete(old, false);
            for (Integer i = 0; i < rs.size(); i++) if (rs[i].isSuccess()) gone.add(old[i]);
            if (!gone.isEmpty()) Database.emptyRecycleBin(gone);
        }
        ContentVersion v = new ContentVersion(Title = TITLE, PathOnClient = 'dog-photo.jpg', VersionData = body,
            Description = 'Added in the WCF app. Delete it, or remove it from the record, to take it off the app.');
        insert v;
        Id docId = [SELECT ContentDocumentId FROM ContentVersion WHERE Id = :v.Id].ContentDocumentId;
        insert new ContentDocumentLink(ContentDocumentId = docId, LinkedEntityId = dogId, ShareType = 'I');
    }
}
