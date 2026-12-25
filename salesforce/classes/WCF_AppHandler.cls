/**
 * WCF_AppHandler: staff in the WCF web app see what dog handlers sent.
 *
 *   GET  /services/apexrest/wcfapphandler/v1/uploads?show=new|all|media   newest 200 uploads (new = not yet seen; media = photos and
 *                                                                  videos only, largest first), how many more there are than
 *                                                                  that, and this year's receipt totals per dog
 *   GET  /services/apexrest/wcfapphandler/v1/media?id=<upload Id>   where one photo or video is in the app's storage, so the
 *                                                                  app can play it for this user
 *   POST /services/apexrest/wcfapphandler/v1/seen   {id}            mark one seen (the handler can no longer take it back)
 *   POST /services/apexrest/wcfapphandler/v1/remove {id}            delete one photo or video's record, seen or not, and give back where
 *                                                                  the file is, so the app deletes that too. Never a receipt or dog record
 *   GET, POST .../wcfapphandler/v1/dog-photo?dog=<Dog Id>            that dog's photo; the body is the JPEG
 *   GET  /services/apexrest/wcfapphandler/v1/due                    every dog record of handlers with an open placement, for
 *                                                                  that dog, with its next due date; the app works out which
 *                                                                  are coming due (the newest record of a kind counts)
 *   GET  /services/apexrest/wcfapphandler/v1/practice?weeks=8       every handler with an open placement, and the practice
 *                                                                  sessions logged in those weeks (and the week before),
 *                                                                  and how each command is going, as the handler set it
 *
 * Runs as the signed-in staff user: "with sharing" and every query in user mode, so their profile, permission sets
 * (WCF Handler Uploads) and sharing decide what they see. Contract mirrored in the app's worker/handler-staff.ts.
 */
