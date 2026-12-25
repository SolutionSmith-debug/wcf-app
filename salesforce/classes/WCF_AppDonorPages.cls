/**
 * WCF_AppDonorPages: staff keep what donors read in the WCF web app (Seth, Dec 23 2026): where the money goes, and the
 * dogs, events and items donors can sponsor. The app's page is "Donor pages".
 *
 *   GET  /services/apexrest/wcfdonorpages/v1/funds                      every report, drafts included
 *   POST /services/apexrest/wcfdonorpages/v1/funds/save                 {"id":null,"version":null,"period","starts","ends","source",
 *                                                                        "link","parts":[{"part","amount","text","lines":[{"label","amount"}]}]}
 *   POST /services/apexrest/wcfdonorpages/v1/funds/publish              {"id","version","approval"}   donors see it from now on
 *   POST /services/apexrest/wcfdonorpages/v1/funds/takedown             {"id","version"}              back to a draft
 *   POST /services/apexrest/wcfdonorpages/v1/funds/remove               {"id","version"}              a draft that was never published
 *   GET  /services/apexrest/wcfdonorpages/v1/sponsors                   every listing, and the dogs and events to choose from
 *   POST /services/apexrest/wcfdonorpages/v1/sponsors/save              {"id":null,"version":null,"kind","title","story","purpose",
 *                                                                        "fallback","goal","other","ends","news","dog","event"}
 *   POST /services/apexrest/wcfdonorpages/v1/sponsors/open | close      {"id","version"}
 *   GET  /services/apexrest/wcfdonorpages/v1/photo?id=<listing>         the listing's photo (the JPEG)
 *   POST /services/apexrest/wcfdonorpages/v1/photo?id=<listing>         body = the JPEG; takes the place of any it had
 *   POST /services/apexrest/wcfdonorpages/v1/photo/remove?id=<listing>
 *   GET  /services/apexrest/wcfdonorpages/v1/media?id=<photo or video>  the photo, or the video's still picture (the JPEG)
 *   GET  /services/apexrest/wcfdonorpages/v1/media/video?id=<video>     where the app keeps the video: {"key","type"}
 *   GET  /services/apexrest/wcfdonorpages/v1/media/room?listing=<Id>    whether the listing can take another video
 *   POST /services/apexrest/wcfdonorpages/v1/media/save                 {"listing","kind":"photo|video","caption","key","type","size","jpeg":base64}
 *   POST /services/apexrest/wcfdonorpages/v1/media/remove               {"id"}   gives back a video's key, so the app deletes the file
 *
 * Who: only staff holding the custom permission WCF_Donor_Pages or WCF_Super_Admin (permission sets of the same names; super
 * admins since Seth, Dec 23 2026, for Finances > Use of funds). They get no access to
 * the records themselves, so nothing is published except through the rules here:
 *  - A report reaches donors only when someone publishes it and writes down who approved the figures. A published report
 *    can't be edited: take it down, change it, publish it again.
 *  - The three totals are what WCF spent. Lines inside a total can't add up to more than it.
 *  - Once a listing has a gift, what the gift pays for, what happens if plans change, and which dog or event it is about
 *    can't change. Florida law (s. 496.415) holds WCF to what it told donors.
 *  - A listing can't be opened without saying both of those things, or for a dog someone is matched with.
 * Every change names the version the staff member was looking at. Contract mirrored in the app's worker/donor-pages.ts.
 */
