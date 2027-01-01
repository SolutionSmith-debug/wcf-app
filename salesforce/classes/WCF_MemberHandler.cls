/**
 * WCF_MemberHandler: what the WCF web app may do for dog handlers, who sign in to the app and have no Salesforce login.
 *
 *   GET  /services/apexrest/wcfmemberhandler/v1/me?contact=<Contact Id>        is this person a handler, their dogs, and whether
 *                                                                              WCF approved their application
 *   GET  /services/apexrest/wcfmemberhandler/v1/uploads?contact=<Contact Id>   what they sent (newest 300, and how many more
 *                                                                              there are than that) and receipt sums
 *   GET  /services/apexrest/wcfmemberhandler/v1/expenses?contact=&from=&to=    every receipt of theirs dated in those days, and
 *                                                                              their name, for the report for their taxes
 *   GET  /services/apexrest/wcfmemberhandler/v1/file?contact=&upload=          one receipt's or record's file (their own)
 *   POST /services/apexrest/wcfmemberhandler/v1/upload?contact=&kind=&dog=&...  a new upload; the body is the file
 *                                                                              (receipts and dog documents) or empty
 *                                                                              (photos and videos stay in app storage)
 *   POST /services/apexrest/wcfmemberhandler/v1/amend   {contact, upload, category, date, amount, vendor, note, due, dueFor}
 *   POST /services/apexrest/wcfmemberhandler/v1/remove  {contact, upload}     only until staff have seen it
 *   GET, POST .../wcfmemberhandler/v1/dog-photo?contact=&dog=                  the photo of a dog placed with them; the body is the JPEG
 *   POST /services/apexrest/wcfmemberhandler/v1/dog-name  {contact, dog, name}   a new name for a dog placed with them
 *   GET  /services/apexrest/wcfmemberhandler/v1/practice?contact=<Contact Id>  their practice sessions (last 13 weeks) and
 *                                                                              the skills to choose from
 *   POST /services/apexrest/wcfmemberhandler/v1/practice  {contact, dog, date, minutes, skills, note}   log a session
 *                                                                              and each command's level and lesson
 *   GET  /services/apexrest/wcfmemberhandler/v1/practice/lesson?contact=&skill=  one command's lesson, once WCF shows it
 *   POST /services/apexrest/wcfmemberhandler/v1/practice/level  {contact, dog, skill, percent}   how often the dog does it
 *   POST /services/apexrest/wcfmemberhandler/v1/practice/remove  {contact, session}   only for 14 days after logging it
 *   GET  /services/apexrest/wcfmemberhandler/v1/handbook?contact=                WCF's nutrition handbook, for a handler (WCF_DogHandbook)
 *   GET  /services/apexrest/wcfmemberhandler/v1/handbook/file?contact=&file=     the same as a PDF, or its tracker workbook
 *   GET  /services/apexrest/wcfmemberhandler/v1/stored?key=                     does any record name this file in the app's storage (no Contact)
 *   GET  /services/apexrest/wcfmemberhandler/v1/due?day=<YYYY-MM-DD>            for the app's daily reminder run (no Contact):
 *                                                                              handlers with a dog record due again 30 or 7
 *                                                                              days after that day, or the day before it. The
 *                                                                              app then asks "me" for each one and decides.
 *
 * A handler is the Recipient on a Placement whose status is Pending or Active, and can send only for the dogs on those
 * placements. Called by the one "WCF App Member Service" user (permission set WCF_Member_Service), which can reach no
 * object by itself, so this class runs "without sharing" on purpose. The app sends the Contact Id from the signed-in
 * member's own session and checks it again on every answer. Every answer names the Contact it is for.
 * Receipts and dog documents become Files on the upload record, linked to the handler's Contact and to the dog.
 * A dog document can carry when the next one is due (Due_On__c) and what is due (Due_For__c); "me" returns each dog
 * record's dates so the app can show reminders (the newest record of a kind replaces older ones).
 * Practice sessions (WCF_Practice_Session__c) are the handler's own log; the skills are the active values of Skills__c.
 * WCF_Command_Level__c holds the handler's own number for each dog and command; WCF_Command_Lesson__c what a command links to.
 * Contract mirrored in the app's worker/handler-data.ts.
 */
