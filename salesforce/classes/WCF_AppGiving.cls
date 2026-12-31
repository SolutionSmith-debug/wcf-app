/**
 * WCF_AppGiving: donors' yearly giving histories and thank-yous, for staff in the WCF web app. Called AS THE SIGNED-IN
 * STAFF USER. Only staff holding the WCF_Development custom permission (permission set WCF_Development) get an answer;
 * everyone else gets 403 {"error":"not_allowed"}. Only a super admin (WCF_Super_Admin) changes the thank-you rules.
 *
 *   GET  .../wcfapp/v1/giving/donors?year=2026     who gave that year, and every payment to sort, whatever its year
 *   GET  .../wcfapp/v1/giving/donor?id=<Contact or Account Id>   one donor's gifts, every year
 *   POST .../wcfapp/v1/giving/find    {"q"}         donors for what someone has typed so far, each with their latest gift (WCF_Giving.find)
 *   POST .../wcfapp/v1/giving/answer  {"id","what":"Gift"|"Part gift"|"Not a gift"|"","value"}   what a payment was
 *   GET  .../wcfapp/v1/giving/thanks               thank-yous to do, and the ones settled in the last 30 days
 *   POST .../wcfapp/v1/giving/thanks  {"id","step":"done"|"skip"|"undo","tracking","reason"}
 *   POST .../wcfapp/v1/giving/add     {"donor","kind","item","key"}   a thank-you staff add by hand; the key of one press is one thank-you
 *   GET  .../wcfapp/v1/giving/rules                the thank-you rules, and whether this user may change them
 *   POST .../wcfapp/v1/giving/rule    {"id"?,"name","kind","when","minimum","item","itemCost","subject","message","active","key"?}
 *   GET  .../wcfapp/v1/giving/saved                the thank-yous staff wrote and saved to use again
 *   POST .../wcfapp/v1/giving/saved   {"id"?,"name","subject","message","key"} or {"id","removed"}
 *   POST .../wcfapp/v1/giving/note    {"donor","thanks"?,"subject","message","gift"?,"says"?,"key"}   one email to one donor, sent now
 *   POST .../wcfapp/v1/giving/sample  {"when"?,"subject","message"} or {"donor","gift","says","subject","message"}   a sample of an email, to the signed-in user only
 *
 * An email can name one gift. "gift" is the record and "says" the sentence about it as the page showed it (WCF_Thanks.says): it goes
 * only when Salesforce would still say exactly that about a gift of this donor, else 409 gift_changed. A line on the list about the same
 * gift is settled by it.
 *
 * Gifts and donors are read "with sharing" and USER_MODE, so each person sees what Salesforce lets them see. Three writes
 * go through Desk (below, without sharing), because this role reads gifts and doesn't edit them: the answer to "is this
 * a gift?" (two fields), a thank-you rule, and which gift an email named. What a gift is, and what counts, is decided in WCF_Giving.
 *
 * A list holds MAX_ROWS at most. Beside each is how many there are in all (toCheckCount, donorCount, recordCount, mailCount,
 * ownCount, settledCount), so the page can say how many it leaves out.
 *
 * This longer URL mapping wins over WCF_AppApi's /wcfapp/v1/*. Contract mirrored in the app's worker/giving.ts.
 *
 * Other classes ask how many payments wait for an answer through Callable, by name, so they compile without this one:
 *   ((Callable) Type.forName('WCF_AppGiving').newInstance()).call('toCheck', null)
 *   { count }: every payment to sort, whatever its year; null when the user doesn't hold the role.
 */
