/**
 * WCF_AppInvoices: an instructor's invoice held against the records of the classes it bills for (Seth and A.J., Dec 29 2026: "every
 * administrator or proctor teaching class"). Staff type what the invoice says. Each line is set beside the class record
 * (WCF_AppClassRecords) and the rate WCF approved, and what doesn't agree is named. It approves no rate and no payment, and pays nobody.
 *
 *   GET  /services/apexrest/wcfapp/v1/invoices/list    every invoice with its lines and what doesn't agree, the approved rates, and the classes
 *   POST .../save         {id or null, vendor, number, issued, cohort, total, adjustment, adjustWhy, lines, why, seen, key}   409 exists, changed, not_now, no_change
 *   POST .../check        {id, seen, outcome: agrees|hold|returned, name, note}      409 not_right, note_needed, yours, not_now
 *   POST .../reopen       {id, seen, name, note}                                     a check that was wrong. 409 not_now once it was paid
 *   POST .../paid         {id, seen, day}                                            someone paid it, outside the app. day null: that was a mistake
 *   POST .../remove       {id, seen}                                                 typed in by mistake. 409 was_checked
 *   POST .../rate         {vendor, rate, starts, ends, source, key}                  409 rate_overlap
 *   POST .../rate-end     {id, seen, ends}
 *   POST .../rate-remove  {id, seen}
 *
 * Every answer is the whole list. Who: the Spending role only (WCF_Spending_Admin). No permission set opens the three objects, so the
 * inner class reads and writes them in system mode, after that check. flagsOf below is the one rule for what agrees. "Everything
 * agrees" is refused while anything in STOPS is found, and to the sign-in that filed one of the class records. What is only worth a
 * look (a class cut short, more or less than one for a class, an adjustment) needs a note. Nothing found is kept: a class record corrected later changes the answer here too.
 *
 * Counts and days only from a class, never a person in it. A long number (an account, a card, a tax number) is refused in the words.
 * Never an agent tool. Contract mirrored in the app's worker/invoices.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/invoices/*')
global with sharing class WCF_AppInvoices {
    static final Integer MOST_LINES = 20;
    static final Decimal MOST = 999999.99;
    static final Set<String> OUTCOMES = new Set<String>{ 'agrees', 'hold', 'returned' }, TYPING = new Set<String>{ 'added', 'changed' };
    /** What has to be put right first: no record, cancelled, record not checked yet, another day, billed before, no approved rate, another rate, wrong sums. */
    static final Set<String> STOPS = new Set<String>{ 'none', 'cancelled', 'open', 'date', 'twice', 'no_rate', 'rate', 'sum', 'total' };
    static final Rows SYS = new Rows();

    public static Boolean allowed() { return FeatureManagement.checkPermission(WCF_AppFinance.SPENDING); }

    @HttpGet
    global static void doGet() {
        try {
            if (!allowed()) throw no(403, 'forbidden');
            if (route(RestContext.request) != 'list') throw no(404, 'not_found');
            WCF_AppNextClass.send(200, new Desk().told());
        } catch (Exception e) { WCF_AppNextClass.failed('invoices GET', e); }
    }

    @HttpPost
    global static void doPost() {
        Savepoint sp = Database.setSavepoint();
        try {
            if (!allowed()) throw no(403, 'forbidden');
            String r = route(RestContext.request);
            Map<String, Object> b = WCF_AppNextClass.body(RestContext.request);
            Id about = r == 'save' ? save(b) : r == 'check' ? check(b) : r == 'reopen' ? reopen(b) : r == 'paid' ? paid(b) : r == 'remove' ? remove(b)
                : r == 'rate' ? addRate(b) : r == 'rate-end' ? endRate(b) : r == 'rate-remove' ? removeRate(b) : null;
            if (about == null) throw no(404, 'not_found');
            Map<String, Object> out = new Desk().told();
            out.put('id', about);
            WCF_AppNextClass.send(200, out);
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_AppNextClass.failed('invoices POST', e);
        }
    }

    // =========================== reading ===========================

    /** Everything there is, set side by side once for an answer. */
    class Desk {
        List<WCF_Class_Invoice__c> all = SYS.all();
        List<WCF_Class_Rate__c> rates = SYS.rates();
        Map<Id, List<WCF_Class_Invoice_Line__c>> lines = new Map<Id, List<WCF_Class_Invoice_Line__c>>();
        List<Map<String, Object>> classes;
        /** Class, week and which time: that night, with where its record stands. */
        Map<String, Map<String, Object>> nights = new Map<String, Map<String, Object>>();
        /** A line whose class an earlier line already bills, and the number of the invoice that one is on. */
        Map<Id, String> before = new Map<Id, String>();

        Desk() {
            Set<Id> used = new Set<Id>();
            for (WCF_Class_Invoice__c i : all) { lines.put(i.Id, new List<WCF_Class_Invoice_Line__c>()); if (i.Cohort__c != null) used.add(i.Cohort__c); }
            for (WCF_Class_Invoice_Line__c l : SYS.lines(lines.keySet())) lines.get(l.Invoice__c).add(l);
            classes = WCF_AppClassRecords.forInvoices(used);
            for (Map<String, Object> c : classes) for (Object n : (List<Object>) c.get('nights')) {
                Map<String, Object> night = (Map<String, Object>) n;
                nights.put(c.get('id') + '|' + night.get('week') + '|' + night.get('again'), night);
            }
            // An invoice already found to agree keeps its classes. After those, whichever was typed in first. One that went back holds none.
            Map<String, String> held = new Map<String, String>();
            for (Boolean settled : new List<Boolean>{ true, false }) for (WCF_Class_Invoice__c i : all) {
                if (i.Outcome__c == 'returned' || (i.Outcome__c == 'agrees') != settled) continue;
                for (WCF_Class_Invoice_Line__c l : lines.get(i.Id)) {
                    String k = keyOf(i, l);
                    if (held.containsKey(k)) before.put(l.Id, held.get(k)); else held.put(k, i.Number__c);
                }
            }
        }
        String keyOf(WCF_Class_Invoice__c i, WCF_Class_Invoice_Line__c l) { return i.Cohort__c + '|' + l.Week__c.intValue() + '|' + l.Again__c.intValue(); }
        Map<String, Object> nightOf(WCF_Class_Invoice__c i, WCF_Class_Invoice_Line__c l) { return nights.get(keyOf(i, l)); }

        /** The rate on file for whoever sent the invoice, on the day the class was held. */
        WCF_Class_Rate__c rateOf(WCF_Class_Invoice__c i, WCF_Class_Invoice_Line__c l) {
            Map<String, Object> n = nightOf(i, l);
            Date d = n != null && n.get('heldOn') != null ? Date.valueOf((String) n.get('heldOn')) : l.Held_On__c;
            for (WCF_Class_Rate__c r : rates) if (sameName(r.Vendor__c, i.Vendor__c) && r.Starts_On__c <= d && (r.Ends_On__c == null || r.Ends_On__c >= d)) return r;
            return null;
        }
        List<String> flagsOf(WCF_Class_Invoice__c i, WCF_Class_Invoice_Line__c l) {
            List<String> out = new List<String>();
            Map<String, Object> n = nightOf(i, l);
            WCF_Class_Rate__c approved = rateOf(i, l);
            if (n == null || n.get('sessionId') == null) out.add('none');
            else if (n.get('happened') == 'cancelled') out.add('cancelled');
            else {
                if (n.get('stage') != 'done') out.add('open');
                if (n.get('heldOn') != ymd(l.Held_On__c)) out.add('date');
                if (n.get('happened') == 'part') out.add('short');
            }
            if (before.containsKey(l.Id)) out.add('twice');
            if (approved == null) out.add('no_rate');
            else if (approved.Rate__c != l.Rate__c) out.add('rate');
            if (l.Units__c != 1) out.add('units');
            if ((l.Units__c * l.Rate__c).setScale(2, RoundingMode.HALF_UP) != l.Amount__c) out.add('sum');
            return out;
        }
        /** What is wrong with the invoice as a whole, beside its lines. */
        List<String> flagsOf(WCF_Class_Invoice__c i) {
            List<String> out = new List<String>();
            Decimal sum = i.Adjustment__c;
            for (WCF_Class_Invoice_Line__c l : lines.get(i.Id)) sum += l.Amount__c;
            if (sum != i.Total__c) out.add('total');
            if (i.Adjustment__c != 0) out.add('adjusted');
            return out;
        }
        Set<String> every(WCF_Class_Invoice__c i) {
            Set<String> out = new Set<String>(flagsOf(i));
            for (WCF_Class_Invoice_Line__c l : lines.get(i.Id)) out.addAll(flagsOf(i, l));
            return out;
        }
        Boolean stopped(WCF_Class_Invoice__c i) {
            for (String f : every(i)) if (STOPS.contains(f)) return true;
            return false;
        }
        /** Whether this sign-in filed, or last changed, the record of a class on it. */
        Boolean mine(WCF_Class_Invoice__c i) {
            for (WCF_Class_Invoice_Line__c l : lines.get(i.Id)) { Map<String, Object> n = nightOf(i, l); if (n != null && n.get('mine') == true) return true; }
            return false;
        }
        WCF_Class_Invoice__c one(Id id) {
            for (WCF_Class_Invoice__c i : all) if (i.Id == id) return i;
            throw no(404, 'not_found');
        }

        Map<String, Object> told() {
            List<Object> invoices = new List<Object>(), onFile = new List<Object>();
            for (WCF_Class_Invoice__c i : all) {
                List<Object> rows = new List<Object>();
                for (WCF_Class_Invoice_Line__c l : lines.get(i.Id)) {
                    Map<String, Object> n = nightOf(i, l);
                    WCF_Class_Rate__c approved = rateOf(i, l);
                    rows.add(new Map<String, Object>{ 'week' => l.Week__c.intValue(), 'again' => l.Again__c.intValue(), 'day' => ymd(l.Held_On__c), 'units' => l.Units__c, 'rate' => l.Rate__c, 'amount' => l.Amount__c,
                        'sessionId' => n == null ? null : n.get('sessionId'), 'heldOn' => n == null ? null : n.get('heldOn'), 'stage' => n == null ? null : n.get('stage'), 'taught' => n == null ? null : n.get('taught'),
                        'approved' => approved == null ? null : (Object) approved.Rate__c, 'also' => before.get(l.Id), 'flags' => flagsOf(i, l) });
                }
                invoices.add(new Map<String, Object>{ 'id' => i.Id, 'vendor' => i.Vendor__c, 'number' => i.Number__c, 'issued' => ymd(i.Issued_On__c), 'cohortId' => i.Cohort__c, 'cohort' => i.Cohort__r.Name,
                    'total' => i.Total__c, 'adjustment' => i.Adjustment__c, 'adjustWhy' => i.Adjustment_Why__c, 'outcome' => i.Outcome__c, 'checkedOn' => i.Checked_At__c, 'checkedBy' => i.Checked_Name__c, 'checkedNote' => i.Checked_Note__c,
                    'paidOn' => ymd(i.Paid_On__c), 'flags' => flagsOf(i), 'lines' => rows, 'history' => steps(i.History__c), 'mine' => mine(i), 'changedOn' => seenOf(i.LastModifiedDate) });
            }
            for (WCF_Class_Rate__c r : rates) onFile.add(new Map<String, Object>{ 'id' => r.Id, 'vendor' => r.Vendor__c, 'rate' => r.Rate__c, 'starts' => ymd(r.Starts_On__c), 'ends' => ymd(r.Ends_On__c), 'source' => r.Source__c,
                'addedBy' => r.CreatedBy.Name, 'addedOn' => r.CreatedDate, 'changedOn' => seenOf(r.LastModifiedDate) });
            List<Object> shown = new List<Object>();
            for (Map<String, Object> c : classes) {
                List<Object> ns = new List<Object>();
                for (Object n : (List<Object>) c.get('nights')) { Map<String, Object> night = ((Map<String, Object>) n).clone(); night.remove('mine'); ns.add(night); }
                shown.add(new Map<String, Object>{ 'id' => c.get('id'), 'name' => c.get('name'), 'nights' => ns });
            }
            return new Map<String, Object>{ 'invoices' => invoices, 'rates' => onFile, 'classes' => shown };
        }
    }

    /** For WCF_AppTodo: what waits on this holder of the Spending role, or null for anyone else. Never an amount. */
    public static List<Object> waiting() {
        if (!allowed()) return null;
        List<Object> rows = new List<Object>();
        Boolean open = false;
        for (WCF_Class_Invoice__c i : SYS.all()) if (whyOf(i) != null) open = true;
        if (!open) return rows;
        Desk d = new Desk();
        for (WCF_Class_Invoice__c i : d.all) {
            String why = whyOf(i);
            // Found to agree, and then a class record or a rate was corrected.
            if (why == 'pay' && d.stopped(i)) why = 'again';
            // Whoever filed one of the classes can't settle it. Someone else has to.
            if (why == null || (why == 'check' && d.mine(i))) continue;
            rows.add(new Map<String, Object>{ 'id' => i.Id, 'number' => i.Number__c, 'cohort' => i.Cohort__r.Name, 'why' => why, 'since' => (why == 'check' ? i.CreatedDate : i.Checked_At__c).format('yyyy-MM-dd', 'America/New_York') });
        }
        return rows;
    }
    static String whyOf(WCF_Class_Invoice__c i) { return i.Outcome__c == null ? 'check' : i.Outcome__c == 'hold' ? 'hold' : i.Outcome__c == 'agrees' && i.Paid_On__c == null ? 'pay' : null; }

    // =========================== invoices ===========================

    static Id save(Map<String, Object> b) {
        exactly(b, new Set<String>{ 'id', 'vendor', 'number', 'issued', 'cohort', 'total', 'adjustment', 'adjustWhy', 'lines', 'why', 'seen', 'key' });
        Date today = WCF_AppApi.todayEt();
        WCF_Class_Invoice__c i = new WCF_Class_Invoice__c(Vendor__c = nameIn(b.get('vendor')), Number__c = words(b.get('number'), 40), Issued_On__c = dayOf(b.get('issued')), Total__c = money(b.get('total'), false),
            Adjustment__c = money(b.get('adjustment'), true), Adjustment_Why__c = plain(b.get('adjustWhy'), 255), Cohort__c = WCF_AppNextClass.toId(b.get('cohort'), Cohort__c.SObjectType));
        if (i.Number__c == null || i.Cohort__c == null) throw no(400, 'bad_request');
        if (i.Issued_On__c == null || i.Issued_On__c > today) throw no(400, 'bad_date');
        if ((i.Adjustment__c != 0) != (i.Adjustment_Why__c != null)) throw no(400, 'adjust_why');
        List<WCF_Class_Invoice_Line__c> ls = linesIn(b.get('lines'), today);
        SYS.cohort(i.Cohort__c);
        i.Invoice_Key__c = keyOf(i);
        List<Object> changes;
        String why = plain(b.get('why'), 255);
        WCF_Class_Invoice__c was;
        if (b.get('id') == null) {
            i.Save_Key__c = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
            if (i.Save_Key__c == null) throw no(400, 'bad_request');
            Id had = SYS.byKey(i.Save_Key__c);
            if (had != null) return had;
        } else {
            was = held(b);
            // One that agreed, or went back, is reopened first, with a reason of its own.
            if (was.Outcome__c == 'agrees' || was.Outcome__c == 'returned') throw no(409, 'not_now');
            if (why == null) throw no(400, 'say_why');
            changes = differences(was, SYS.lines(new Set<Id>{ was.Id }), i, ls);
            if (changes.isEmpty()) throw no(409, 'no_change');
            i.Id = was.Id;
        }
        if (SYS.has(i.Invoice_Key__c, i.Id)) throw no(409, 'exists');
        i.Outcome__c = null; i.Checked_At__c = null; i.Checked_By__c = null; i.Checked_Name__c = null; i.Checked_Note__c = null;
        i.History__c = withStep(was == null ? null : was.History__c, was == null ? 'added' : 'changed', null, why, changes);
        SYS.put(i);
        SYS.replace(i.Id, ls);
        return i.Id;
    }

    static Id check(Map<String, Object> b) {
        exactly(b, new Set<String>{ 'id', 'seen', 'outcome', 'name', 'note' });
        Object raw = b.get('outcome');
        String name = nameIn(b.get('name')), note = plain(b.get('note'), 255);
        if (!(raw instanceof String) || !OUTCOMES.contains((String) raw)) throw no(400, 'bad_request');
        String outcome = (String) raw;
        WCF_Class_Invoice__c was = held(b);
        if (was.Outcome__c == 'agrees' || was.Outcome__c == 'returned') throw no(409, 'not_now');
        if (outcome != 'agrees' && note == null) throw no(409, 'note_needed');
        if (outcome == 'agrees') {
            Desk d = new Desk();
            WCF_Class_Invoice__c i = d.one(was.Id);
            if (d.mine(i)) throw no(409, 'yours');
            if (d.stopped(i)) throw no(409, 'not_right');
            // What is left is only worth a look (short, units, adjusted), and says so in a note.
            if (note == null && !d.every(i).isEmpty()) throw no(409, 'note_needed');
        }
        // One that went back gives up its number, so the corrected one can carry it.
        SYS.put(new WCF_Class_Invoice__c(Id = was.Id, Outcome__c = outcome, Checked_At__c = System.now(), Checked_By__c = UserInfo.getUserId(), Checked_Name__c = name, Checked_Note__c = note,
            Invoice_Key__c = outcome == 'returned' ? null : keyOf(was), History__c = withStep(was.History__c, outcome, name, note, null)));
        return was.Id;
    }

    static Id reopen(Map<String, Object> b) {
        exactly(b, new Set<String>{ 'id', 'seen', 'name', 'note' });
        String name = nameIn(b.get('name')), note = plain(b.get('note'), 255);
        WCF_Class_Invoice__c was = held(b);
        if ((was.Outcome__c != 'agrees' && was.Outcome__c != 'returned') || was.Paid_On__c != null) throw no(409, 'not_now');
        if (note == null) throw no(409, 'note_needed');
        if (SYS.has(keyOf(was), was.Id)) throw no(409, 'exists');
        SYS.put(new WCF_Class_Invoice__c(Id = was.Id, Outcome__c = null, Checked_At__c = null, Checked_By__c = null, Checked_Name__c = null, Checked_Note__c = null, Invoice_Key__c = keyOf(was),
            History__c = withStep(was.History__c, 'reopened', name, note, null)));
        return was.Id;
    }

    static Id paid(Map<String, Object> b) {
        exactly(b, new Set<String>{ 'id', 'seen', 'day' });
        Date d = dayOf(b.get('day'));
        WCF_Class_Invoice__c was = held(b);
        if (was.Outcome__c != 'agrees' || (d == null) == (was.Paid_On__c == null)) throw no(409, 'not_now');
        if (d != null && (d < was.Issued_On__c || d > WCF_AppApi.todayEt())) throw no(400, 'bad_date');
        SYS.put(new WCF_Class_Invoice__c(Id = was.Id, Paid_On__c = d, History__c = withStep(was.History__c, d == null ? 'unpaid' : 'paid', null, d == null ? null : ymd(d), null)));
        return was.Id;
    }

    static Id remove(Map<String, Object> b) {
        exactly(b, new Set<String>{ 'id', 'seen' });
        WCF_Class_Invoice__c was = held(b);
        for (Object s : steps(was.History__c)) if (!TYPING.contains((String) ((Map<String, Object>) s).get('step'))) throw no(409, 'was_checked');
        SYS.drop(was);
        return was.Id;
    }

    static List<WCF_Class_Invoice_Line__c> linesIn(Object raw, Date today) {
        if (!(raw instanceof List<Object>) || ((List<Object>) raw).isEmpty() || ((List<Object>) raw).size() > MOST_LINES) throw no(400, 'bad_request');
        List<WCF_Class_Invoice_Line__c> out = new List<WCF_Class_Invoice_Line__c>();
        for (Object x : (List<Object>) raw) {
            if (!(x instanceof Map<String, Object>)) throw no(400, 'bad_request');
            Map<String, Object> l = (Map<String, Object>) x;
            exactly(l, new Set<String>{ 'week', 'again', 'day', 'units', 'rate', 'amount' });
            Date d = dayOf(l.get('day'));
            if (d == null || d > today) throw no(400, 'bad_date');
            Decimal units = money(l.get('units'), false);
            if (units == 0 || units > 99) throw no(400, 'bad_amount');
            out.add(new WCF_Class_Invoice_Line__c(Position__c = out.size() + 1, Week__c = whole(l.get('week'), 1, 7), Again__c = whole(l.get('again'), 0, 3), Held_On__c = d, Units__c = units,
                Rate__c = money(l.get('rate'), false), Amount__c = money(l.get('amount'), false)));
        }
        return out;
    }

    // =========================== rates ===========================

    static Id addRate(Map<String, Object> b) {
        exactly(b, new Set<String>{ 'vendor', 'rate', 'starts', 'ends', 'source', 'key' });
        WCF_Class_Rate__c r = new WCF_Class_Rate__c(Vendor__c = nameIn(b.get('vendor')), Rate__c = money(b.get('rate'), false), Starts_On__c = dayOf(b.get('starts')), Ends_On__c = dayOf(b.get('ends')), Source__c = plain(b.get('source'), 255),
            Save_Key__c = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId()));
        if (r.Save_Key__c == null || r.Source__c == null) throw no(400, 'bad_request');
        if (r.Rate__c == 0) throw no(400, 'bad_amount');
        for (WCF_Class_Rate__c had : SYS.rates()) if (had.Save_Key__c == r.Save_Key__c) return had.Id;
        return fits(r);
    }
    static Id endRate(Map<String, Object> b) {
        exactly(b, new Set<String>{ 'id', 'seen', 'ends' });
        WCF_Class_Rate__c r = heldRate(b);
        return fits(new WCF_Class_Rate__c(Id = r.Id, Vendor__c = r.Vendor__c, Starts_On__c = r.Starts_On__c, Ends_On__c = dayOf(b.get('ends'))));
    }
    static Id removeRate(Map<String, Object> b) {
        exactly(b, new Set<String>{ 'id', 'seen' });
        WCF_Class_Rate__c r = heldRate(b);
        SYS.dropRate(r);
        return r.Id;
    }
    /** One rate a day for a person, so there is never a choice of two. */
    static Id fits(WCF_Class_Rate__c r) {
        if (r.Starts_On__c == null || (r.Ends_On__c != null && r.Ends_On__c < r.Starts_On__c)) throw no(400, 'bad_date');
        for (WCF_Class_Rate__c o : SYS.rates())
            if (o.Id != r.Id && sameName(o.Vendor__c, r.Vendor__c) && (o.Ends_On__c == null || o.Ends_On__c >= r.Starts_On__c) && (r.Ends_On__c == null || r.Ends_On__c >= o.Starts_On__c)) throw no(409, 'rate_overlap');
        SYS.putRate(r);
        return r.Id;
    }

    // =========================== plumbing ===========================

    static WCF_AppNextClass.StopException no(Integer status, String code) { return WCF_AppNextClass.stop(status, code); }
    static void exactly(Map<String, Object> b, Set<String> keys) { if (!keys.equals(b.keySet())) throw no(400, 'bad_request'); }
    static String words(Object raw, Integer max) {
        if (raw == null) return null;
        if (!(raw instanceof String) || ((String) raw).length() > max) throw no(400, 'bad_request');
        return String.isBlank((String) raw) ? null : ((String) raw).trim().replaceAll('\\s+', ' ');
    }
    /** Words with nothing in them that looks like an account, a card or a tax number: nine digits or more in a row, dashes and spaces allowed. */
    static String plain(Object raw, Integer max) {
        String s = words(raw, max);
        if (s != null && Pattern.compile('\\d([\\s-]?\\d){8,}').matcher(s).find()) throw no(400, 'long_number');
        return s;
    }
    static String nameIn(Object raw) {
        String s = plain(raw, 80);
        if (s == null || !Pattern.compile('\\p{L}.*\\p{L}').matcher(s).find()) throw no(400, 'no_name');
        return s;
    }
    /** Dollars and whole cents. Only an adjustment can be below zero. */
    static Decimal money(Object raw, Boolean below) {
        Decimal n = raw instanceof Integer ? (Decimal) (Integer) raw : raw instanceof Decimal ? (Decimal) raw : raw instanceof Double ? Decimal.valueOf((Double) raw) : null;
        if (n == null || n.setScale(2, RoundingMode.DOWN) != n || n.abs() > MOST || (n < 0 && !below)) throw no(400, 'bad_amount');
        return n.setScale(2);
    }
    static Integer whole(Object raw, Integer least, Integer most) {
        if (!(raw instanceof Integer) || (Integer) raw < least || (Integer) raw > most) throw no(400, 'bad_request');
        return (Integer) raw;
    }
    static Date dayOf(Object raw) {
        if (raw == null) return null;
        Date d;
        if (raw instanceof String && Pattern.matches('20\\d{2}-\\d{2}-\\d{2}', (String) raw)) try { d = Date.valueOf((String) raw); } catch (Exception e) { d = null; }
        if (d == null || String.valueOf(d) != (String) raw) throw no(400, 'bad_date');
        return d;
    }
    static String ymd(Date d) { return d == null ? null : String.valueOf(d); }
    static Boolean sameName(String a, String b) { return a != null && b != null && a.equalsIgnoreCase(b); }
    static String keyOf(WCF_Class_Invoice__c i) { return (i.Vendor__c + '|' + i.Number__c).toLowerCase(); }
    /** The version someone is looking at, so nobody saves over, or checks, a change they haven't seen. */
    static String seenOf(Datetime d) { return d.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\''); }

    static List<Object> steps(String raw) { return raw == null ? new List<Object>() : (List<Object>) JSON.deserializeUntyped(raw); }
    static String withStep(String had, String step, String name, String note, List<Object> changes) {
        List<Object> all = steps(had);
        all.add(new Map<String, Object>{ 'on' => System.now().formatGmt('yyyy-MM-dd\'T\'HH:mm:ss\'Z\''), 'by' => UserInfo.getName(), 'step' => step, 'name' => name, 'note' => note, 'changes' => changes == null ? new List<Object>() : changes });
        String out = JSON.serialize(all);
        // Room for about a hundred steps. Past that the oldest go, after the first.
        while (out.length() > 32000 && all.size() > 2) { all.remove(1); out = JSON.serialize(all); }
        return out;
    }
    /** What a change replaced, for the history. */
    static List<Object> differences(WCF_Class_Invoice__c was, List<WCF_Class_Invoice_Line__c> had, WCF_Class_Invoice__c now, List<WCF_Class_Invoice_Line__c> lines) {
        List<Object> out = new List<Object>();
        for (String f : new List<String>{ 'Vendor__c', 'Number__c', 'Issued_On__c', 'Cohort__c', 'Total__c', 'Adjustment__c', 'Adjustment_Why__c' }) {
            Boolean named = f == 'Cohort__c';   // a class by its name, never its Id
            String a = named ? was.Cohort__r.Name : said(was.get(f)), b = named ? SYS.cohort(now.Cohort__c).Name : said(now.get(f));
            if (named ? was.Cohort__c != now.Cohort__c : !same(a, b)) out.add(differs(f.removeEnd('__c').toLowerCase(), a, b));
        }
        for (Integer n = 0; n < Math.max(had.size(), lines.size()); n++) {
            String a = n < had.size() ? said(had[n]) : null, b = n < lines.size() ? said(lines[n]) : null;
            if (!same(a, b)) out.add(differs('line', a, b));
        }
        return out;
    }
    /** Letter by letter: == on two Strings ignores capitals here. */
    static Boolean same(String a, String b) { return a == null ? b == null : a.equals(b); }
    static Map<String, Object> differs(String what, String was, String now) { return new Map<String, Object>{ 'what' => what, 'was' => was, 'now' => now }; }
    static String said(Object v) { return v == null ? null : v instanceof Date ? ymd((Date) v) : v instanceof Decimal ? ((Decimal) v).setScale(2).toPlainString() : String.valueOf(v); }
    static String said(WCF_Class_Invoice_Line__c l) {
        return 'Week ' + l.Week__c.intValue() + (l.Again__c == 0 ? '' : ', held again') + ', ' + ymd(l.Held_On__c) + ', ' + l.Units__c.stripTrailingZeros().toPlainString() + ' at ' + said((Object) l.Rate__c) + ', ' + said((Object) l.Amount__c);
    }

    /** The invoice a change is about, held, and only as the person last saw it. */
    static WCF_Class_Invoice__c held(Map<String, Object> b) {
        Id i = WCF_AppNextClass.toId(b.get('id'), WCF_Class_Invoice__c.SObjectType);
        if (i == null) throw no(400, 'bad_id');
        SYS.hold(i);
        WCF_Class_Invoice__c was = SYS.one(i);
        if (b.get('seen') != seenOf(was.LastModifiedDate)) throw no(409, 'changed');
        return was;
    }
    static WCF_Class_Rate__c heldRate(Map<String, Object> b) {
        Id i = WCF_AppNextClass.toId(b.get('id'), WCF_Class_Rate__c.SObjectType);
        if (i == null) throw no(400, 'bad_id');
        for (WCF_Class_Rate__c r : SYS.rates()) if (r.Id == i) {
            if (b.get('seen') != seenOf(r.LastModifiedDate)) throw no(409, 'changed');
            return r;
        }
        throw no(404, 'not_found');
    }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapp/v1/invoices/').removeEnd('/').toLowerCase();
    }

    /** The only code that touches the three objects. */
    without sharing class Rows {
        /** Oldest first, by the number each got when it was typed in. The app puts the newest on top. */
        List<WCF_Class_Invoice__c> all() { return read(null); }
        WCF_Class_Invoice__c one(Id id) {
            List<WCF_Class_Invoice__c> found = read(id);
            if (found.isEmpty()) throw no(404, 'not_found');
            return found[0];
        }
        List<WCF_Class_Invoice__c> read(Id one) {
            // Every one of them has a number of its own, so an empty name only matches when one is asked for.
            String names = one == null ? '%' : '';
            return [SELECT Id, Vendor__c, Number__c, Issued_On__c, Cohort__c, Cohort__r.Name, Total__c, Adjustment__c, Adjustment_Why__c, Outcome__c, Checked_At__c, Checked_Name__c, Checked_Note__c, Paid_On__c, History__c, CreatedDate, LastModifiedDate
                FROM WCF_Class_Invoice__c WHERE Id = :one OR Name LIKE :names ORDER BY Name LIMIT 1000];
        }
        void hold(Id id) { List<WCF_Class_Invoice__c> rs = [SELECT Id FROM WCF_Class_Invoice__c WHERE Id = :id FOR UPDATE]; }
        List<WCF_Class_Invoice_Line__c> lines(Set<Id> ids) {
            return [SELECT Id, Invoice__c, Position__c, Week__c, Again__c, Held_On__c, Units__c, Rate__c, Amount__c FROM WCF_Class_Invoice_Line__c WHERE Invoice__c IN :ids ORDER BY Invoice__c, Position__c LIMIT 10000];
        }
        List<WCF_Class_Rate__c> rates() { return [SELECT Id, Vendor__c, Rate__c, Starts_On__c, Ends_On__c, Source__c, Save_Key__c, CreatedBy.Name, CreatedDate, LastModifiedDate FROM WCF_Class_Rate__c ORDER BY Vendor__c, Starts_On__c DESC LIMIT 500]; }
        Boolean has(String key, Id but) { return [SELECT COUNT() FROM WCF_Class_Invoice__c WHERE Invoice_Key__c = :key AND Id != :but] > 0; }
        Id byKey(String key) {
            List<WCF_Class_Invoice__c> found = [SELECT Id FROM WCF_Class_Invoice__c WHERE Save_Key__c = :key];
            return found.isEmpty() ? null : found[0].Id;
        }
        Cohort__c cohort(Id id) {
            List<Cohort__c> cs = [SELECT Id, Name FROM Cohort__c WHERE Id = :id];
            if (cs.isEmpty()) throw no(404, 'not_found');
            return cs[0];
        }
        void put(WCF_Class_Invoice__c i) { if (i.Id == null) insert i; else update i; }
        void replace(Id invoice, List<WCF_Class_Invoice_Line__c> ls) {
            delete [SELECT Id FROM WCF_Class_Invoice_Line__c WHERE Invoice__c = :invoice];
            for (WCF_Class_Invoice_Line__c l : ls) l.Invoice__c = invoice;
            insert ls;
        }
        void drop(WCF_Class_Invoice__c i) {
            delete [SELECT Id FROM WCF_Class_Invoice_Line__c WHERE Invoice__c = :i.Id];
            delete i;
        }
        void putRate(WCF_Class_Rate__c r) { if (r.Id == null) insert r; else update r; }
        void dropRate(WCF_Class_Rate__c r) { delete r; }
    }
}