@RestResource(urlMapping='/wcfmemberhandler/v1/*')
global without sharing class WCF_MemberHandler {
    public static final Set<String> OPEN = new Set<String>{ 'Pending', 'Active' };
    static final Set<String> KINDS = new Set<String>{ 'Training photo', 'Training video', 'Receipt', 'Dog document' };
    static final Set<String> RECEIPT_CATS = new Set<String>{ 'Food', 'Vet care', 'Medicine', 'Gear', 'Grooming', 'Training', 'Boarding', 'Other' };
    static final Set<String> DOC_CATS = new Set<String>{ 'Vet visit', 'Vaccination record', 'Medication or prescription', 'License or registration', 'Insurance', 'Lab result', 'DNA report', 'Travel form', 'Other' };
    static final Set<String> FILE_TYPES = new Set<String>{ 'application/pdf', 'image/jpeg', 'image/png', 'image/heic' };
    static final Set<String> MEDIA_TYPES = new Set<String>{ 'image/jpeg', 'image/png', 'image/heic', 'video/mp4', 'video/quicktime' };
    static final Map<String, String> EXT = new Map<String, String>{
        'application/pdf' => 'pdf', 'image/jpeg' => 'jpg', 'image/png' => 'png', 'image/heic' => 'heic', 'video/mp4' => 'mp4', 'video/quicktime' => 'mov'
    };
    @TestVisible static final Integer MAX_FILE = 4500000;
    /** How many uploads one list holds: the newest. What that leaves out is counted, so the page can say so. */
    @TestVisible static Integer PAGE = 300;
    @TestVisible static Integer EXPENSES_MAX = 2000;
    /** Practice: up to 5 hours a session, logged up to 30 days back, taken back up to 14 days after logging, 13 weeks shown. */
    static final Integer MINUTES_MAX = 300, BACK_DAYS = 30, REMOVE_DAYS = 14, LIST_DAYS = 91, SKILLS_MAX = 12;
    /** The reminder emails: 30 and 7 days before a record is due, and the day after. */
    static final List<Integer> EMAIL_DAYS = new List<Integer>{ 30, 7, -1 };

    public class StopException extends Exception { public Integer status; public String code; }
    public static StopException fail(Integer status, String code) { StopException s = new StopException(code); s.status = status; s.code = code; return s; }

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            String r = route(req);
            if (r == 'due') { send(200, due(req.params.get('day'))); return; }
            if (r == 'stored') { send(200, stored(req.params.get('key'))); return; }
            Contact c = who(req.params.get('contact'));
            if (r == 'me') { send(200, me(c)); return; }
            if (r == 'uploads') { send(200, uploads(c)); return; }
            if (r == 'expenses') { send(200, expenses(c, day(req.params.get('from'), false, true), day(req.params.get('to'), false, true))); return; }
            if (r == 'file') { sendFile(c, req.params.get('upload')); return; }
            if (r == 'dog-photo') { WCF_MemberPhoto.sendPicture(c.Id, WCF_DogPhoto.photoOf(theirDog(c.Id, req.params.get('dog')))); return; }
            if (r == 'practice') { send(200, practice(c)); return; }
            if (r == 'practice/lesson') { send(200, commandLesson(c, req.params.get('skill'))); return; }
            if (r == 'handbook') { send(200, handbook(c)); return; }
            if (r == 'handbook/file') { sendHandbook(c, req.params.get('file')); return; }
            throw fail(404, 'not_found');
        } catch (WCF_MemberPhoto.StopException s) {
            send(s.status, err(s.code)); // a dog without a photo: sendPicture says so in its own words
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
            if (r == 'dog-photo') {
                Contact c = who(req.params.get('contact'));
                Id dogId = theirDog(c.Id, req.params.get('dog'));
                String no = WCF_DogPhoto.problem(req.requestBody);
                if (no != null) throw fail(400, no);
                WCF_DogPhoto.save(dogId, req.requestBody);
                send(200, new Map<String, Object>{ 'contactId' => c.Id, 'dogId' => dogId, 'photo' => true });
                return;
            }
            Map<String, Object> b = body(req);
            Contact c = who(b.get('contact') instanceof String ? (String) b.get('contact') : null);
            if (r == 'amend') { send(200, amend(c, b)); return; }
            if (r == 'remove') { send(200, remove(c, b.get('upload') instanceof String ? (String) b.get('upload') : null)); return; }
            if (r == 'dog-name') { send(200, renameDog(c, b)); return; }
            if (r == 'practice') { send(200, addPractice(c, b)); return; }
            if (r == 'practice/level') { send(200, setLevel(c, b)); return; }
            if (r == 'practice/remove') { send(200, removePractice(c, str(b.get('session')))); return; }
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

    /** Whether any record names this file in the app's storage. The daily run asks before it deletes one nobody could confirm. */
    static Map<String, Object> stored(String key) {
        if (key == null || !Pattern.matches('[a-z-]{3,20}/[0-9a-f-]{36}', key)) throw fail(400, 'bad_request');
        Integer n = [SELECT COUNT() FROM WCF_Handler_Upload__c WHERE Storage_Key__c = :key]
            + [SELECT COUNT() FROM WCF_Sponsor_Media__c WHERE Storage_Key__c = :key]
            + [SELECT COUNT() FROM WCF_Community_Post__c WHERE Video__c = :key];
        return new Map<String, Object>{ 'key' => key, 'named' => n > 0 };
    }

    // =========================== who and which dogs ===========================
    public static Contact who(String raw) {
        Id cid = idOf(raw, Contact.SObjectType);
        if (cid == null) throw fail(400, 'bad_id');
        List<Contact> cs = [SELECT Id FROM Contact WHERE Id = :cid];
        if (cs.isEmpty()) throw fail(404, 'not_found');
        return cs[0];
    }

    /** The open placements that make this person a handler, newest first. */
    public static List<Placement__c> placements(Id cid) {
        return [SELECT Id, Dog__c, Dog__r.Name FROM Placement__c
                WHERE Recipient__c = :cid AND Placement_Status__c IN :OPEN AND Dog__c != null
                ORDER BY Placement_Date__c DESC NULLS LAST, CreatedDate DESC LIMIT 10];
    }

    public static List<Object> dogList(List<Placement__c> ps) {
        List<Object> dogs = new List<Object>();
        Set<Id> seen = new Set<Id>(), all = new Set<Id>();
        for (Placement__c p : ps) all.add(p.Dog__c);
        Map<Id, Id> photos = WCF_DogPhoto.photosFor(all);
        for (Placement__c p : ps) {
            if (seen.contains(p.Dog__c)) continue;
            seen.add(p.Dog__c);
            dogs.add(new Map<String, Object>{ 'id' => p.Dog__c, 'name' => String.isBlank(p.Dog__r.Name) ? 'Your dog' : p.Dog__r.Name, 'photo' => photos.containsKey(p.Dog__c) });
        }
        return dogs;
    }

    /** The dog named, only while it is placed with this person. */
    public static Id theirDog(Id cid, String raw) {
        Id dogId = idOf(raw, Dog__c.SObjectType);
        for (Placement__c p : placements(cid)) if (dogId != null && p.Dog__c == dogId) return dogId;
        throw fail(400, 'not_your_dog');
    }

    /** One line with a letter in it, and nothing that reads as a web address: the name can show on the dog's emergency page. The app has the same rule (dogNameFrom). */
    @TestVisible static String dogName(Object raw) {
        if (!(raw instanceof String)) return null;
        String t = ((String) raw).trim();
        if (t.length() > 40 || !Pattern.matches('[\\p{L}\\p{M}\\p{N} \'\\u2019.,&()"-]*\\p{L}[\\p{L}\\p{M}\\p{N} \'\\u2019.,&()"-]*', t)) return null;
        return Pattern.compile('\\.\\p{L}{2}').matcher(t).find() ? null : t;
    }

    /**
     * A handler names their own dog (Seth, Dec 30 2026). The dog is one record, so the new name shows everywhere. The name before
     * goes on Earlier_Names__c, because papers and people may still use it. Two of their dogs can't share a name: forms tell them apart by it.
     */
    static Map<String, Object> renameDog(Contact c, Map<String, Object> b) {
        Id dogId = theirDog(c.Id, b.get('dog') instanceof String ? (String) b.get('dog') : null);
        String name = dogName(b.get('name'));
        if (name == null) throw fail(400, 'bad_dog_name');
        for (Placement__c p : placements(c.Id)) if (p.Dog__c != dogId && name.equalsIgnoreCase(p.Dog__r.Name)) throw fail(400, 'same_name');
        Dog__c d = [SELECT Id, Name, Earlier_Names__c FROM Dog__c WHERE Id = :dogId FOR UPDATE];
        if (!name.equals(d.Name)) {
            String was = System.now().format('yyyy-MM-dd', 'America/New_York') + ' ' + d.Name;
            d.Earlier_Names__c = (String.isBlank(d.Earlier_Names__c) ? was : was + '\n' + d.Earlier_Names__c).left(32000);
            d.Name = name;
            update d;
        }
        return new Map<String, Object>{ 'contactId' => c.Id, 'dogId' => dogId, 'name' => name };
    }

    static Map<String, Object> me(Contact c) {
        List<Placement__c> ps = placements(c.Id);
        return new Map<String, Object>{ 'contactId' => c.Id, 'handler' => !ps.isEmpty(), 'dogs' => dogList(ps), 'records' => dogRecords(c.Id, ps),
            'approved' => WCF_Training.isApproved(c.Id), 'handbook' => !ps.isEmpty() && WCF_DogHandbook.ready() };
    }

    /** WCF's nutrition handbook: for handlers only, and the same for each of them. */
    static Map<String, Object> handbook(Contact c) {
        if (placements(c.Id).isEmpty()) throw fail(400, 'not_handler');
        Map<String, Object> out = WCF_DogHandbook.book();
        out.put('contactId', c.Id);
        return out;
    }
    static void sendHandbook(Contact c, String f) {
        if (placements(c.Id).isEmpty()) throw fail(400, 'not_handler');
        Blob b = WCF_DogHandbook.file(f);
        if (b == null) throw fail(404, 'not_found');
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = 200;
        res.addHeader('Content-Type', WCF_DogHandbook.TYPES.get(f));
        res.addHeader('Cache-Control', 'no-store');
        res.addHeader('X-WCF-Contact', c.Id);
        res.responseBody = b;
    }

    /** Their dog records for the dogs they have now, newest first, with the dates the app's reminders work from. */
    static List<Object> dogRecords(Id cid, List<Placement__c> ps) {
        Set<Id> dogIds = new Set<Id>();
        for (Placement__c p : ps) dogIds.add(p.Dog__c);
        List<Object> out = new List<Object>();
        if (dogIds.isEmpty()) return out;
        for (WCF_Handler_Upload__c u : [SELECT Id, Dog__c, Category__c, Taken_On__c, Due_On__c, Due_For__c, CreatedDate FROM WCF_Handler_Upload__c
                                        WHERE Handler__c = :cid AND Kind__c = 'Dog document' AND Dog__c IN :dogIds
                                        ORDER BY CreatedDate DESC, Id DESC LIMIT :PAGE])
            out.add(new Map<String, Object>{
                'dogId' => u.Dog__c, 'category' => u.Category__c, 'takenOn' => u.Taken_On__c == null ? null : String.valueOf(u.Taken_On__c),
                'dueOn' => u.Due_On__c == null ? null : String.valueOf(u.Due_On__c), 'dueFor' => u.Due_For__c, 'createdDate' => gmt(u.CreatedDate)
            });
        return out;
    }

    // =========================== what they sent ===========================
    static final String FIELDS = 'Id, Kind__c, Dog__c, Dog__r.Name, Category__c, Taken_On__c, Amount__c, Vendor__c, Handler_Note__c, Due_On__c, Due_For__c, '
        + 'File_Name__c, File_Type__c, File_Size__c, Stored_In__c, Storage_Key__c, Seen_By_Staff__c, Autofilled__c, Changed_After_Autofill__c, CreatedDate';

    static Map<String, Object> row(WCF_Handler_Upload__c u) {
        return new Map<String, Object>{
            'id' => u.Id, 'kind' => u.Kind__c, 'dogId' => u.Dog__c, 'dogName' => u.Dog__r?.Name, 'category' => u.Category__c,
            'takenOn' => u.Taken_On__c == null ? null : String.valueOf(u.Taken_On__c), 'amount' => u.Amount__c, 'vendor' => u.Vendor__c,
            'note' => u.Handler_Note__c, 'fileName' => u.File_Name__c, 'fileType' => u.File_Type__c, 'fileSize' => u.File_Size__c,
            'storageKey' => u.Stored_In__c == 'App storage' ? u.Storage_Key__c : null, 'seen' => u.Seen_By_Staff__c,
            'dueOn' => u.Due_On__c == null ? null : String.valueOf(u.Due_On__c), 'dueFor' => u.Due_For__c,
            'createdDate' => gmt(u.CreatedDate)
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
        // A full list may not be all of them: the older ones it leaves out are counted (up to 5,000 in all).
        Integer missing = rows.size() == PAGE ? Math.max(0, [SELECT COUNT() FROM WCF_Handler_Upload__c WHERE Handler__c = :cid LIMIT 5000] - rows.size()) : 0;
        List<Object> totals = new List<Object>();
        for (AggregateResult a : [SELECT CALENDAR_YEAR(Taken_On__c) y, CALENDAR_MONTH(Taken_On__c) m, Category__c cat, SUM(Amount__c) amt, COUNT(Id) n
                                  FROM WCF_Handler_Upload__c
                                  WHERE Handler__c = :cid AND Kind__c = 'Receipt' AND Taken_On__c != null AND Amount__c != null
                                  GROUP BY CALENDAR_YEAR(Taken_On__c), CALENDAR_MONTH(Taken_On__c), Category__c LIMIT 2000])
            totals.add(new Map<String, Object>{ 'year' => a.get('y'), 'month' => a.get('m'), 'category' => a.get('cat'), 'amount' => a.get('amt'), 'count' => a.get('n') });
        return new Map<String, Object>{ 'contactId' => cid, 'dogs' => dogList(placements(cid)), 'uploads' => rows, 'missing' => missing, 'totals' => totals };
    }

    /** Receipts by the day on them, oldest first. more: there were too many to send, so the app makes no report rather than a short one. */
    static Map<String, Object> expenses(Contact c, Date fromDay, Date toDay) {
        Id cid = c.Id;
        if (toDay < fromDay || fromDay.addYears(1) <= toDay) throw fail(400, 'bad_request');
        List<Object> items = new List<Object>();
        Boolean more = false;
        Integer most = EXPENSES_MAX + 1;
        for (WCF_Handler_Upload__c u : [SELECT Taken_On__c, Vendor__c, Category__c, Handler_Note__c, Dog__r.Name, Amount__c FROM WCF_Handler_Upload__c
                                        WHERE Handler__c = :cid AND Kind__c = 'Receipt' AND Amount__c != null AND Taken_On__c >= :fromDay AND Taken_On__c <= :toDay
                                        ORDER BY Taken_On__c, CreatedDate, Id LIMIT :most]) {
            if (items.size() == EXPENSES_MAX) { more = true; break; }
            items.add(new Map<String, Object>{
                'date' => String.valueOf(u.Taken_On__c), 'vendor' => u.Vendor__c, 'category' => u.Category__c, 'note' => u.Handler_Note__c,
                'dog' => u.Dog__r?.Name, 'amount' => u.Amount__c
            });
        }
        return new Map<String, Object>{ 'contactId' => cid, 'name' => [SELECT Name FROM Contact WHERE Id = :cid].Name, 'items' => items, 'more' => more };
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

        String saveKey = WCF_SaveOnce.key(p.get('saveKey'), c.Id);
        Boolean media = kind == 'Training photo' || kind == 'Training video';
        String type = p.get('type');
        Integer size = data == null ? 0 : data.size();
        WCF_Handler_Upload__c u = new WCF_Handler_Upload__c(
            Handler__c = c.Id, Dog__c = dogId, Placement__c = pl.Id, Kind__c = kind,
            Taken_On__c = day(p.get('date'), true), Handler_Note__c = text(p.get('note'), 500),
            File_Name__c = text(p.get('name'), 120), File_Type__c = type,
            Stored_In__c = media ? 'App storage' : 'Salesforce Files', Save_Key__c = saveKey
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
            dueFields(u, kind, p.get('due'), p.get('dueFor'));
            u.Autofilled__c = kind == 'Receipt' && p.get('autofilled') == '1';
            u.Changed_After_Autofill__c = u.Autofilled__c && p.get('changed') == '1';
        }
        // Sent again because the answer was lost: the record made the first time is the answer.
        WCF_SaveOnce.hold(saveKey, c.Id);
        List<WCF_Handler_Upload__c> had = new List<WCF_Handler_Upload__c>();
        if (saveKey != null) had = [SELECT Id FROM WCF_Handler_Upload__c WHERE Save_Key__c = :saveKey AND Handler__c = :c.Id LIMIT 1];
        if (had.isEmpty() && media) had = [SELECT Id FROM WCF_Handler_Upload__c WHERE Storage_Key__c = :u.Storage_Key__c AND Handler__c = :c.Id LIMIT 1];
        if (!had.isEmpty()) return new Map<String, Object>{ 'contactId' => c.Id, 'dogs' => dogList(ps), 'upload' => row(one(c.Id, had[0].Id)) };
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

    /** Dog records only: when the next one is due (from 2000 to ten years ahead) and, optionally, what is due. Blank clears them. */
    static void dueFields(WCF_Handler_Upload__c u, String kind, String dueRaw, String dueFor) {
        if (kind != 'Dog document') {
            if (String.isNotBlank(dueRaw) || String.isNotBlank(dueFor)) throw fail(400, 'bad_request');
            return;
        }
        u.Due_On__c = null;
        if (String.isNotBlank(dueRaw)) {
            if (!Pattern.matches('\\d{4}-\\d{2}-\\d{2}', dueRaw)) throw fail(400, 'bad_request');
            Date d;
            try { d = Date.valueOf(dueRaw); } catch (Exception e) { throw fail(400, 'bad_request'); }
            if (String.valueOf(d) != dueRaw || d < Date.newInstance(2000, 1, 1) || d > Date.today().addYears(10)) throw fail(400, 'bad_request');
            u.Due_On__c = d;
        }
        u.Due_For__c = text(dueFor, 80);
    }

    // =========================== correct, take back, read the file ===========================
    static Map<String, Object> amend(Contact c, Map<String, Object> b) {
        WCF_Handler_Upload__c u = one(c.Id, b.get('upload') instanceof String ? (String) b.get('upload') : null);
        if (u.Kind__c != 'Receipt' && u.Kind__c != 'Dog document') throw fail(400, 'not_editable');
        String amount = b.get('amount') == null ? null : String.valueOf(b.get('amount'));
        details(u, u.Kind__c, str(b.get('category')), str(b.get('date')), amount, str(b.get('vendor')));
        dueFields(u, u.Kind__c, str(b.get('due')), str(b.get('dueFor')));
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
        // The file the handler sent is the first one on the record. Staff can attach others to it in Salesforce, and
        // any one of those came back when the files were read in no order.
        Set<Id> docIds = new Set<Id>();
        for (ContentDocumentLink l : [SELECT ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId = :u.Id]) docIds.add(l.ContentDocumentId);
        List<ContentVersion> vs = [SELECT VersionData FROM ContentVersion WHERE ContentDocumentId IN :docIds AND IsLatest = true
            ORDER BY ContentDocument.CreatedDate ASC, ContentDocumentId ASC LIMIT 1];
        if (vs.isEmpty()) throw fail(404, 'not_found');
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = 200;
        res.addHeader('Content-Type', FILE_TYPES.contains(u.File_Type__c) ? u.File_Type__c : 'application/octet-stream');
        res.addHeader('Cache-Control', 'no-store');
        res.addHeader('X-WCF-Contact', c.Id);
        res.responseBody = vs[0].VersionData;
    }

    // =========================== practice log ===========================
    /** The skills a handler can pick: the active values of Skills__c, in their order in Salesforce. */
    @TestVisible static List<String> skillList() {
        List<String> out = new List<String>();
        for (Schema.PicklistEntry e : WCF_Practice_Session__c.Skills__c.getDescribe().getPicklistValues()) if (e.isActive()) out.add(e.getValue());
        return out;
    }

    static Map<String, Object> practiceRow(WCF_Practice_Session__c s) {
        return new Map<String, Object>{
            'id' => s.Id, 'dogId' => s.Dog__c, 'date' => s.Practice_Date__c == null ? null : String.valueOf(s.Practice_Date__c),
            'minutes' => s.Minutes__c, 'skills' => String.isBlank(s.Skills__c) ? new List<String>() : s.Skills__c.split(';'),
            'note' => s.Handler_Note__c, 'where' => WCF_PracticePlace.out(s), 'createdDate' => gmt(s.CreatedDate)
        };
    }

    static Map<String, Object> practice(Contact c) {
        Id cid = c.Id;
        Date since = Date.today().addDays(-LIST_DAYS);
        List<Object> rows = new List<Object>();
        for (WCF_Practice_Session__c s : [SELECT Id, Dog__c, Practice_Date__c, Minutes__c, Skills__c, Handler_Note__c, CreatedDate,
                                          Start_Time__c, Time_Zone__c, Place__c, Place_Name__c, Latitude__c, Longitude__c, Temperature_F__c, Humidity__c, Dew_Point_F__c, Pressure_InHg__c, Wind_Mph__c, Wind_From__c, Sky__c, Weather_Station__c, Station_Miles__c, Weather_At__c
                                          FROM WCF_Practice_Session__c
                                          WHERE Handler__c = :cid AND Practice_Date__c >= :since ORDER BY Practice_Date__c DESC, CreatedDate DESC LIMIT 500])
            rows.add(practiceRow(s));
        return new Map<String, Object>{ 'contactId' => cid, 'dogs' => dogList(placements(cid)), 'skills' => skillList(), 'commands' => commands(), 'levels' => levels(cid), 'sessions' => rows };
    }

    // =========================== commands: how each is going, and its lesson ===========================
    static Map<String, Object> levelRow(WCF_Command_Level__c l) {
        return new Map<String, Object>{ 'dogId' => l.Dog__c, 'skill' => l.Skill__c, 'percent' => l.Percent__c.intValue(), 'on' => String.valueOf(l.Set_On__c.date()) };
    }

    /** Newest first: when a merge leaves two for one command, the app takes the first. */
    static List<Object> levels(Id cid) {
        List<Object> out = new List<Object>();
        for (WCF_Command_Level__c l : [SELECT Dog__c, Skill__c, Percent__c, Set_On__c FROM WCF_Command_Level__c
                                       WHERE Handler__c = :cid AND Dog__c != null ORDER BY Set_On__c DESC, CreatedDate DESC LIMIT 1000])
            out.add(levelRow(l));
        return out;
    }

    static List<Object> commands() {
        List<Object> out = new List<Object>();
        for (WCF_Command_Lesson__c x : [SELECT Name, Show__c, Module_Number__c, Module_Part__c, About__c, About_Approved__c, Video_Id__c, Video_Title__c, Video_By__c FROM WCF_Command_Lesson__c ORDER BY Name LIMIT 200])
            out.add(new Map<String, Object>{
                'skill' => x.Name, 'lesson' => x.Show__c, 'module' => x.Module_Number__c?.intValue(), 'part' => x.Module_Part__c?.intValue(),
                'about' => x.About__c, 'videoId' => x.Video_Id__c, 'videoTitle' => x.Video_Title__c, 'videoBy' => x.Video_By__c, 'approved' => x.About_Approved__c
            });
        return out;
    }

    static Map<String, Object> commandLesson(Contact c, String skill) {
        if (placements(c.Id).isEmpty()) throw fail(400, 'not_handler');
        if (!skillList().contains(skill)) throw fail(400, 'bad_request');
        List<WCF_Command_Lesson__c> xs = [SELECT Lesson__c FROM WCF_Command_Lesson__c WHERE Name = :skill AND Show__c = true LIMIT 1];
        return new Map<String, Object>{ 'contactId' => c.Id, 'lesson' => xs.isEmpty() ? null : xs[0].Lesson__c };
    }

    /** The number for one of their dogs and one command on the list: whole, 0 to 100. Changes the newest record, or starts one. */
    static Map<String, Object> setLevel(Contact c, Map<String, Object> b) {
        Id cid = c.Id, dogId = theirDog(cid, str(b.get('dog')));
        String skill = str(b.get('skill'));
        Integer percent = b.get('percent') instanceof Integer ? (Integer) b.get('percent') : null;
        if (!skillList().contains(skill) || percent == null || percent < 0 || percent > 100) throw fail(400, 'bad_request');
        List<WCF_Command_Level__c> ls = [SELECT Id FROM WCF_Command_Level__c WHERE Handler__c = :cid AND Dog__c = :dogId AND Skill__c = :skill
                                         ORDER BY Set_On__c DESC, CreatedDate DESC LIMIT 1];
        WCF_Command_Level__c l = ls.isEmpty() ? new WCF_Command_Level__c(Handler__c = cid, Dog__c = dogId, Skill__c = skill) : ls[0];
        l.Percent__c = percent;
        l.Set_On__c = System.now();
        upsert l;
        l = [SELECT Dog__c, Skill__c, Percent__c, Set_On__c FROM WCF_Command_Level__c WHERE Id = :l.Id];
        return new Map<String, Object>{ 'contactId' => cid, 'level' => levelRow(l) };
    }

    /** One session: a dog on one of their open placements, a day in the last 30, 1 to 300 whole minutes, 1 to 12 known skills, and where they trained if they added it. */
    static Map<String, Object> addPractice(Contact c, Map<String, Object> b) {
        List<Placement__c> ps = placements(c.Id);
        if (ps.isEmpty()) throw fail(400, 'not_handler');
        String saveKey = WCF_SaveOnce.key(b.get('saveKey'), c.Id);
        WCF_SaveOnce.hold(saveKey, c.Id);
        if (saveKey != null) for (WCF_Practice_Session__c had : [SELECT Id FROM WCF_Practice_Session__c WHERE Save_Key__c = :saveKey AND Handler__c = :c.Id]) return sessionOut(c.Id, ps, had.Id);
        Id dogId = idOf(str(b.get('dog')), Dog__c.SObjectType);
        Placement__c pl;
        for (Placement__c x : ps) if (dogId != null && x.Dog__c == dogId) { pl = x; break; }
        if (pl == null) throw fail(400, 'not_your_dog');
        Date d = day(str(b.get('date')), false);
        if (d < Date.today().addDays(-BACK_DAYS)) throw fail(400, 'bad_request');
        Object mo = b.get('minutes');
        Integer minutes = mo instanceof Integer ? (Integer) mo : null;
        if (minutes == null || minutes < 1 || minutes > MINUTES_MAX) throw fail(400, 'bad_request');
        if (!(b.get('skills') instanceof List<Object>)) throw fail(400, 'bad_request');
        Set<String> allowed = new Set<String>(skillList());
        List<String> picked = new List<String>();
        for (Object o : (List<Object>) b.get('skills')) {
            if (!(o instanceof String) || !allowed.contains((String) o) || picked.contains((String) o)) throw fail(400, 'bad_request');
            picked.add((String) o);
        }
        if (picked.isEmpty() || picked.size() > SKILLS_MAX) throw fail(400, 'bad_request');
        WCF_Practice_Session__c s = new WCF_Practice_Session__c(
            Handler__c = c.Id, Dog__c = dogId, Placement__c = pl.Id, Practice_Date__c = d, Minutes__c = minutes,
            Skills__c = String.join(picked, ';'), Handler_Note__c = text(str(b.get('note')), 500), Save_Key__c = saveKey
        );
        WCF_PracticePlace.put(s, b.get('where'));
        insert s;
        return sessionOut(c.Id, ps, s.Id);
    }
    static Map<String, Object> sessionOut(Id cid, List<Placement__c> ps, Id sid) {
        WCF_Practice_Session__c s = [SELECT Id, Dog__c, Practice_Date__c, Minutes__c, Skills__c, Handler_Note__c, CreatedDate,
                                     Start_Time__c, Time_Zone__c, Place__c, Place_Name__c, Latitude__c, Longitude__c, Temperature_F__c, Humidity__c, Dew_Point_F__c, Pressure_InHg__c, Wind_Mph__c, Wind_From__c, Sky__c, Weather_Station__c, Station_Miles__c, Weather_At__c
                                     FROM WCF_Practice_Session__c WHERE Id = :sid AND Handler__c = :cid];
        return new Map<String, Object>{ 'contactId' => cid, 'dogs' => dogList(ps), 'session' => practiceRow(s) };
    }

    /** Gone for good. Only their own, and only for 14 days after they logged it. */
    static Map<String, Object> removePractice(Contact c, String raw) {
        Id sid = idOf(raw, WCF_Practice_Session__c.SObjectType);
        if (sid == null) throw fail(400, 'bad_request');
        Id cid = c.Id;
        List<WCF_Practice_Session__c> ss = [SELECT Id, CreatedDate FROM WCF_Practice_Session__c WHERE Id = :sid AND Handler__c = :cid];
        if (ss.isEmpty()) throw fail(404, 'not_found'); // someone else's reads the same as none at all
        if (ss[0].CreatedDate < System.now().addDays(-REMOVE_DAYS)) throw fail(400, 'too_old');
        delete ss;
        Database.emptyRecycleBin(ss);
        return new Map<String, Object>{ 'contactId' => cid, 'removed' => true };
    }

    // =========================== the daily reminder run ===========================
    /**
     * Handlers who may need a reminder email on this day: one of their dog records (for a dog on an open placement of theirs)
     * is due again 30 or 7 days after it, or was due the day before. The app asks "me" for each one, works out whether a
     * newer record has replaced it, and checks the address matches their app account before emailing anyone.
     */
    static Map<String, Object> due(String raw) {
        if (String.isBlank(raw) || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}', raw)) throw fail(400, 'bad_request');
        Date d;
        try { d = Date.valueOf(raw); } catch (Exception e) { throw fail(400, 'bad_request'); }
        if (String.valueOf(d) != raw || d < Date.today().addDays(-2) || d > Date.today().addDays(2)) throw fail(400, 'bad_request');
        Set<Date> days = new Set<Date>();
        for (Integer n : EMAIL_DAYS) days.add(d.addDays(n));
        List<WCF_Handler_Upload__c> us = [SELECT Handler__c, Handler__r.Email, Dog__c FROM WCF_Handler_Upload__c
                                          WHERE Kind__c = 'Dog document' AND Due_On__c IN :days AND Handler__c != null AND Dog__c != null LIMIT 2000];
        Set<Id> hids = new Set<Id>();
        for (WCF_Handler_Upload__c u : us) hids.add(u.Handler__c);
        // Not "open": Apex names ignore case, so that would hide OPEN.
        Set<String> pairs = new Set<String>();
        for (Placement__c p : [SELECT Recipient__c, Dog__c FROM Placement__c WHERE Recipient__c IN :hids AND Placement_Status__c IN :OPEN AND Dog__c != null])
            pairs.add(p.Recipient__c + '|' + p.Dog__c);
        Map<Id, String> people = new Map<Id, String>();
        for (WCF_Handler_Upload__c u : us)
            if (pairs.contains(u.Handler__c + '|' + u.Dog__c) && String.isNotBlank(u.Handler__r.Email)) people.put(u.Handler__c, u.Handler__r.Email);
        List<Object> out = new List<Object>();
        for (Id h : people.keySet()) {
            if (out.size() >= 500) break;
            out.add(new Map<String, Object>{ 'contactId' => h, 'email' => people.get(h) });
        }
        return new Map<String, Object>{ 'day' => String.valueOf(d), 'people' => out };
    }

    // =========================== helpers ===========================
    public static String gmt(Datetime t) { return t == null ? null : t.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\''); }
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
    /** A day from 2000 to tomorrow (any later day too with ahead). Required unless optional is true. */
    public static Date day(String raw, Boolean optional) { return day(raw, optional, false); }
    static Date day(String raw, Boolean optional, Boolean ahead) {
        if (String.isBlank(raw)) { if (optional) return null; throw fail(400, 'bad_request'); }
        if (!Pattern.matches('\\d{4}-\\d{2}-\\d{2}', raw)) throw fail(400, 'bad_request');
        Date d;
        try { d = Date.valueOf(raw); } catch (Exception e) { throw fail(400, 'bad_request'); }
        if (String.valueOf(d) != raw || d < Date.newInstance(2000, 1, 1) || (!ahead && d > Date.today().addDays(2))) throw fail(400, 'bad_request');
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
    public static String text(String raw, Integer max) {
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