@RestResource(urlMapping='/wcfapp/v1/giving/*')
global with sharing class WCF_AppGiving implements Callable {
    static final Integer SETTLED_DAYS = 30;
    /** The most rows one list holds. Only a test changes it. */
    @TestVisible static Integer MAX_ROWS = 500;
    static final Decimal MAX_MONEY = 1000000;
    /** The most donors one search answers with. */
    static final Integer FOUND_MAX = 25;
    static final Set<String> SKIP_REASONS = new Set<String>{ 'Already thanked', 'No address', 'Donor asked us not to', 'Not a gift', 'Other' };

    class RefusedException extends Exception {}
    /** The gift an email would name isn't what the page showed any more. */
    class ChangedException extends Exception {}

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            if (!WCF_AppDevelopment.allowed()) { send(403, err('not_allowed')); return; }
            String r = route(req.requestURI);
            Map<String, String> p = req.params == null ? new Map<String, String>() : req.params;
            if (r == 'donors') {
                String y = p.get('year');
                if (p.size() != 1 || y == null || !Pattern.matches('20\\d{2}', y)) { send(400, err('bad_request')); return; }
                send(200, donors(Integer.valueOf(y)));
                return;
            }
            if (r == 'donor') {
                Id d = donorId(p.get('id'));
                if (p.size() != 1 || d == null) { send(400, err('bad_request')); return; }
                Map<String, Object> one = donor(d);
                send(one == null ? 404 : 200, one == null ? err('not_found') : one);
                return;
            }
            if (r == 'thanks' && p.isEmpty()) { send(200, thanks()); return; }
            if (r == 'rules' && p.isEmpty()) { send(200, rules()); return; }
            if (r == 'saved' && p.isEmpty()) { send(200, saved()); return; }
            send(404, err('not_found'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppGiving GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    @HttpPost
    global static void doPost() {
        RestRequest req = RestContext.request;
        try {
            if (!WCF_AppDevelopment.allowed()) { send(403, err('not_allowed')); return; }
            Map<String, Object> b;
            try {
                b = (Map<String, Object>) JSON.deserializeUntyped(req.requestBody == null ? '' : req.requestBody.toString());
            } catch (Exception e) { send(400, err('bad_json')); return; }
            if (b == null) { send(400, err('bad_json')); return; }
            String r = route(req.requestURI);
            if (r == 'find') { find(b); return; }
            if (r == 'answer') { answer(b); return; }
            if (r == 'thanks') { settle(b); return; }
            if (r == 'add') { add(b); return; }
            if (r == 'saved') { saveWords(b); return; }
            if (r == 'note') { note(b); return; }
            if (r == 'sample') { sample(b); return; }
            if (r == 'rule') {
                if (!superAdmin()) { send(403, err('super_admin_only')); return; }
                rule(b);
                return;
            }
            send(404, err('not_found'));
        } catch (RefusedException e) {
            send(400, err(e.getMessage()));
        } catch (ChangedException e) {
            send(409, err('gift_changed'));
        } catch (System.DmlException e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppGiving save ' + e.getMessage());
            send(400, err('rejected'));
        } catch (System.QueryException e) {
            send(403, err('forbidden'));
        } catch (System.NoAccessException e) {
            send(403, err('forbidden'));
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppGiving POST ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    public Object call(String action, Map<String, Object> args) {
        if (action != 'toCheck' || !WCF_AppDevelopment.allowed()) return null;
        return new Map<String, Object>{ 'count' => WCF_Giving.waiting(AccessLevel.USER_MODE).size() };
    }

    static Boolean superAdmin() { return FeatureManagement.checkPermission('WCF_Super_Admin'); }

    // ── giving histories ────────────────────────────────────────────────────

    class DonorRow implements Comparable {
        Id id; String name; Boolean org; Integer gifts = 0; Decimal total = 0; Integer waiting = 0;
        public Integer compareTo(Object other) {
            DonorRow b = (DonorRow) other;
            return total == b.total ? 0 : (total > b.total ? -1 : 1);
        }
    }

    static Map<String, Object> donors(Integer year) {
        Map<String, DonorRow> byDonor = new Map<String, DonorRow>();
        for (WCF_Giving.Line l : WCF_Giving.between(Date.newInstance(year, 1, 1), Date.newInstance(year, 12, 31), AccessLevel.USER_MODE)) {
            Boolean ask = l.asks();
            if (l.donorKey() == null || (!ask && !l.counts() && !(l.inKind && l.what == WCF_Giving.GIFT))) continue;
            DonorRow d = byDonor.get(l.donorKey());
            if (d == null) {
                d = new DonorRow();
                d.id = (Id) l.donorKey(); d.name = nameOf(l); d.org = l.org;
                byDonor.put(l.donorKey(), d);
            }
            if (ask) { d.waiting++; continue; }
            d.gifts++;
            if (l.counts()) d.total += l.giftPart();
        }
        List<WCF_Giving.Line> waiting = WCF_Giving.waiting(AccessLevel.USER_MODE);
        List<Object> toCheck = new List<Object>();
        for (Integer i = 0; i < waiting.size() && i < MAX_ROWS; i++) toCheck.add(staffLine(waiting[i]));   // oldest first
        List<DonorRow> rows = byDonor.values();
        rows.sort();
        List<Object> out = new List<Object>();
        for (Integer i = 0; i < rows.size() && i < MAX_ROWS; i++) out.add(new Map<String, Object>{
            'id' => rows[i].id, 'name' => rows[i].name, 'org' => rows[i].org, 'gifts' => rows[i].gifts, 'total' => rows[i].total, 'waiting' => rows[i].waiting
        });
        return new Map<String, Object>{
            'asOf' => WCF_AppApi.nowIso(), 'today' => WCF_Giving.day(WCF_AppApi.todayEt()), 'year' => year, 'donors' => out, 'donorCount' => rows.size(),
            'toCheck' => toCheck, 'toCheckCount' => waiting.size(), 'truncated' => WCF_Giving.truncated
        };
    }

    /** Who gave, found as someone types, with the latest gift to thank them for and why they can't be emailed, if so. */
    static void find(Map<String, Object> b) {
        only(b, new Set<String>{ 'q' });
        if (!(b.get('q') instanceof String)) throw refuse('bad_request');
        List<WCF_Giving.Found> hits = WCF_Giving.find((String) b.get('q'), FOUND_MAX, AccessLevel.USER_MODE);
        if (hits == null) throw refuse('bad_request');
        Set<Id> ids = new Set<Id>();
        Map<String, List<WCF_Giving.Line>> gave = new Map<String, List<WCF_Giving.Line>>();
        for (WCF_Giving.Found f : hits) { ids.add(f.donor); gave.put(f.donor, new List<WCF_Giving.Line>()); }
        if (!ids.isEmpty()) for (WCF_Giving.Line l : WCF_Giving.ofDonors(ids, AccessLevel.USER_MODE)) gave.get(l.donorKey()).add(l);
        Map<Id, Contact> people = new Desk().people(ids);
        List<Object> out = new List<Object>();
        for (WCF_Giving.Found f : hits) {
            List<WCF_Giving.Line> theirs = gave.get(f.donor);
            WCF_Giving.Line last;
            Integer waiting = 0;
            for (WCF_Giving.Line l : theirs) { if (l.thankable()) last = l; if (l.asks()) waiting++; }   // oldest first
            out.add(new Map<String, Object>{
                'id' => f.donor, 'name' => f.name, 'org' => f.org, 'place' => f.place, 'by' => f.how, 'waiting' => waiting, 'cantEmail' => cantEmail(people.get(f.donor), theirs),
                'last' => last == null ? null : new Map<String, Object>{ 'on' => WCF_Giving.day(last.receivedOn), 'amount' => last.inKind ? 0 : last.giftPart(), 'goods' => last.inKind }
            });
        }
        send(200, new Map<String, Object>{ 'people' => out });
    }

    /** Why nobody can write to this donor from here. c: null for an organization. */
    static String cantEmail(Contact c, List<WCF_Giving.Line> theirs) { return c != null && !gave(theirs) ? 'no_gift' : WCF_Thanks.cantEmail(c); }

    /** The gifts an email to this donor can name, newest first, each with the sentence it would say. */
    static List<Object> thankable(List<WCF_Giving.Line> all) {
        List<WCF_Giving.Line> found = new List<WCF_Giving.Line>();
        Set<Id> ids = new Set<Id>();
        for (Integer i = all.size() - 1; i >= 0 && found.size() < MAX_ROWS; i--) if (all[i].thankable()) { found.add(all[i]); ids.add(all[i].giftId); }
        Map<Id, Date> thanked = new Map<Id, Date>();
        for (Opportunity o : [SELECT Id, npsp__Acknowledgment_Date__c FROM Opportunity WHERE Id IN :ids AND npsp__Acknowledgment_Date__c != null WITH USER_MODE])
            thanked.put(o.Id, o.npsp__Acknowledgment_Date__c);
        List<Object> out = new List<Object>();
        for (WCF_Giving.Line l : found) out.add(new Map<String, Object>{
            'id' => l.giftId, 'on' => WCF_Giving.day(l.receivedOn), 'amount' => l.inKind ? 0 : l.giftPart(), 'goods' => l.inKind, 'says' => WCF_Thanks.says(l),
            'thankedOn' => WCF_Giving.day(thanked.get(l.giftId))
        });
        return out;
    }

    /** The gift an email names, from {"gift","says"}: null when it names none. Refused when Salesforce wouldn't say that about this donor now. */
    static WCF_Giving.Line gift(Map<String, Object> b, Id donor) {
        Id g = b.get('gift') == null ? null : recordId(b.get('gift'), Opportunity.SObjectType);
        String says = str(b, 'says', 250);
        if ((b.get('gift') != null && g == null) || (g == null) != (says == '')) throw refuse('bad_request');
        if (g == null) return null;
        for (WCF_Giving.Line l : WCF_Giving.ofDonor(donor, AccessLevel.USER_MODE)) if (l.giftId == g && l.thankable() && WCF_Thanks.says(l) == says) return l;
        throw new ChangedException();
    }

    static Map<String, Object> donor(Id d) {
        Map<String, Object> who = d.getSObjectType() == Contact.SObjectType ? person(d) : organization(d);
        if (who == null) return null;
        List<WCF_Giving.Line> all = WCF_Giving.ofDonor(d, AccessLevel.USER_MODE);
        List<Object> records = new List<Object>();
        for (Integer i = all.size() - 1; i >= 0 && records.size() < MAX_ROWS; i--) records.add(staffLine(all[i]));   // newest first
        who.put('asOf', WCF_AppApi.nowIso());
        who.put('today', WCF_Giving.day(WCF_AppApi.todayEt()));
        who.put('id', d);
        who.put('gifts', WCF_Giving.donorLines(all));
        who.put('records', records);
        Contact c = d.getSObjectType() == Contact.SObjectType ? new Desk().people(new Set<Id>{ d }).get(d) : null;
        who.put('firstName', c == null ? null : c.FirstName);
        who.put('cantEmail', cantEmail(c, all));
        who.put('thankable', thankable(all));
        who.put('recordCount', all.size());
        who.put('truncated', WCF_Giving.truncated);
        return who;
    }

    /** Whether WCF is sure they gave something. Money given back, or that waits for an answer, isn't something to thank for. */
    static Boolean gave(List<WCF_Giving.Line> all) {
        for (WCF_Giving.Line l : all) if (l.counts() || (l.inKind && l.what == WCF_Giving.GIFT && l.problem == null)) return true;
        return false;
    }

    static Map<String, Object> person(Id d) {
        List<Contact> cs = [SELECT Name, FirstName, LastName, MailingStreet, MailingCity, MailingState, MailingPostalCode FROM Contact WHERE Id = :d WITH USER_MODE];
        if (cs.isEmpty()) return null;
        return new Map<String, Object>{ 'name' => cs[0].Name, 'org' => false,
            'address' => WCF_Giving.addressLines(cs[0].MailingStreet, cs[0].MailingCity, cs[0].MailingState, cs[0].MailingPostalCode) };
    }
    static Map<String, Object> organization(Id d) {
        List<Account> xs = [SELECT Name, BillingStreet, BillingCity, BillingState, BillingPostalCode FROM Account WHERE Id = :d WITH USER_MODE];
        if (xs.isEmpty()) return null;
        return new Map<String, Object>{ 'name' => xs[0].Name, 'org' => true,
            'address' => WCF_Giving.addressLines(xs[0].BillingStreet, xs[0].BillingCity, xs[0].BillingState, xs[0].BillingPostalCode) };
    }

    static String nameOf(WCF_Giving.Line l) {
        String n = l.org ? l.accountName : l.contactName;
        return String.isBlank(n) ? 'Unknown donor' : n;
    }

    static Map<String, Object> staffLine(WCF_Giving.Line l) {
        return new Map<String, Object>{
            'id' => l.giftId, 'record' => l.recordName, 'donorId' => l.donorKey(), 'donor' => nameOf(l), 'org' => l.org,
            'on' => WCF_Giving.day(l.receivedOn), 'kind' => l.kind, 'amount' => l.amount, 'refunded' => l.refunded, 'value' => l.value,
            'goods' => l.inKind, 'description' => l.description, 'campaign' => l.campaign, 'what' => l.what, 'answered' => l.answered,
            'asks' => l.asks(), 'problem' => l.problem
        };
    }

    static void answer(Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'what', 'value' });
        Id gift = recordId(b.get('id'), Opportunity.SObjectType);
        String what = str(b, 'what', 20);
        Decimal value = money(b, 'value');
        if (gift == null || (what != '' && !WCF_Giving.ANSWERS.contains(what))) throw refuse('bad_request');
        if (what == WCF_Giving.PART ? (value == null || value <= 0) : value != null) throw refuse('bad_value');
        List<Opportunity> os = [SELECT Id, Amount, RecordType.DeveloperName FROM Opportunity WHERE Id = :gift WITH USER_MODE];
        if (os.isEmpty()) { send(404, err('not_found')); return; }
        // Donated goods are described, never priced, so they can't be part of a purchase here.
        if (what == WCF_Giving.PART && os[0].RecordType != null && os[0].RecordType.DeveloperName == 'InKindGift') throw refuse('bad_request');
        if (what == WCF_Giving.PART && os[0].Amount != null && value > os[0].Amount) throw refuse('value_too_big');
        new Desk().answer(gift, what, value);
        send(200, new Map<String, Object>{ 'ok' => true });
    }

    // ── thank-yous ──────────────────────────────────────────────────────────

    static Map<String, Object> thanks() {
        Date since = WCF_AppApi.todayEt().addDays(-SETTLED_DAYS);
        Set<String> waiting = new Set<String>{ WCF_Thanks.TODO, WCF_Thanks.FAILED };
        // Two lists, so what is settled never pushes out what still waits. When a list is too long, the oldest to do are kept.
        List<WCF_Donor_Thanks__c> toDo = thanksRows('Status__c IN :waiting', 'CreatedDate ASC, Id ASC', waiting, since);
        List<WCF_Donor_Thanks__c> done = thanksRows('Status__c NOT IN :waiting AND Done_On__c >= :since', 'Done_On__c DESC, CreatedDate DESC, Id DESC', waiting, since);
        Integer mailCount = 0, ownCount = 0, settledCount = done.size();
        if (toDo.size() < MAX_ROWS) {
            for (WCF_Donor_Thanks__c t : toDo) { if (t.Kind__c == WCF_Thanks.MAIL) mailCount++; else ownCount++; }
        } else {
            mailCount = [SELECT COUNT() FROM WCF_Donor_Thanks__c WHERE Status__c IN :waiting AND Kind__c = :WCF_Thanks.MAIL WITH USER_MODE];
            ownCount = [SELECT COUNT() FROM WCF_Donor_Thanks__c WHERE Status__c IN :waiting AND Kind__c != :WCF_Thanks.MAIL WITH USER_MODE];
        }
        if (settledCount >= MAX_ROWS) settledCount = [SELECT COUNT() FROM WCF_Donor_Thanks__c WHERE Status__c NOT IN :waiting AND Done_On__c >= :since WITH USER_MODE];
        List<WCF_Donor_Thanks__c> rows = new List<WCF_Donor_Thanks__c>();
        for (Integer i = toDo.size() - 1; i >= 0; i--) rows.add(toDo[i]);   // shown newest first
        rows.addAll(done);
        Set<Id> donors = new Set<Id>(), toWrite = new Set<Id>();
        for (WCF_Donor_Thanks__c t : rows) if (waiting.contains(t.Status__c) && t.Contact__c != null) toWrite.add(t.Contact__c);
        Map<Id, Contact> people = new Desk().people(toWrite);
        for (WCF_Donor_Thanks__c t : rows) if (waiting.contains(t.Status__c) && t.Opportunity__c != null) donors.add(t.Account__c != null ? t.Account__c : t.Contact__c);
        // A gift can be refunded, or turn out to be a ticket, after its thank-you was made: say so before anything is mailed.
        Map<Id, WCF_Giving.Line> gifts = new Map<Id, WCF_Giving.Line>();
        donors.remove(null);
        if (!donors.isEmpty()) for (WCF_Giving.Line l : WCF_Giving.ofDonors(donors, AccessLevel.USER_MODE)) if (!gifts.containsKey(l.giftId) || l.counts()) gifts.put(l.giftId, l);
        List<Object> todoRows = new List<Object>(), settled = new List<Object>();
        for (WCF_Donor_Thanks__c t : rows) {
            Boolean org = t.Account__c != null, open = waiting.contains(t.Status__c);
            WCF_Giving.Line g = t.Opportunity__c == null ? null : gifts.get(t.Opportunity__c);
            Map<String, Object> m = new Map<String, Object>{
                'id' => t.Id, 'kind' => t.Kind__c, 'status' => t.Status__c, 'donorId' => org ? t.Account__c : t.Contact__c,
                'donor' => org ? t.Account__r.Name : (t.Contact__r == null ? 'Unknown donor' : t.Contact__r.Name), 'org' => org,
                'attention' => org && t.Contact__r != null ? t.Contact__r.Name : null,
                'item' => t.Item__c, 'reason' => t.Reason__c, 'byHand' => t.Thanks_Key__c == null, 'problem' => t.Problem__c,
                'on' => t.CreatedDate.format('yyyy-MM-dd', 'America/New_York')
            };
            if (open) {
                m.put('address', org ? WCF_Giving.addressLines(t.Account__r.BillingStreet, t.Account__r.BillingCity, t.Account__r.BillingState, t.Account__r.BillingPostalCode)
                    : (t.Contact__r == null ? new List<String>() : WCF_Giving.addressLines(t.Contact__r.MailingStreet, t.Contact__r.MailingCity, t.Contact__r.MailingState, t.Contact__r.MailingPostalCode)));
                m.put('giftOn', g == null ? null : WCF_Giving.day(g.receivedOn));
                m.put('giftId', t.Rule__r?.When__c == WCF_Thanks.YEAR ? null : t.Opportunity__c);   // a year's total isn't about one gift
                m.put('warning', t.Opportunity__c != null && (g == null || !g.counts()));
                m.put('firstName', people.containsKey(t.Contact__c) ? people.get(t.Contact__c).FirstName : null);
                m.put('cantEmail', WCF_Thanks.cantEmail(people.get(t.Contact__c)));
                todoRows.add(m);
            } else {
                m.put('doneOn', WCF_Giving.day(t.Done_On__c));
                m.put('doneBy', t.Done_By__r == null ? null : t.Done_By__r.Name);
                m.put('tracking', t.Tracking__c);
                m.put('subject', t.Subject__c);
                m.put('skipReason', t.Skip_Reason__c);
                settled.add(m);
            }
        }
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'settledDays' => SETTLED_DAYS, 'toDo' => todoRows, 'settled' => settled,
            'mailCount' => mailCount, 'ownCount' => ownCount, 'settledCount' => settledCount };
    }

    static List<WCF_Donor_Thanks__c> thanksRows(String which, String sortBy, Set<String> waiting, Date since) {
        return Database.queryWithBinds('SELECT Id, Kind__c, Status__c, Item__c, Item_Cost__c, Reason__c, Done_On__c, Done_By__r.Name, Tracking__c, Skip_Reason__c, Problem__c, Subject__c, '
            + 'CreatedDate, Thanks_Key__c, Rule__r.When__c, Contact__c, Contact__r.Name, Contact__r.Email, Contact__r.MailingStreet, Contact__r.MailingCity, Contact__r.MailingState, Contact__r.MailingPostalCode, '
            + 'Account__c, Account__r.Name, Account__r.BillingStreet, Account__r.BillingCity, Account__r.BillingState, Account__r.BillingPostalCode, Opportunity__c '
            + 'FROM WCF_Donor_Thanks__c WHERE ' + which + ' ORDER BY ' + sortBy + ' LIMIT ' + MAX_ROWS,
            new Map<String, Object>{ 'waiting' => waiting, 'since' => since }, AccessLevel.USER_MODE);
    }

    static void settle(Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'step', 'tracking', 'reason' });
        Id tid = recordId(b.get('id'), WCF_Donor_Thanks__c.SObjectType);
        String step = str(b, 'step', 10), tracking = str(b, 'tracking', 60), reason = str(b, 'reason', 40);
        if (tid == null || !new Set<String>{ 'done', 'skip', 'undo' }.contains(step)) throw refuse('bad_request');
        if (step == 'skip' ? !SKIP_REASONS.contains(reason) : reason != '') throw refuse('bad_reason');
        if (step != 'done' && tracking != '') throw refuse('bad_request');
        List<WCF_Donor_Thanks__c> ts = [SELECT Id, Kind__c, Status__c, Opportunity__c, Done_On__c FROM WCF_Donor_Thanks__c WHERE Id = :tid WITH USER_MODE];
        if (ts.isEmpty()) { send(404, err('not_found')); return; }
        WCF_Donor_Thanks__c t = ts[0];
        Boolean open = t.Status__c == WCF_Thanks.TODO || t.Status__c == WCF_Thanks.FAILED;
        // An email that went out can't be taken back, so there is nothing to undo.
        Boolean ok = step == 'undo' ? (t.Status__c == WCF_Thanks.SKIPPED || (t.Status__c == WCF_Thanks.DONE && t.Kind__c != WCF_Thanks.EMAIL)) : open;
        if (!ok) { send(409, err('bad_state')); return; }
        WCF_Donor_Thanks__c up = new WCF_Donor_Thanks__c(Id = tid, Status__c = step == 'done' ? WCF_Thanks.DONE : (step == 'skip' ? WCF_Thanks.SKIPPED : WCF_Thanks.TODO),
            Done_On__c = step == 'undo' ? null : WCF_AppApi.todayEt(), Done_By__c = step == 'undo' ? null : UserInfo.getUserId(),
            Tracking__c = step == 'done' && tracking != '' ? tracking : null, Skip_Reason__c = step == 'skip' ? reason : null);
        // An email that failed and was handled by staff was a personal thank-you in the end.
        if (step == 'done' && t.Kind__c == WCF_Thanks.EMAIL) up.Kind__c = WCF_Thanks.PERSONAL;
        Database.update(up, AccessLevel.USER_MODE);
        if (step == 'done' && t.Opportunity__c != null) WCF_Thanks.acknowledge(new Set<Id>{ t.Opportunity__c }, WCF_AppApi.todayEt());
        if (step == 'undo' && t.Status__c == WCF_Thanks.DONE && t.Opportunity__c != null) WCF_Thanks.takeBack(t.Opportunity__c, t.Done_On__c);
        send(200, thanks());
    }

    static void add(Map<String, Object> b) {
        only(b, new Set<String>{ 'donor', 'kind', 'item', 'key' });
        String key = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
        if (b.get('key') != null && key == null) throw refuse('bad_request');
        Id d = donorId(b.get('donor') instanceof String ? (String) b.get('donor') : null);
        String kind = str(b, 'kind', 30), item = str(b, 'item', 120);
        if (d == null || (kind != WCF_Thanks.MAIL && kind != WCF_Thanks.PERSONAL)) throw refuse('bad_request');
        if (kind == WCF_Thanks.MAIL && item == '') throw refuse('item_missing');
        Boolean org = d.getSObjectType() == Account.SObjectType;
        if ((org ? organization(d) : person(d)) == null) { send(404, err('not_found')); return; }
        // One press of "Add to the list" is one thank-you: a second one with the same key gets the first one back.
        Desk desk = new Desk();
        Id had = desk.added(key);
        if (had != null) { send(200, new Map<String, Object>{ 'ok' => true, 'id' => had }); return; }
        WCF_Donor_Thanks__c t = new WCF_Donor_Thanks__c(Kind__c = kind, Item__c = kind == WCF_Thanks.MAIL ? item : null, Status__c = WCF_Thanks.TODO, Reason__c = 'Added by staff', Save_Key__c = key);
        if (org) t.Account__c = d; else t.Contact__c = d;
        try {
            Database.insert(t, AccessLevel.USER_MODE);
        } catch (System.DmlException e) {
            // Two that arrived together: the key is unique, so the other one is the thank-you.
            had = desk.added(key);
            if (had == null) throw e;
        }
        send(200, new Map<String, Object>{ 'ok' => true, 'id' => had == null ? t.Id : had });
    }

    // ── staff's own words ───────────────────────────────────────────────────

    /** One email in this person's own words to one donor, sent now. With "thanks", it settles that line on the list. */
    static void note(Map<String, Object> b) {
        only(b, new Set<String>{ 'donor', 'thanks', 'subject', 'message', 'gift', 'says', 'key' });
        Id d = donorId(b.get('donor') instanceof String ? (String) b.get('donor') : null);
        Id tid = b.get('thanks') == null ? null : recordId(b.get('thanks'), WCF_Donor_Thanks__c.SObjectType);
        if (d == null || (b.get('thanks') != null && tid == null)) throw refuse('bad_request');
        String subject = str(b, 'subject', 100), message = words(b.get('message'));
        if (subject == '') throw refuse('subject_missing');
        if (message == '') throw refuse('message_missing');
        // Pressed again because the first answer was lost: it went, so it doesn't go twice.
        String key = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
        if (key != null && ![SELECT Id FROM WCF_Donor_Thanks__c WHERE Save_Key__c = :key WITH USER_MODE].isEmpty()) { send(200, thanks()); return; }
        Id person = d.getSObjectType() == Contact.SObjectType ? d : null;
        Set<Id> gifts = new Set<Id>();
        if (tid != null) {
            List<WCF_Donor_Thanks__c> held = [SELECT Id FROM WCF_Donor_Thanks__c WHERE Id = :tid FOR UPDATE];   // two people pressing Send at once
            List<WCF_Donor_Thanks__c> ts = [SELECT Id, Kind__c, Status__c, Contact__c, Account__c, Opportunity__c FROM WCF_Donor_Thanks__c WHERE Id = :tid WITH USER_MODE];
            if (held.isEmpty() || ts.isEmpty()) { send(404, err('not_found')); return; }
            WCF_Donor_Thanks__c t = ts[0];
            // An item to mail is settled by mailing it.
            if (d != (t.Account__c != null ? t.Account__c : t.Contact__c) || t.Kind__c == WCF_Thanks.MAIL) throw refuse('bad_request');
            if (t.Status__c != WCF_Thanks.TODO && t.Status__c != WCF_Thanks.FAILED) { send(409, err('bad_state')); return; }
            person = t.Contact__c;
            if (t.Opportunity__c != null) gifts.add(t.Opportunity__c);
        }
        if (person != null && [SELECT COUNT() FROM Contact WHERE Id = :person WITH USER_MODE] == 0) { send(404, err('not_found')); return; }
        Contact c = person == null ? null : new Desk().people(new Set<Id>{ person }).get(person);
        String no = WCF_Thanks.cantEmail(c);
        if (no != null) throw refuse(no);
        if (tid == null && !gave(WCF_Giving.ofDonor(d, AccessLevel.USER_MODE))) throw refuse('no_gift');
        WCF_Giving.Line about = gift(b, d);
        if (tid == null && about != null) {
            // Someone already waits to be thanked for this same gift: this settles it, so nobody thanks them for it again.
            for (WCF_Donor_Thanks__c t : [SELECT Id FROM WCF_Donor_Thanks__c WHERE Contact__c = :d AND Account__c = null AND Opportunity__c = :about.giftId AND Kind__c != :WCF_Thanks.MAIL
                AND Status__c IN (:WCF_Thanks.TODO, :WCF_Thanks.FAILED) AND (Rule__c = null OR Rule__r.When__c != :WCF_Thanks.YEAR) LIMIT 1 FOR UPDATE]) tid = t.Id;
        }
        WCF_Donor_Thanks__c row = new WCF_Donor_Thanks__c(Kind__c = WCF_Thanks.EMAIL, Status__c = WCF_Thanks.DONE, Done_On__c = WCF_AppApi.todayEt(), Done_By__c = UserInfo.getUserId(),
            Subject__c = subject, Message__c = message, Save_Key__c = key);
        Savepoint start = Database.setSavepoint();
        if (tid == null) {
            row.Contact__c = d;
            row.Reason__c = about == null ? 'Written by staff' : WCF_Thanks.forGift(about);
            Database.insert(row, AccessLevel.USER_MODE);
        } else {
            row.Id = tid;
            Database.update(row, AccessLevel.USER_MODE);
        }
        if (about != null) { new Desk().link(row.Id, about.giftId); gifts.add(about.giftId); }
        String problem = WCF_Thanks.note(c.Email, c.FirstName, subject, WCF_Thanks.named(about, message));
        if (problem != null) {
            Database.rollback(start);   // it didn't go, so nothing says it did
            System.debug(LoggingLevel.ERROR, 'WCF_AppGiving note ' + problem);
            send(409, err('not_sent'));
            return;
        }
        if (!gifts.isEmpty()) WCF_Thanks.acknowledge(gifts, WCF_AppApi.todayEt());
        send(200, thanks());
    }

    static Map<String, Object> saved() {
        List<Object> out = new List<Object>();
        for (WCF_Saved_Thanks__c s : [SELECT Id, Name, Subject__c, Message__c FROM WCF_Saved_Thanks__c WHERE Removed__c = false WITH USER_MODE ORDER BY Name, CreatedDate LIMIT 200])
            out.add(new Map<String, Object>{ 'id' => s.Id, 'name' => s.Name, 'subject' => s.Subject__c, 'message' => s.Message__c });
        return new Map<String, Object>{ 'saved' => out };
    }

    static void saveWords(Map<String, Object> b) {
        Id sid = b.get('id') == null ? null : recordId(b.get('id'), WCF_Saved_Thanks__c.SObjectType);
        if (b.get('id') != null && sid == null) throw refuse('bad_request');
        if (sid != null && [SELECT COUNT() FROM WCF_Saved_Thanks__c WHERE Id = :sid WITH USER_MODE] == 0) { send(404, err('not_found')); return; }
        WCF_Saved_Thanks__c s;
        if (b.containsKey('removed')) {
            only(b, new Set<String>{ 'id', 'removed' });
            if (sid == null || !(b.get('removed') instanceof Boolean)) throw refuse('bad_request');
            s = new WCF_Saved_Thanks__c(Removed__c = (Boolean) b.get('removed'));
        } else {
            only(b, new Set<String>{ 'id', 'name', 'subject', 'message', 'key' });
            s = new WCF_Saved_Thanks__c(Name = str(b, 'name', 80), Subject__c = str(b, 'subject', 100), Message__c = words(b.get('message')));
            if (s.Name == '') throw refuse('name_missing');
            if (s.Subject__c == '') throw refuse('subject_missing');
            if (s.Message__c == '') throw refuse('message_missing');
        }
        if (sid != null) {
            s.Id = sid;
            Database.update(s, AccessLevel.USER_MODE);
        } else {
            s.Save_Key__c = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
            Boolean had = s.Save_Key__c != null && ![SELECT Id FROM WCF_Saved_Thanks__c WHERE Save_Key__c = :s.Save_Key__c WITH USER_MODE].isEmpty();
            if (!had) Database.insert(s, AccessLevel.USER_MODE);
        }
        send(200, saved());
    }

    // ── the rules ───────────────────────────────────────────────────────────

    static Map<String, Object> rules() {
        List<Object> out = new List<Object>();
        for (WCF_Thanks_Rule__c r : [SELECT Id, Name, Kind__c, When__c, Minimum_Amount__c, Item__c, Item_Cost__c, Subject__c, Message__c, Active__c, Active_Since__c, Last_Checked__c
                FROM WCF_Thanks_Rule__c WITH USER_MODE ORDER BY Active__c DESC, Kind__c, Minimum_Amount__c, Name LIMIT 100]) {
            out.add(new Map<String, Object>{
                'id' => r.Id, 'name' => r.Name, 'kind' => r.Kind__c, 'when' => r.When__c, 'minimum' => r.Minimum_Amount__c == null ? 0 : r.Minimum_Amount__c,
                'item' => r.Item__c, 'itemCost' => r.Item_Cost__c, 'subject' => r.Subject__c, 'message' => r.Message__c, 'active' => r.Active__c,
                'since' => r.Active_Since__c == null ? null : r.Active_Since__c.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''),
                'checkedAt' => r.Last_Checked__c == null ? null : r.Last_Checked__c.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\'')
            });
        }
        return new Map<String, Object>{ 'asOf' => WCF_AppApi.nowIso(), 'today' => WCF_Giving.day(WCF_AppApi.todayEt()), 'canChange' => superAdmin(), 'rules' => out };
    }

    static void rule(Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'name', 'kind', 'when', 'minimum', 'item', 'itemCost', 'subject', 'message', 'active', 'key' });
        String key = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
        if (b.get('key') != null && key == null) throw refuse('bad_request');
        Id rid = null;
        if (b.get('id') != null) {
            rid = recordId(b.get('id'), WCF_Thanks_Rule__c.SObjectType);
            if (rid == null) throw refuse('bad_request');
        }
        WCF_Thanks_Rule__c r = new WCF_Thanks_Rule__c(Name = str(b, 'name', 80), Kind__c = str(b, 'kind', 30), When__c = str(b, 'when', 30),
            Minimum_Amount__c = money(b, 'minimum'), Item__c = str(b, 'item', 120), Item_Cost__c = money(b, 'itemCost'), Subject__c = str(b, 'subject', 100), Message__c = words(b.get('message')));
        if (!(b.get('active') instanceof Boolean) || !WCF_Thanks.KINDS.contains(r.Kind__c) || !WCF_Thanks.WHENS.contains(r.When__c)) throw refuse('bad_request');
        if (r.Name == '') throw refuse('name_missing');
        if (r.Minimum_Amount__c == null) r.Minimum_Amount__c = 0;
        if (r.When__c == WCF_Thanks.YEAR && r.Minimum_Amount__c <= 0) throw refuse('minimum_missing');
        if (r.Kind__c == WCF_Thanks.MAIL && r.Item__c == '') throw refuse('item_missing');
        if (r.Kind__c == WCF_Thanks.EMAIL && r.Message__c == '') throw refuse('message_missing');
        if (r.Kind__c != WCF_Thanks.MAIL) { r.Item__c = null; r.Item_Cost__c = null; }
        if (r.Kind__c != WCF_Thanks.EMAIL) r.Message__c = null;
        if (r.Kind__c != WCF_Thanks.EMAIL || r.Subject__c == '') r.Subject__c = null;
        if (!new Desk().save(rid, r, (Boolean) b.get('active'), key)) { send(404, err('not_found')); return; }
        send(200, rules());
    }

    static void sample(Map<String, Object> b) {
        only(b, new Set<String>{ 'when', 'subject', 'message', 'donor', 'gift', 'says' });
        String w = str(b, 'when', 30), subject = str(b, 'subject', 100), message = words(b.get('message'));
        if (w != '' && !WCF_Thanks.WHENS.contains(w)) throw refuse('bad_request');
        if (message == '') throw refuse('message_missing');
        Id d = donorId(b.get('donor') instanceof String ? (String) b.get('donor') : null);
        if (b.get('gift') != null && (d == null || w != '')) throw refuse('bad_request');
        String problem = WCF_Thanks.sample(UserInfo.getUserEmail(), UserInfo.getFirstName(), subject, WCF_Thanks.named(gift(b, d), message), w);
        if (problem != null) { System.debug(LoggingLevel.ERROR, 'WCF_AppGiving sample ' + problem); send(409, err('not_sent')); return; }
        send(200, new Map<String, Object>{ 'ok' => true });
    }

    /**
     * Reading who may be emailed, and the three writes this role makes without edit access to the field: which fields, and nothing else. Only called after the
     * checks above (the custom permission, a gift the user can see, a super admin for a rule).
     */
    without sharing class Desk {
        /** For people already on the user's own page: the first name, and what decides whether they may be emailed. */
        Map<Id, Contact> people(Set<Id> ids) {
            return new Map<Id, Contact>([SELECT Id, FirstName, Email, HasOptedOutOfEmail, npsp__Deceased__c, npsp__Do_Not_Contact__c, CreatedDate, LeadSource FROM Contact WHERE Id IN :ids]);
        }
        /** The thank-you this press already made. The key starts with the signed-in person's own Id, so it is never someone else's. */
        Id added(String key) {
            if (key == null) return null;
            List<WCF_Donor_Thanks__c> ts = [SELECT Id FROM WCF_Donor_Thanks__c WHERE Save_Key__c = :key];
            return ts.isEmpty() ? null : ts[0].Id;
        }
        /** The gift an email named, on a thank-you that isn't about one yet. */
        void link(Id thanks, Id gift) {
            for (WCF_Donor_Thanks__c t : [SELECT Id FROM WCF_Donor_Thanks__c WHERE Id = :thanks AND Opportunity__c = null]) update new WCF_Donor_Thanks__c(Id = t.Id, Opportunity__c = gift);
        }
        void answer(Id gift, String what, Decimal value) {
            update new Opportunity(Id = gift, Giving_History__c = what == '' ? null : what, Value_In_Return__c = value);
        }
        /**
         * False when there is no such rule. Switching it on starts it from now, never from an earlier time it was on. So does a new
         * amount, kind or "when" on a rule that is on (Seth, Dec 28 2026): it never reaches back to gifts already looked at.
         * The key is for a new rule: when this press already made one, that rule stays as it is and nothing is added.
         */
        Boolean save(Id rid, WCF_Thanks_Rule__c r, Boolean active, String key) {
            Boolean same = false;
            if (rid == null && key != null) {
                if (![SELECT Id FROM WCF_Thanks_Rule__c WHERE Save_Key__c = :key].isEmpty()) return true;
                r.Save_Key__c = key;
            }
            if (rid != null) {
                List<WCF_Thanks_Rule__c> old = [SELECT Id, Active__c, Kind__c, When__c, Minimum_Amount__c FROM WCF_Thanks_Rule__c WHERE Id = :rid];
                if (old.isEmpty()) return false;
                Decimal least = old[0].Minimum_Amount__c == null ? 0 : old[0].Minimum_Amount__c;
                same = old[0].Active__c && old[0].Kind__c == r.Kind__c && old[0].When__c == r.When__c && least == r.Minimum_Amount__c;
                r.Id = rid;
            }
            r.Active__c = active;
            if (active && !same) { r.Active_Since__c = System.now(); r.Last_Checked__c = null; }
            upsert r;
            return true;
        }
    }

    // ── input ───────────────────────────────────────────────────────────────

    static RefusedException refuse(String code) { RefusedException r = new RefusedException(); r.setMessage(code); return r; }
    static void only(Map<String, Object> b, Set<String> keys) { if (!keys.containsAll(b.keySet())) throw refuse('bad_request'); }
    /** One line of text; blank when it is missing. Refused when it is too long or not text. */
    static String str(Map<String, Object> b, String key, Integer max) {
        Object v = b.get(key);
        if (v == null) return '';
        if (!(v instanceof String)) throw refuse('bad_request');
        String s = ((String) v).replaceAll('[\\p{Cntrl}]+', ' ').normalizeSpace();
        if (s.length() > max) throw refuse('too_long');
        return s;
    }
    static String words(Object v) {
        if (v == null) return '';
        if (!(v instanceof String)) throw refuse('bad_request');
        String s = ((String) v).replaceAll('\\r\\n?', '\n').replaceAll('[\\p{Cntrl}&&[^\\n]]+', ' ').trim();
        if (s.length() > 2000) throw refuse('too_long');
        return s;
    }
    static Decimal money(Map<String, Object> b, String key) {
        Object v = b.get(key);
        if (v == null) return null;
        Decimal d;
        if (v instanceof Integer) d = (Integer) v;
        else if (v instanceof Long) d = (Long) v;
        else if (v instanceof Decimal) d = (Decimal) v;
        else if (v instanceof Double) d = Decimal.valueOf((Double) v);
        else throw refuse('bad_request');
        if (d < 0 || d > MAX_MONEY) throw refuse('bad_amount');
        return d.setScale(2);
    }
    static Id donorId(String s) {
        Id c = recordId(s, Contact.SObjectType);
        return c != null ? c : recordId(s, Account.SObjectType);
    }
    static Id recordId(Object v, Schema.SObjectType t) {
        if (!(v instanceof String) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', (String) v)) return null;
        try {
            Id i = Id.valueOf((String) v);
            return i.getSObjectType() == t ? i : null;
        } catch (Exception e) { return null; }
    }

    @TestVisible static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfapp/v1/giving/').removeEnd('/').toLowerCase();
    }
    static Map<String, Object> err(String code) { return new Map<String, Object>{ 'error' => code }; }
    static void send(Integer status, Object body) {
        RestResponse res = RestContext.response;
        if (res == null) return;
        res.statusCode = status;
        res.addHeader('Content-Type', 'application/json');
        res.addHeader('Cache-Control', 'no-store');
        res.responseBody = Blob.valueOf(JSON.serialize(body));
    }
}