@RestResource(urlMapping='/wcfdonorpages/v1/*')
global with sharing class WCF_AppDonorPages {
    static final List<String> ROLES = new List<String>{ 'WCF_Donor_Pages', 'WCF_Super_Admin' };
    static final Integer MAX_LINES = 12, MAX_REPORTS = 40, MAX_LISTINGS = 150;
    static final Decimal MAX_MONEY = 99999999;

    /** A refusal with the answer to give: thrown out of any step, so nothing is saved. */
    class StopException extends Exception {
        Integer status;
        String code;
    }
    static StopException stop(Integer status, String code) {
        StopException e = new StopException(code);
        e.status = status;
        e.code = code;
        return e;
    }

    @HttpGet
    global static void doGet() { handle(true); }

    @HttpPost
    global static void doPost() { handle(false); }

    static void handle(Boolean reading) {
        RestRequest req = RestContext.request;
        Savepoint start = reading ? null : Database.setSavepoint();
        try {
            if (!allowed()) throw stop(403, 'forbidden');
            String r = req.requestURI.substringBefore('?').substringAfter('/wcfdonorpages/v1/').removeEnd('/');
            if (r == 'photo' || r == 'photo/remove') { photo(r, req, reading); return; }
            if (reading && r == 'media') { jpeg(WCF_DonorPages.photo(SYS.media(req.params.get('id')).Id)); return; }
            if (reading && r == 'media/video') { send(200, SYS.video(req.params.get('id'))); return; }
            if (reading && r == 'media/room') { SYS.room(req.params.get('listing'), 'Video'); send(200, new Map<String, Object>{ 'room' => true }); return; }
            send(200, reading ? read(r) : write(r, body(req)));
        } catch (StopException e) {
            if (start != null) Database.rollback(start);
            send(e.status, new Map<String, Object>{ 'error' => e.code });
        } catch (Exception e) {
            if (start != null) Database.rollback(start);
            System.debug(LoggingLevel.ERROR, 'WCF_AppDonorPages ' + e.getTypeName() + ': ' + e.getMessage() + ' ' + e.getStackTraceString());
            send(500, new Map<String, Object>{ 'error' => 'server_error' });
        }
    }

    static Boolean allowed() {
        for (String p : ROLES) if (FeatureManagement.checkPermission(p)) return true;
        return false;
    }

    static Map<String, Object> read(String r) {
        if (r == 'funds') return SYS.funds();
        if (r == 'sponsors') return SYS.sponsors();
        throw stop(404, 'not_found');
    }

    static Map<String, Object> write(String r, Map<String, Object> b) {
        if (r == 'funds/save') return new Map<String, Object>{ 'report' => SYS.saveReport(b) };
        if (r == 'funds/publish') return new Map<String, Object>{ 'report' => SYS.publish(b) };
        if (r == 'funds/takedown') return new Map<String, Object>{ 'report' => SYS.takeDown(b) };
        if (r == 'funds/remove') { SYS.removeReport(b); return new Map<String, Object>{ 'removed' => true }; }
        if (r == 'sponsors/save') return new Map<String, Object>{ 'listing' => SYS.saveListing(b) };
        if (r == 'sponsors/open') return new Map<String, Object>{ 'listing' => SYS.turn(b, true) };
        if (r == 'sponsors/close') return new Map<String, Object>{ 'listing' => SYS.turn(b, false) };
        if (r == 'media/save') return new Map<String, Object>{ 'listing' => SYS.saveMedia(b) };
        if (r == 'media/remove') return SYS.removeMedia(b);
        throw stop(404, 'not_found');
    }

    static void jpeg(Blob picture) {
        if (picture == null) throw stop(404, 'not_found');
        RestResponse res = RestContext.response;
        res.statusCode = 200;
        res.addHeader('Content-Type', 'image/jpeg');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = picture;
    }
    /** A picture staff sent: small enough, and a JPEG by its first bytes. */
    static void check(Blob picture) {
        if (picture == null || picture.size() == 0) throw stop(400, 'no_file');
        if (picture.size() > WCF_DonorPages.PHOTO_MAX) throw stop(400, 'too_big');
        if (!EncodingUtil.base64Encode(picture).startsWith('/9j/')) throw stop(400, 'bad_file');   // FF D8 FF: a JPEG
    }

    static void photo(String r, RestRequest req, Boolean reading) {
        Id listing = toId(req.params.get('id'), WCF_Sponsor_Listing__c.SObjectType);
        if (listing == null || req.params.size() != 1) throw stop(400, 'bad_request');
        if (!SYS.exists(listing)) throw stop(404, 'not_found');
        if (reading) {
            jpeg(r == 'photo' ? WCF_DonorPages.photo(listing) : null);
            return;
        }
        if (r == 'photo') {
            check(req.requestBody);
            WCF_DonorPages.savePhoto(listing, req.requestBody);
        } else WCF_DonorPages.dropPhoto(listing);
        send(200, new Map<String, Object>{ 'id' => listing, 'photo' => r == 'photo' });
    }

    // =========================== the records ===========================

    static final Records SYS = new Records();

    /** In system mode, after handle() has checked the role. */
    without sharing class Records {
        Boolean exists(Id listing) { return ![SELECT Id FROM WCF_Sponsor_Listing__c WHERE Id = :listing].isEmpty(); }

        // ── where the money goes ──

        Map<String, Object> funds() {
            List<Object> out = new List<Object>();
            for (WCF_Fund_Report__c r : WCF_DonorPages.reports(false)) out.add(reportOut(r));
            return new Map<String, Object>{ 'asOf' => iso(System.now()), 'reports' => out };
        }

        Map<String, Object> reportOut(WCF_Fund_Report__c r) {
            Map<String, Object> v = WCF_DonorPages.reportView(r);
            String now = hash(v);
            v.putAll(new Map<String, Object>{ 'id' => r.Id, 'version' => now, 'status' => r.Status__c, 'approval' => r.Approval__c,
                'publishedAt' => iso(r.Published_At__c), 'publishedBy' => r.Published_By__r?.Name });
            return v;
        }

        WCF_Fund_Report__c report(Id rid) {
            for (WCF_Fund_Report__c r : WCF_DonorPages.reports(false)) if (r.Id == rid) return r;
            throw stop(404, 'not_found');
        }

        /** The report a change names, held for this change, as long as it still reads as the staff member saw it. */
        WCF_Fund_Report__c take(Map<String, Object> b, String status) {
            Id rid = toId(b.get('id'), WCF_Fund_Report__c.SObjectType);
            if (rid == null) throw stop(400, 'bad_request');
            if ([SELECT Id FROM WCF_Fund_Report__c WHERE Id = :rid FOR UPDATE].isEmpty()) throw stop(404, 'not_found');
            WCF_Fund_Report__c r = report(rid);
            if (r.Status__c != status || hash(WCF_DonorPages.reportView(r)) != b.get('version')) throw stop(409, 'changed');
            return r;
        }

        Map<String, Object> saveReport(Map<String, Object> b) {
            WCF_Fund_Report__c next = new WCF_Fund_Report__c(Period__c = line(b.get('period'), 40), Starts_On__c = toDate(b.get('starts')), Ends_On__c = toDate(b.get('ends')),
                Source__c = line(b.get('source'), 120), Source_Link__c = link(b.get('link')));
            if (next.Period__c == null || next.Starts_On__c == null || next.Ends_On__c == null || next.Ends_On__c < next.Starts_On__c || next.Source__c == null)
                throw stop(400, 'bad_report');
            Object raw = b.get('parts');
            if (!(raw instanceof List<Object>) || ((List<Object>) raw).size() != WCF_DonorPages.PARTS.size()) throw stop(400, 'bad_report');
            List<WCF_Fund_Line__c> lines = new List<WCF_Fund_Line__c>();
            Set<String> seen = new Set<String>();
            Decimal total = 0;
            for (Object o : (List<Object>) raw) {
                Map<String, Object> p = o instanceof Map<String, Object> ? (Map<String, Object>) o : new Map<String, Object>();
                String part = p.get('part') instanceof String ? (String) p.get('part') : null;
                Decimal amount = money(p.get('amount'));
                if (!new Set<String>(WCF_DonorPages.PARTS).contains(part) || !seen.add(part) || amount == null) throw stop(400, 'bad_report');
                next.put(part + '__c', amount);
                next.put(part + '_Text__c', prose(p.get('text'), 600));
                total += amount;
                Decimal inside = 0;
                List<Object> rows = p.get('lines') instanceof List<Object> ? (List<Object>) p.get('lines') : new List<Object>();
                if (rows.size() > MAX_LINES) throw stop(400, 'bad_report');
                for (Object row : rows) {
                    Map<String, Object> l = row instanceof Map<String, Object> ? (Map<String, Object>) row : new Map<String, Object>();
                    String label = line(l.get('label'), 80);
                    Decimal a = money(l.get('amount'));
                    if (label == null || a == null || a == 0) throw stop(400, 'bad_report');
                    inside += a;
                    lines.add(new WCF_Fund_Line__c(Group__c = part, Label__c = label, Amount__c = a, Order__c = lines.size() + 1));
                }
                if (inside > amount) throw stop(400, 'lines_over');
            }
            if (total <= 0) throw stop(400, 'bad_report');
            if (b.get('id') == null) {
                if ([SELECT COUNT() FROM WCF_Fund_Report__c] >= MAX_REPORTS) throw stop(409, 'full');
                next.Status__c = WCF_DonorPages.DRAFT;
                insert next;
            } else {
                next.Id = take(b, WCF_DonorPages.DRAFT).Id;
                update next;
                delete [SELECT Id FROM WCF_Fund_Line__c WHERE Report__c = :next.Id];
            }
            for (WCF_Fund_Line__c l : lines) l.Report__c = next.Id;
            insert lines;
            return reportOut(report(next.Id));
        }

        /** From here on donors read it. Who approved the figures is written down each time. */
        Map<String, Object> publish(Map<String, Object> b) {
            String approval = line(b.get('approval'), 255);
            if (approval == null || approval.length() < 10) throw stop(400, 'bad_approval');
            WCF_Fund_Report__c r = take(b, WCF_DonorPages.DRAFT);
            for (WCF_Fund_Report__c o : WCF_DonorPages.reports(true)) if (o.Starts_On__c == r.Starts_On__c && o.Ends_On__c == r.Ends_On__c) throw stop(409, 'same_period');
            update new WCF_Fund_Report__c(Id = r.Id, Status__c = WCF_DonorPages.PUBLISHED, Approval__c = approval, Published_At__c = System.now(), Published_By__c = UserInfo.getUserId());
            return reportOut(report(r.Id));
        }

        Map<String, Object> takeDown(Map<String, Object> b) {
            WCF_Fund_Report__c r = take(b, WCF_DonorPages.PUBLISHED);
            update new WCF_Fund_Report__c(Id = r.Id, Status__c = WCF_DonorPages.DRAFT);
            return reportOut(report(r.Id));
        }

        void removeReport(Map<String, Object> b) {
            WCF_Fund_Report__c r = take(b, WCF_DonorPages.DRAFT);
            if (r.Published_At__c != null) throw stop(409, 'was_published');   // donors have read it: it stays on file
            delete new WCF_Fund_Report__c(Id = r.Id);
        }

        // ── sponsorships ──

        Map<String, Object> sponsors() {
            List<Object> dogs = new List<Object>(), events = new List<Object>();
            for (Dog__c d : WCF_DonorPages.freeDogs()) dogs.add(new Map<String, Object>{ 'id' => d.Id, 'name' => d.Name, 'sex' => d.Sex__c, 'breed' => d.Breed__c, 'stage' => d.Status__c });
            for (Campaign c : WCF_MemberEvents.upcoming(null)) events.add(new Map<String, Object>{ 'id' => c.Id, 'name' => WCF_MemberEvents.nameOf(c), 'start' => WCF_DonorPages.day(c.StartDate) });
            return new Map<String, Object>{ 'asOf' => iso(System.now()), 'listings' => listingsOut(WCF_DonorPages.listings(ALL)), 'dogs' => dogs, 'events' => events };
        }

        List<Object> listingsOut(List<WCF_Sponsor_Listing__c> ls) {
            Map<String, WCF_DonorPages.Given> got = WCF_DonorPages.given(ls, null);
            Map<Id, String> why = WCF_DonorPages.stopped(ls, got);
            Map<Id, Id> photos = WCF_DonorPages.photos(new Map<Id, WCF_Sponsor_Listing__c>(ls).keySet());
            Map<Id, List<Object>> shown = WCF_DonorPages.media(new Map<Id, WCF_Sponsor_Listing__c>(ls).keySet(), false);
            List<Object> out = new List<Object>();
            for (WCF_Sponsor_Listing__c l : ls) {
                Map<String, Object> v = WCF_DonorPages.listingView(l, got.get(l.Name), photos.containsKey(l.Id));
                v.putAll(new Map<String, Object>{ 'media' => shown.get(l.Id), 'id' => l.Id, 'version' => version(l), 'status' => l.Status__c, 'stopped' => why.get(l.Id),
                    'locked' => got.get(l.Name).touched, 'other' => l.Other_Gifts__c, 'dogId' => l.Dog__c, 'dogName' => l.Dog__r?.Name,
                    'eventId' => l.Campaign__c, 'eventName' => l.Campaign__r?.Name, 'openedAt' => iso(l.Opened_At__c), 'openedBy' => l.Opened_By__r?.Name });
                out.add(v);
            }
            return out;
        }

        String version(WCF_Sponsor_Listing__c l) {
            return hash(new List<Object>{ l.Status__c, l.Kind__c, l.Title__c, l.Story__c, l.Purpose__c, l.Fallback__c, l.Goal__c, l.Other_Gifts__c, l.Ends_On__c, l.News__c, l.Dog__c, l.Campaign__c });
        }

        WCF_Sponsor_Listing__c listing(Id lid) {
            for (WCF_Sponsor_Listing__c l : WCF_DonorPages.listings(ALL)) if (l.Id == lid) return l;
            throw stop(404, 'not_found');
        }
        Map<String, Object> listingOut(Id lid) { return (Map<String, Object>) listingsOut(new List<WCF_Sponsor_Listing__c>{ listing(lid) })[0]; }

        WCF_Sponsor_Listing__c takeListing(Map<String, Object> b) {
            Id lid = toId(b.get('id'), WCF_Sponsor_Listing__c.SObjectType);
            if (lid == null) throw stop(400, 'bad_request');
            if ([SELECT Id FROM WCF_Sponsor_Listing__c WHERE Id = :lid FOR UPDATE].isEmpty()) throw stop(404, 'not_found');
            WCF_Sponsor_Listing__c l = listing(lid);
            if (version(l) != b.get('version')) throw stop(409, 'changed');
            return l;
        }

        Map<String, Object> saveListing(Map<String, Object> b) {
            WCF_Sponsor_Listing__c next = new WCF_Sponsor_Listing__c(Title__c = line(b.get('title'), 80), Story__c = prose(b.get('story'), 1500), Purpose__c = line(b.get('purpose'), 255),
                Fallback__c = line(b.get('fallback'), 255), Ends_On__c = toDate(b.get('ends')), News__c = prose(b.get('news'), 600));
            next.Kind__c = b.get('kind') instanceof String && KINDS.contains((String) b.get('kind')) ? (String) b.get('kind') : null;
            if (next.Kind__c == null || next.Title__c == null || (b.get('ends') != null && next.Ends_On__c == null)) throw stop(400, 'bad_listing');
            // Both amounts are named in every save, as nothing when the box was emptied: a field a save doesn't name keeps the amount it had.
            next.Goal__c = null;
            next.Other_Gifts__c = null;
            if (b.get('goal') != null) { next.Goal__c = money(b.get('goal')); if (next.Goal__c == null || next.Goal__c <= 0) throw stop(400, 'bad_listing'); }
            if (b.get('other') != null) { next.Other_Gifts__c = money(b.get('other')); if (next.Other_Gifts__c == null) throw stop(400, 'bad_listing'); }
            next.Dog__c = next.Kind__c == WCF_DonorPages.DOG ? toId(b.get('dog'), Dog__c.SObjectType) : null;
            next.Campaign__c = next.Kind__c == WCF_DonorPages.EVENT ? toId(b.get('event'), Campaign.SObjectType) : null;
            if (next.Kind__c == WCF_DonorPages.DOG && next.Dog__c == null) throw stop(400, 'no_dog');
            if (next.Kind__c == WCF_DonorPages.EVENT && b.get('event') != null && next.Campaign__c == null) throw stop(400, 'bad_listing');
            WCF_Sponsor_Listing__c old = b.get('id') == null ? null : takeListing(b);
            if (old != null && WCF_DonorPages.given(new List<WCF_Sponsor_Listing__c>{ old }, null).get(old.Name).touched
                && (old.Kind__c != next.Kind__c || !same(old.Purpose__c, next.Purpose__c) || !same(old.Fallback__c, next.Fallback__c) || old.Dog__c != next.Dog__c || old.Campaign__c != next.Campaign__c))
                throw stop(409, 'has_gifts');
            // A dog or event is checked when it is chosen; one already on the listing may since have moved on, and its news can still be written.
            if (next.Dog__c != null && (old == null || old.Dog__c != next.Dog__c) && !new Map<Id, Dog__c>(WCF_DonorPages.freeDogs()).containsKey(next.Dog__c)) throw stop(409, 'dog_matched');
            // An open listing can't be moved onto a dog that already has an open one: the same rule as when a listing is opened.
            if (old != null && old.Status__c == WCF_DonorPages.OPEN && next.Dog__c != null && old.Dog__c != next.Dog__c
                && ![SELECT Id FROM WCF_Sponsor_Listing__c WHERE Dog__c = :next.Dog__c AND Status__c = :WCF_DonorPages.OPEN AND Id != :old.Id LIMIT 1].isEmpty()) throw stop(409, 'dog_listed');
            if (next.Campaign__c != null && (old == null || old.Campaign__c != next.Campaign__c) && WCF_MemberEvents.upcoming(next.Campaign__c).isEmpty()) throw stop(409, 'event_off');
            // An open listing keeps saying what a gift pays for.
            if (old != null && old.Status__c == WCF_DonorPages.OPEN && (next.Purpose__c == null || next.Fallback__c == null)) throw stop(400, 'not_ready');
            next.News_On__c = next.News__c == null ? null : (old != null && same(old.News__c, next.News__c) ? old.News_On__c : WCF_AppApi.todayEt());
            if (old == null) {
                if ([SELECT COUNT() FROM WCF_Sponsor_Listing__c] >= MAX_LISTINGS) throw stop(409, 'full');
                next.Status__c = WCF_DonorPages.DRAFT;
                insert next;
            } else {
                next.Id = old.Id;
                update next;
            }
            return listingOut(next.Id);
        }

        /** Opens a listing to donors, or closes it. A closed one still shows to the people who gave. */
        Map<String, Object> turn(Map<String, Object> b, Boolean opening) {
            WCF_Sponsor_Listing__c l = takeListing(b);
            if ((l.Status__c == WCF_DonorPages.OPEN) == opening) throw stop(409, 'changed');
            if (!opening) {
                update new WCF_Sponsor_Listing__c(Id = l.Id, Status__c = WCF_DonorPages.CLOSED);
                return listingOut(l.Id);
            }
            if (l.Purpose__c == null || l.Fallback__c == null || l.Story__c == null) throw stop(409, 'not_ready');
            List<WCF_Sponsor_Listing__c> one = new List<WCF_Sponsor_Listing__c>{ l };
            String why = WCF_DonorPages.stopped(one, WCF_DonorPages.given(one, null)).get(l.Id);
            if (why != null) throw stop(409, why);
            if (l.Dog__c != null && ![SELECT Id FROM WCF_Sponsor_Listing__c WHERE Dog__c = :l.Dog__c AND Status__c = :WCF_DonorPages.OPEN AND Id != :l.Id LIMIT 1].isEmpty()) throw stop(409, 'dog_listed');
            update new WCF_Sponsor_Listing__c(Id = l.Id, Status__c = WCF_DonorPages.OPEN, Opened_At__c = System.now(), Opened_By__c = UserInfo.getUserId());
            return listingOut(l.Id);
        }

        // ── photos and videos of what the gifts pay for ──

        WCF_Sponsor_Media__c media(Object id) {
            Id mid = toId(id, WCF_Sponsor_Media__c.SObjectType);
            if (mid == null) throw stop(400, 'bad_request');
            List<WCF_Sponsor_Media__c> found = [SELECT Id, Listing__c, Kind__c, Storage_Key__c, File_Type__c FROM WCF_Sponsor_Media__c WHERE Id = :mid];
            if (found.isEmpty()) throw stop(404, 'not_found');
            return found[0];
        }

        Map<String, Object> video(Object id) {
            WCF_Sponsor_Media__c m = media(id);
            if (m.Kind__c != 'Video') throw stop(404, 'not_found');
            return new Map<String, Object>{ 'key' => m.Storage_Key__c, 'type' => m.File_Type__c };
        }

        /** The listing, if it can hold one more of this kind. */
        Id room(Object listing, String kind) {
            Id lid = toId(listing, WCF_Sponsor_Listing__c.SObjectType);
            if (lid == null) throw stop(400, 'bad_request');
            if (!exists(lid)) throw stop(404, 'not_found');
            if ([SELECT COUNT() FROM WCF_Sponsor_Media__c WHERE Listing__c = :lid AND Kind__c = :kind] >= WCF_DonorPages.MEDIA_MAX.get(kind)) throw stop(409, 'media_full');
            return lid;
        }

        Map<String, Object> saveMedia(Map<String, Object> b) {
            String kind = b.get('kind') == 'photo' ? 'Photo' : b.get('kind') == 'video' ? 'Video' : null, words = line(b.get('caption'), 160);
            if (kind == null || words == null || !(b.get('jpeg') instanceof String)) throw stop(400, 'bad_request');
            WCF_Sponsor_Media__c m = new WCF_Sponsor_Media__c(Listing__c = room(b.get('listing'), kind), Kind__c = kind, Caption__c = words);
            if (kind == 'Video') {
                m.Storage_Key__c = line(b.get('key'), 60);
                m.File_Type__c = line(b.get('type'), 40);
                m.File_Size__c = b.get('size') instanceof Integer ? (Integer) b.get('size') : null;
                if (m.Storage_Key__c == null || !Pattern.matches('sponsor/[0-9a-f-]{36}', m.Storage_Key__c) || !VIDEO_TYPES.contains(m.File_Type__c) || m.File_Size__c == null) throw stop(400, 'bad_request');
            }
            Blob picture;
            try { picture = EncodingUtil.base64Decode((String) b.get('jpeg')); } catch (Exception e) { throw stop(400, 'bad_file'); }
            check(picture);
            insert m;
            WCF_DonorPages.savePhoto(m.Id, picture);
            return listingOut(m.Listing__c);
        }

        Map<String, Object> removeMedia(Map<String, Object> b) {
            WCF_Sponsor_Media__c m = media(b.get('id'));
            WCF_DonorPages.dropPhoto(m.Id);
            delete new WCF_Sponsor_Media__c(Id = m.Id);
            return new Map<String, Object>{ 'listing' => listingOut(m.Listing__c), 'key' => m.Storage_Key__c };
        }
    }

    static final Set<String> VIDEO_TYPES = new Set<String>{ 'video/mp4', 'video/quicktime' };
    static final Set<String> ALL = new Set<String>{ WCF_DonorPages.DRAFT, WCF_DonorPages.OPEN, WCF_DonorPages.CLOSED };
    static final Set<String> KINDS = new Set<String>{ WCF_DonorPages.DOG, WCF_DonorPages.PROGRAM, WCF_DonorPages.EVENT, WCF_DonorPages.ITEM };

    // =========================== helpers ===========================

    static Map<String, Object> body(RestRequest req) {
        Object raw;
        try { raw = JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString()); } catch (Exception e) { throw stop(400, 'bad_request'); }
        if (!(raw instanceof Map<String, Object>)) throw stop(400, 'bad_request');
        return (Map<String, Object>) raw;
    }
    /** A short fingerprint of what the staff member was shown. */
    static String hash(Object o) { return EncodingUtil.convertToHex(Crypto.generateDigest('SHA-256', Blob.valueOf(JSON.serialize(o)))).left(16); }
    static Boolean same(String a, String b) { return a == null ? b == null : a.equals(b); }
    /** One line of plain text. Null when empty; too long is refused, never cut. */
    static String line(Object o, Integer max) {
        if (!(o instanceof String)) return null;
        String s = ((String) o).replaceAll('[\\x00-\\x1F\\x7F]', ' ').normalizeSpace();
        if (s.length() > max) throw stop(400, 'too_long');
        return String.isBlank(s) ? null : s;
    }
    /** Plain text that keeps its line breaks. */
    static String prose(Object o, Integer max) {
        if (!(o instanceof String)) return null;
        String s = ((String) o).replaceAll('\\r\\n?', '\n').replaceAll('[\\x00-\\x09\\x0B-\\x1F\\x7F]', ' ').replaceAll('\\n{3,}', '\n\n').trim();
        if (s.length() > max) throw stop(400, 'too_long');
        return String.isBlank(s) ? null : s;
    }
    static Decimal money(Object o) {
        Decimal d = o instanceof Decimal ? (Decimal) o : o instanceof Integer ? Decimal.valueOf((Integer) o) : null;
        return d == null || d < 0 || d > MAX_MONEY ? null : d.setScale(2);
    }
    static String link(Object o) {
        String s = line(o, 255);
        if (s == null) return null;
        if (!Pattern.matches('https://[A-Za-z0-9.-]+\\.[A-Za-z]{2,}(/[^\\s"<>]*)?', s)) throw stop(400, 'bad_link');
        return s;
    }
    static Date toDate(Object o) {
        if (!(o instanceof String) || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}', (String) o)) return null;
        try {
            Date d = Date.valueOf((String) o);
            return String.valueOf(d) == (String) o ? d : null;
        } catch (Exception e) { return null; }
    }
    static Id toId(Object o, Schema.SObjectType t) {
        if (!(o instanceof String) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', (String) o)) return null;
        try {
            Id i = Id.valueOf((String) o);
            return i.getSObjectType() == t ? i : null;
        } catch (Exception e) { return null; }
    }
    static String iso(DateTime d) { return d == null ? null : d.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\''); }
    static void send(Integer status, Object body) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
