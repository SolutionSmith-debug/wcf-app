/**
 * WCF_AppCards: the monthly statements of WCF's credit cards (Seth, Dec 29 2026): what is owed, when it is due, and what the card
 * cost in fees and interest. Staff type or read the totals off the statement. It pays nothing and talks to no bank.
 *
 *   GET  /services/apexrest/wcfapp/v1/cards/list     every statement, newest first
 *   POST .../save   {id or null, card, end, closing, previous, credits, charges, fees, interest, balance, minimum, due, last, seen, key}
 *   POST .../paid   {id, on, amount, seen}   someone paid it. on null: that was a mistake
 *   POST .../remove {id, seen}               a statement that was added by mistake
 *
 * Every answer is the whole list. Who: the Spending role only (WCF_Spending_Admin). No permission set opens the object, so the inner
 * class reads and writes it in system mode, after that check. "remind" below is the one rule for what Home and Everything waiting
 * show (waiting(), for WCF_AppTodo): never an amount. Each charge on a card is already in QuickBooks, so nothing here is ever added
 * to spending. Only the card's last four digits are kept. Never an agent tool. Contract mirrored in the app's worker/cards.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/cards/*')
global with sharing class WCF_AppCards {
    /** Paying is on the list from this many days before the due date. The next statement, from this many days after it should have closed. */
    public static final Integer PAY_DAYS = 10, ADD_DAYS = 3;
    /** A due date further than this from the closing date is a slip. */
    static final Integer DUE_WITHIN = 70;
    static final Decimal MOST = 9999999.99;
    static final Rows SYS = new Rows();

    public static Boolean allowed() { return FeatureManagement.checkPermission(WCF_AppFinance.SPENDING); }

    @HttpGet
    global static void doGet() {
        try {
            if (!allowed()) throw WCF_AppNextClass.stop(403, 'forbidden');
            if (route(RestContext.request) != 'list') throw WCF_AppNextClass.stop(404, 'not_found');
            WCF_AppNextClass.send(200, everything());
        } catch (Exception e) { WCF_AppNextClass.failed('cards GET', e); }
    }

    @HttpPost
    global static void doPost() {
        Savepoint sp = Database.setSavepoint();
        try {
            if (!allowed()) throw WCF_AppNextClass.stop(403, 'forbidden');
            String r = route(RestContext.request);
            if (!new Set<String>{ 'save', 'paid', 'remove' }.contains(r)) throw WCF_AppNextClass.stop(404, 'not_found');
            Map<String, Object> b = WCF_AppNextClass.body(RestContext.request);
            Id about = r == 'save' ? save(b) : r == 'paid' ? paid(b) : remove(b);
            Map<String, Object> out = everything();
            out.put('id', about);
            WCF_AppNextClass.send(200, out);
        } catch (Exception e) {
            Database.rollback(sp);
            WCF_AppNextClass.failed('cards POST', e);
        }
    }

    // =========================== reading ===========================

    static Map<String, Object> everything() {
        List<WCF_Card_Statement__c> all = SYS.all();
        Map<Id, String> why = reminders(all);
        List<Object> out = new List<Object>();
        for (WCF_Card_Statement__c s : all)
            out.add(new Map<String, Object>{ 'id' => s.Id, 'card' => s.Card_Name__c, 'end' => s.Card_End__c, 'closing' => ymd(s.Closing_Date__c), 'previous' => s.Previous_Balance__c, 'credits' => s.Payments_Credits__c,
                'charges' => s.New_Charges__c, 'fees' => s.Fees__c, 'interest' => s.Interest__c, 'balance' => s.New_Balance__c, 'minimum' => s.Minimum_Due__c, 'due' => ymd(s.Due_On__c), 'paidOn' => ymd(s.Paid_On__c),
                'paid' => s.Paid_Amount__c, 'last' => s.Last_One__c, 'remind' => why.get(s.Id), 'changedOn' => seenOf(s), 'changedBy' => s.LastModifiedBy.Name });
        return new Map<String, Object>{ 'statements' => out };
    }

    /** Each card's newest statement, if it needs someone. The list comes newest first. A newer statement settles the one before it. */
    static Map<Id, String> reminders(List<WCF_Card_Statement__c> newestFirst) {
        Map<Id, String> why = new Map<Id, String>();
        Set<String> had = new Set<String>();
        for (WCF_Card_Statement__c s : newestFirst) if (had.add(s.Card_End__c)) why.put(s.Id, remind(s));
        return why;
    }
    /** "pay" until someone records the payment, then "add" once the next statement should be there. Null: nothing yet. */
    @TestVisible static String remind(WCF_Card_Statement__c s) {
        Date today = WCF_AppApi.todayEt();
        if (s.New_Balance__c > 0 && s.Due_On__c != null && s.Paid_On__c == null && s.Due_On__c <= today.addDays(PAY_DAYS)) return 'pay';
        return !s.Last_One__c && nextBy(s) <= today ? 'add' : null;
    }
    static Date nextBy(WCF_Card_Statement__c s) { return s.Closing_Date__c.addMonths(1).addDays(ADD_DAYS); }

    /** For WCF_AppTodo: the cards that need someone now, or null for anyone without the Spending role. Never an amount. */
    public static List<Object> waiting() {
        if (!allowed()) return null;
        List<Object> rows = new List<Object>();
        List<WCF_Card_Statement__c> all = SYS.all();
        Map<Id, String> why = reminders(all);
        for (WCF_Card_Statement__c s : all) if (why.get(s.Id) != null)
            rows.add(new Map<String, Object>{ 'id' => s.Id, 'card' => s.Card_Name__c, 'end' => s.Card_End__c, 'why' => why.get(s.Id), 'due' => why.get(s.Id) == 'pay' ? ymd(s.Due_On__c) : null, 'since' => why.get(s.Id) == 'pay' ? null : ymd(nextBy(s)) });
        return rows;
    }

    // =========================== writing ===========================

    static Id save(Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'card', 'end', 'closing', 'previous', 'credits', 'charges', 'fees', 'interest', 'balance', 'minimum', 'due', 'last', 'seen', 'key' });
        WCF_Card_Statement__c s = new WCF_Card_Statement__c(
            Card_Name__c = words(b.get('card'), 60), Closing_Date__c = dayOf(b.get('closing')), Due_On__c = dayOf(b.get('due')), Previous_Balance__c = amount(b.get('previous'), true), New_Balance__c = amount(b.get('balance'), true),
            Payments_Credits__c = amount(b.get('credits'), false), New_Charges__c = amount(b.get('charges'), false), Fees__c = amount(b.get('fees'), false), Interest__c = amount(b.get('interest'), false),
            Minimum_Due__c = amount(b.get('minimum'), false), Last_One__c = b.get('last') == true);
        String cardEnd = b.get('end') instanceof String ? (String) b.get('end') : '';
        if (s.Card_Name__c == null || !Pattern.matches('[0-9]{4}', cardEnd) || s.New_Balance__c == null || !(b.get('last') instanceof Boolean)) throw WCF_AppNextClass.stop(400, 'bad_request');
        if (s.Closing_Date__c == null || s.Closing_Date__c > WCF_AppApi.todayEt()) throw WCF_AppNextClass.stop(400, 'bad_date');
        if (s.Due_On__c != null && (s.Due_On__c < s.Closing_Date__c || s.Due_On__c > s.Closing_Date__c.addDays(DUE_WITHIN))) throw WCF_AppNextClass.stop(400, 'bad_due');
        // Without a due date nobody would be reminded to pay it.
        if (s.New_Balance__c > 0 && s.Due_On__c == null) throw WCF_AppNextClass.stop(400, 'no_due');
        s.Card_End__c = cardEnd;
        s.Statement_Key__c = cardEnd + ':' + ymd(s.Closing_Date__c);
        if (b.get('id') != null) s.Id = held(b).Id;
        else {
            s.Save_Key__c = WCF_SaveOnce.key(b.get('key'), UserInfo.getUserId());
            if (s.Save_Key__c == null) throw WCF_AppNextClass.stop(400, 'bad_request');
            Id had = SYS.byKey(s.Save_Key__c);
            if (had != null) return had;
        }
        if (SYS.has(s.Statement_Key__c, s.Id)) throw WCF_AppNextClass.stop(409, 'exists');
        SYS.put(s);
        return s.Id;
    }

    static Id paid(Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'on', 'amount', 'seen' });
        Date d = dayOf(b.get('on'));
        Decimal n = amount(b.get('amount'), false);
        if ((d == null) != (n == null)) throw WCF_AppNextClass.stop(400, 'bad_request');
        WCF_Card_Statement__c s = held(b);
        if (d != null && (d < s.Closing_Date__c || d > WCF_AppApi.todayEt())) throw WCF_AppNextClass.stop(400, 'bad_date');
        SYS.put(new WCF_Card_Statement__c(Id = s.Id, Paid_On__c = d, Paid_Amount__c = n));
        return s.Id;
    }

    static Id remove(Map<String, Object> b) {
        only(b, new Set<String>{ 'id', 'seen' });
        WCF_Card_Statement__c s = held(b);
        SYS.drop(s);
        return s.Id;
    }

    // =========================== plumbing ===========================

    /** The statement a change is about, held, and only as the person last saw it. */
    static WCF_Card_Statement__c held(Map<String, Object> b) {
        Id i = WCF_AppNextClass.toId(b.get('id'), WCF_Card_Statement__c.SObjectType);
        if (i == null) throw WCF_AppNextClass.stop(400, 'bad_id');
        WCF_Card_Statement__c s = SYS.held(i);
        if (b.get('seen') != seenOf(s)) throw WCF_AppNextClass.stop(409, 'changed');
        return s;
    }
    static void only(Map<String, Object> b, Set<String> keys) {
        if (!keys.containsAll(b.keySet())) throw WCF_AppNextClass.stop(400, 'bad_request');
    }
    static String words(Object raw, Integer max) {
        if (!(raw instanceof String) || ((String) raw).length() > max || String.isBlank((String) raw)) return null;
        return ((String) raw).trim();
    }
    /** Dollars and whole cents, or null for "not noted". Only a balance can be below zero. */
    static Decimal amount(Object raw, Boolean below) {
        if (raw == null) return null;
        Decimal n = raw instanceof Integer ? (Decimal) (Integer) raw : raw instanceof Decimal ? (Decimal) raw : raw instanceof Double ? Decimal.valueOf((Double) raw) : null;
        if (n == null || n.setScale(2) != n || n.abs() > MOST || (n < 0 && !below)) throw WCF_AppNextClass.stop(400, 'bad_amount');
        return n.setScale(2);
    }
    static Date dayOf(Object raw) {
        if (raw == null) return null;
        Date d = null;
        if (raw instanceof String && Pattern.matches('20\\d{2}-\\d{2}-\\d{2}', (String) raw)) try { d = Date.valueOf((String) raw); } catch (Exception e) { d = null; }
        if (d == null || String.valueOf(d) != (String) raw) throw WCF_AppNextClass.stop(400, 'bad_date');
        return d;
    }
    static String ymd(Date d) { return d == null ? null : String.valueOf(d); }
    static String seenOf(WCF_Card_Statement__c s) { return s.LastModifiedDate.formatGmt('yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\''); }
    static String route(RestRequest req) {
        return req.requestURI == null ? '' : req.requestURI.substringBefore('?').substringAfter('/wcfapp/v1/cards/').removeEnd('/').toLowerCase();
    }

    /** The only code that touches the object. */
    without sharing class Rows {
        List<WCF_Card_Statement__c> all() {
            return [SELECT Id, Card_Name__c, Card_End__c, Closing_Date__c, Previous_Balance__c, Payments_Credits__c, New_Charges__c, Fees__c, Interest__c, New_Balance__c, Minimum_Due__c, Due_On__c, Paid_On__c, Paid_Amount__c, Last_One__c,
                LastModifiedDate, LastModifiedBy.Name FROM WCF_Card_Statement__c ORDER BY Closing_Date__c DESC, Card_End__c LIMIT 500];
        }
        /** Held while it is changed, so two people can't change it at the same moment. */
        WCF_Card_Statement__c held(Id i) {
            List<WCF_Card_Statement__c> found = [SELECT Id, Closing_Date__c, LastModifiedDate FROM WCF_Card_Statement__c WHERE Id = :i FOR UPDATE];
            if (found.isEmpty()) throw WCF_AppNextClass.stop(404, 'not_found');
            return found[0];
        }
        Boolean has(String statementKey, Id but) { return [SELECT COUNT() FROM WCF_Card_Statement__c WHERE Statement_Key__c = :statementKey AND Id != :but] > 0; }
        Id byKey(String key) {
            List<WCF_Card_Statement__c> found = [SELECT Id FROM WCF_Card_Statement__c WHERE Save_Key__c = :key];
            return found.isEmpty() ? null : found[0].Id;
        }
        void put(WCF_Card_Statement__c s) { if (s.Id == null) insert s; else update s; }
        void drop(WCF_Card_Statement__c s) { delete s; }
    }
}