@RestResource(urlMapping='/wcfapphandler/v1/*')
global with sharing class WCF_AppHandler {
    static final Set<String> OPEN = new Set<String>{ 'Pending', 'Active' };
    /** How many uploads one list holds: the newest. What that leaves out is counted, so the page can say so. */
    @TestVisible static Integer LIST_MAX = 200;
    public class StopException extends Exception { public Integer status; public String code; }
    static StopException fail(Integer status, String code) { StopException s = new StopException(code); s.status = status; s.code = code; return s; }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            if (r == 'uploads') {
                String show = req.params.get('show');
                if (show != 'new' && show != 'all' && show != 'media') throw fail(400, 'bad_request');
                send(200, uploads(show));
                return;
            }
            if (r == 'media') { send(200, media(req.params.get('id'))); return; }
            if (r == 'due') { send(200, due()); return; }
            if (r == 'practice') {
                String w = req.params.get('weeks');
                if (String.isBlank(w) || !Pattern.matches('\\d{1,2}', w) || Integer.valueOf(w) < 1 || Integer.valueOf(w) > 26) throw fail(400, 'bad_request');
                send(200, practice(Integer.valueOf(w)));
                return;
            }
            if (r == 'dog-photo') { Id dogId = dog(req.params.get('dog')); WCF_MemberPhoto.sendPicture(dogId, WCF_DogPhoto.photoOf(dogId)); return; }
            throw fail(404, 'not_found');
        } catch (WCF_MemberPhoto.StopException s) {
            send(s.status, err(s.code)); // a dog without a photo: sendPicture says so in its own words
        } catch (StopException s) {
            send(s.status, err(s.code));
        } catch (QueryException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppHandler ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            if (r == 'dog-photo') {
                Id dogId = dog(req.params.get('dog'));
                // Whoever looks after handlers' uploads: the same role that marks one seen.
                if (!Schema.SObjectType.WCF_Handler_Upload__c.fields.Seen_By_Staff__c.isUpdateable()) throw fail(403, 'forbidden');
                String no = WCF_DogPhoto.problem(req.requestBody);
                if (no != null) throw fail(400, no);
                WCF_DogPhoto.save(dogId, req.requestBody);
                send(200, new Map<String, Object>{ 'dogId' => dogId, 'photo' => true });
                return;
            }
            if (r != 'seen' && r != 'remove') throw fail(404, 'not_found');
            Object o;
            try { o = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString()); } catch (Exception e) { throw fail(400, 'bad_request'); }
            Map<String, Object> b = o instanceof Map<String, Object> ? (Map<String, Object>) o : new Map<String, Object>();
            WCF_Handler_Upload__c u = one(b.get('id') instanceof String ? (String) b.get('id') : null);
            if (!Schema.SObjectType.WCF_Handler_Upload__c.fields.Seen_By_Staff__c.isUpdateable()) throw fail(403, 'forbidden');
            if (r == 'remove') {
                if (u.Stored_In__c != 'App storage' || String.isBlank(u.Storage_Key__c)) throw fail(404, 'not_found');
                new Marker().remove(u.Id);
                send(200, new Map<String, Object>{ 'id' => u.Id, 'storageKey' => u.Storage_Key__c });
                return;
            }
            if (!u.Seen_By_Staff__c) new Marker().seen(u.Id);
            send(200, new Map<String, Object>{ 'ok' => true });
        } catch (StopException s) {
            send(s.status, err(s.code));
        } catch (QueryException e) {
            send(403, err('forbidden'));
        } catch (DmlException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppHandler ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    /**
     * An upload belongs to the handler's side (Private in Salesforce): staff with the role read them all but own none, and "Modify
     * All" would also let them change or delete any of them. So the mark is made here, and a photo or video is deleted here, for
     * someone who has just been shown to see the upload and to hold the role that marks it.
     */
    without sharing class Marker {
        void seen(Id uid) {
            update new WCF_Handler_Upload__c(Id = uid, Seen_By_Staff__c = true, Seen_On__c = System.now(), Seen_By__c = UserInfo.getUserId());
        }
        void remove(Id uid) {
            List<WCF_Handler_Upload__c> gone = new List<WCF_Handler_Upload__c>{ new WCF_Handler_Upload__c(Id = uid) };
            delete gone;
            Database.emptyRecycleBin(gone);
        }
    }

    static Map<String, Object> uploads(String show) {
        List<Object> items = new List<Object>();
        List<WCF_Handler_Upload__c> us = show == 'new'
            ? [SELECT Id, Kind__c, Handler__c, Handler__r.Name, Dog__r.Name, Category__c, Taken_On__c, Amount__c, Vendor__c, Handler_Note__c, Due_On__c, Due_For__c,
                      File_Name__c, File_Type__c, File_Size__c, Stored_In__c, Seen_By_Staff__c, Autofilled__c, Changed_After_Autofill__c, CreatedDate
               FROM WCF_Handler_Upload__c WHERE Seen_By_Staff__c = false WITH USER_MODE ORDER BY CreatedDate DESC LIMIT :LIST_MAX]
            : show == 'media'
            ? [SELECT Id, Kind__c, Handler__c, Handler__r.Name, Dog__r.Name, Category__c, Taken_On__c, Amount__c, Vendor__c, Handler_Note__c, Due_On__c, Due_For__c,
                      File_Name__c, File_Type__c, File_Size__c, Stored_In__c, Seen_By_Staff__c, Autofilled__c, Changed_After_Autofill__c, CreatedDate
               FROM WCF_Handler_Upload__c WHERE Stored_In__c = 'App storage' WITH USER_MODE ORDER BY File_Size__c DESC NULLS LAST, CreatedDate LIMIT :LIST_MAX]
            : [SELECT Id, Kind__c, Handler__c, Handler__r.Name, Dog__r.Name, Category__c, Taken_On__c, Amount__c, Vendor__c, Handler_Note__c, Due_On__c, Due_For__c,
                      File_Name__c, File_Type__c, File_Size__c, Stored_In__c, Seen_By_Staff__c, Autofilled__c, Changed_After_Autofill__c, CreatedDate
               FROM WCF_Handler_Upload__c WITH USER_MODE ORDER BY CreatedDate DESC LIMIT :LIST_MAX];
        // A full list may not be all of them: the ones it leaves out are counted (up to 5,000 in all).
        Integer missing = 0;
        if (us.size() == LIST_MAX) {
            Integer every;
            if (show == 'new') every = [SELECT COUNT() FROM WCF_Handler_Upload__c WHERE Seen_By_Staff__c = false WITH USER_MODE LIMIT 5000];
            else if (show == 'media') every = [SELECT COUNT() FROM WCF_Handler_Upload__c WHERE Stored_In__c = 'App storage' WITH USER_MODE LIMIT 5000];
            else every = [SELECT COUNT() FROM WCF_Handler_Upload__c WITH USER_MODE LIMIT 5000];
            missing = Math.max(0, every - us.size());
        }
        Map<Id, Id> docOf = new Map<Id, Id>();
        Set<Id> fileRecs = new Set<Id>();
        for (WCF_Handler_Upload__c u : us) if (u.Stored_In__c == 'Salesforce Files') fileRecs.add(u.Id);
        if (!fileRecs.isEmpty())
            for (ContentDocumentLink l : [SELECT LinkedEntityId, ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId IN :fileRecs])
                docOf.put(l.LinkedEntityId, l.ContentDocumentId);
        for (WCF_Handler_Upload__c u : us) {
            items.add(new Map<String, Object>{
                'id' => u.Id, 'kind' => u.Kind__c, 'handlerId' => u.Handler__c, 'handlerName' => u.Handler__r?.Name, 'dogName' => u.Dog__r?.Name,
                'category' => u.Category__c, 'takenOn' => u.Taken_On__c == null ? null : String.valueOf(u.Taken_On__c), 'amount' => u.Amount__c,
                'vendor' => u.Vendor__c, 'note' => u.Handler_Note__c, 'fileName' => u.File_Name__c, 'fileType' => u.File_Type__c,
                'fileSize' => u.File_Size__c, 'seen' => u.Seen_By_Staff__c, 'autofilled' => u.Autofilled__c, 'changed' => u.Changed_After_Autofill__c,
                'documentId' => docOf.get(u.Id), 'dueOn' => u.Due_On__c == null ? null : String.valueOf(u.Due_On__c), 'dueFor' => u.Due_For__c,
                'createdDate' => u.CreatedDate.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\'')
            });
        }
        Integer year = Date.today().year();
        List<Object> totals = new List<Object>();
        for (AggregateResult a : [SELECT Dog__r.Name dn, Handler__r.Name hn, SUM(Amount__c) amt, COUNT(Id) n FROM WCF_Handler_Upload__c
                                  WHERE Kind__c = 'Receipt' AND CALENDAR_YEAR(Taken_On__c) = :year AND Amount__c != null
                                  WITH USER_MODE GROUP BY Dog__r.Name, Handler__r.Name ORDER BY SUM(Amount__c) DESC LIMIT 200])
            totals.add(new Map<String, Object>{ 'dogName' => a.get('dn'), 'handlerName' => a.get('hn'), 'total' => a.get('amt'), 'count' => a.get('n') });
        return new Map<String, Object>{ 'items' => items, 'missing' => missing, 'totals' => totals, 'year' => year };
    }

    /** The open placements: who handles which dog now. */
    static List<Placement__c> openPlacements() {
        return [SELECT Recipient__c, Recipient__r.Name, Dog__c, Dog__r.Name FROM Placement__c
                WHERE Placement_Status__c IN :OPEN AND Dog__c != null AND Recipient__c != null WITH USER_MODE
                ORDER BY Recipient__r.Name LIMIT 1000];
    }

    static Map<String, Object> due() {
        // Not "open": Apex names ignore case, so that would hide OPEN.
        Set<String> pairs = new Set<String>();
        Set<Id> hids = new Set<Id>();
        for (Placement__c p : openPlacements()) {
            pairs.add(p.Recipient__c + '|' + p.Dog__c);
            hids.add(p.Recipient__c);
        }
        List<WCF_Handler_Upload__c> us = hids.isEmpty() ? new List<WCF_Handler_Upload__c>()
            : [SELECT Id, Handler__c, Handler__r.Name, Dog__c, Dog__r.Name, Category__c, Taken_On__c, Due_On__c, Due_For__c, CreatedDate
               FROM WCF_Handler_Upload__c WHERE Kind__c = 'Dog document' AND Handler__c IN :hids AND Dog__c != null
               WITH USER_MODE ORDER BY CreatedDate DESC LIMIT 2000];
        Set<Id> withDue = new Set<Id>();
        for (WCF_Handler_Upload__c u : us) if (u.Due_On__c != null) withDue.add(u.Id);
        Map<Id, Id> docOf = new Map<Id, Id>();
        if (!withDue.isEmpty())
            for (ContentDocumentLink l : [SELECT LinkedEntityId, ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId IN :withDue])
                docOf.put(l.LinkedEntityId, l.ContentDocumentId);
        List<Object> records = new List<Object>();
        for (WCF_Handler_Upload__c u : us) {
            if (!pairs.contains(u.Handler__c + '|' + u.Dog__c)) continue;
            records.add(new Map<String, Object>{
                'id' => u.Id, 'handlerId' => u.Handler__c, 'handlerName' => u.Handler__r?.Name, 'dogId' => u.Dog__c, 'dogName' => u.Dog__r?.Name,
                'category' => u.Category__c, 'takenOn' => u.Taken_On__c == null ? null : String.valueOf(u.Taken_On__c),
                'dueOn' => u.Due_On__c == null ? null : String.valueOf(u.Due_On__c), 'dueFor' => u.Due_For__c, 'documentId' => docOf.get(u.Id),
                'createdDate' => u.CreatedDate.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\'')
            });
        }
        return new Map<String, Object>{ 'records' => records };
    }

    static Map<String, Object> practice(Integer weeks) {
        Date since = Date.today().addDays(-7 * (weeks + 1));
        List<Object> handlers = new List<Object>();
        List<Placement__c> ps = openPlacements();
        Set<Id> dogIds = new Set<Id>();
        for (Placement__c p : ps) dogIds.add(p.Dog__c);
        Map<Id, Id> photos = WCF_DogPhoto.photosFor(dogIds);
        for (Placement__c p : ps)
            handlers.add(new Map<String, Object>{ 'handlerId' => p.Recipient__c, 'handlerName' => p.Recipient__r?.Name, 'dogId' => p.Dog__c, 'dogName' => p.Dog__r?.Name, 'photo' => photos.containsKey(p.Dog__c) });
        List<Object> sessions = new List<Object>();
        for (WCF_Practice_Session__c s : [SELECT Handler__c, Dog__c, Practice_Date__c, Minutes__c, Skills__c, Handler_Note__c FROM WCF_Practice_Session__c
                                          WHERE Practice_Date__c >= :since AND Handler__c != null WITH USER_MODE
                                          ORDER BY Practice_Date__c DESC, CreatedDate DESC LIMIT 5000])
            sessions.add(new Map<String, Object>{
                'handlerId' => s.Handler__c, 'dogId' => s.Dog__c, 'date' => s.Practice_Date__c == null ? null : String.valueOf(s.Practice_Date__c),
                'minutes' => s.Minutes__c, 'skills' => String.isBlank(s.Skills__c) ? new List<String>() : s.Skills__c.split(';'), 'note' => s.Handler_Note__c
            });
        List<Object> levels = new List<Object>();
        for (WCF_Command_Level__c l : [SELECT Handler__c, Dog__c, Skill__c, Percent__c, Set_On__c FROM WCF_Command_Level__c
                                       WHERE Handler__c != null AND Dog__c != null WITH USER_MODE ORDER BY Set_On__c DESC, CreatedDate DESC LIMIT 10000])
            levels.add(new Map<String, Object>{
                'handlerId' => l.Handler__c, 'dogId' => l.Dog__c, 'skill' => l.Skill__c, 'percent' => l.Percent__c.intValue(), 'on' => String.valueOf(l.Set_On__c.date())
            });
        return new Map<String, Object>{ 'since' => String.valueOf(since), 'handlers' => handlers, 'sessions' => sessions, 'levels' => levels };
    }

    /** A dog this user can see. */
    static Id dog(String raw) {
        Id dogId;
        try { dogId = Id.valueOf(raw); } catch (Exception e) { throw fail(400, 'bad_request'); }
        if (dogId == null || dogId.getSobjectType() != Dog__c.SObjectType) throw fail(400, 'bad_request');
        if ([SELECT Id FROM Dog__c WHERE Id = :dogId WITH USER_MODE].isEmpty()) throw fail(404, 'not_found');
        return dogId;
    }

    static Map<String, Object> media(String raw) {
        WCF_Handler_Upload__c u = one(raw);
        if (u.Stored_In__c != 'App storage' || String.isBlank(u.Storage_Key__c)) throw fail(404, 'not_found');
        return new Map<String, Object>{ 'id' => u.Id, 'storageKey' => u.Storage_Key__c, 'fileType' => u.File_Type__c };
    }

    static WCF_Handler_Upload__c one(String raw) {
        if (String.isBlank(raw) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', raw)) throw fail(400, 'bad_request');
        Id uid;
        try { uid = Id.valueOf(raw); } catch (Exception e) { throw fail(400, 'bad_request'); }
        if (uid.getSobjectType() != WCF_Handler_Upload__c.SObjectType) throw fail(400, 'bad_request');
        List<WCF_Handler_Upload__c> us = [SELECT Id, Stored_In__c, Storage_Key__c, File_Type__c, Seen_By_Staff__c FROM WCF_Handler_Upload__c WHERE Id = :uid WITH USER_MODE];
        if (us.isEmpty()) throw fail(404, 'not_found');
        return us[0];
    }

    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapphandler/v1/').removeEnd('/').toLowerCase();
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
