/**
 * WCF_AppFinance: the "Money received" page of the WCF web app's Finances, called AS THE SIGNED-IN STAFF USER.
 *
 *   GET .../wcfapp/v1/finance/received    money received since January 1 of last year: totals by month and by where it
 *                                         came from, by campaign, and how many records brought in nothing and why
 *
 * Only staff holding the WCF_Development or the WCF_Spending_Admin custom permission get an answer; everyone else gets
 * 403 {"error":"not_allowed"}. Read only.
 *
 * Received, never promised, and sorted one way for the whole app: WCF_Giving reads the payments, takes refunds off and
 * says what each one was. Money staff haven't sorted is its own line, never added to gifts. A part gift is split: what the
 * donor got in return counts with events, the rest with gifts.
 *
 * The figures are read in system mode, because the Spending role has no access to gift records and doesn't need it: what
 * leaves this class is totals, campaign names and counts. Never a donor's name, a record Id or one person's payment.
 *
 * This longer URL mapping wins over WCF_AppApi's /wcfapp/v1/*. Contract mirrored in the app's worker/finance.ts.
 */
@RestResource(urlMapping='/wcfapp/v1/finance/*')
global with sharing class WCF_AppFinance {
    public static final String SPENDING = 'WCF_Spending_Admin';
    /** Where money came from. The website shop's sales are added by the app: they aren't in Salesforce. */
    public static final String GIFTS = 'gifts', GRANTS = 'grants', EVENTS = 'events', FEES = 'fees', UNSORTED = 'unsorted';
    static final Integer MAX_FEES = 5000;

    @HttpGet
    global static void doGet() {
        RestRequest req = RestContext.request;
        try {
            Boolean development = WCF_AppDevelopment.allowed();
            if (!development && !FeatureManagement.checkPermission(SPENDING)) { send(403, err('not_allowed')); return; }
            if (route(req.requestURI) != 'received' || (req.params != null && !req.params.isEmpty())) { send(404, err('not_found')); return; }
            Map<String, Object> out = new Received(WCF_AppApi.todayEt()).report();
            out.put('development', development);
            send(200, out);
        } catch (Exception e) {
            System.debug(LoggingLevel.ERROR, 'WCF_AppFinance GET ' + e.getTypeName() + ': ' + e.getMessage());
            send(500, err('server_error'));
        }
    }

    /** Reads everything and keeps totals. */
    public without sharing class Received {
        Date today, fromDay, lastYearSameDay;
        Map<String, Row> byMonth = new Map<String, Row>(), byCampaign = new Map<String, Row>(), left = new Map<String, Row>();
        Map<String, Decimal> sameDay = new Map<String, Decimal>();

        public Received(Date today) {
            this.today = today;
            fromDay = Date.newInstance(today.year() - 1, 1, 1);
            lastYearSameDay = today.addYears(-1);
        }

        public Map<String, Object> report() {
            for (WCF_Giving.Line l : WCF_Giving.between(fromDay, today, AccessLevel.SYSTEM_MODE)) add(l);
            fees();
            return new Map<String, Object>{
                'asOf' => WCF_AppApi.nowIso(), 'today' => String.valueOf(today), 'from' => String.valueOf(fromDay), 'truncated' => WCF_Giving.truncated,
                'rows' => maps(byMonth), 'campaigns' => maps(byCampaign), 'notCounted' => maps(left), 'lastYearToDate' => sameDay
            };
        }

        void add(WCF_Giving.Line l) {
            if (l.inKind) { row(left, l.receivedOn, 'goods').add(0); return; }
            // What was given back is counted on its own, whether it was all of a payment or part of one.
            if (l.refunded > 0) row(left, l.receivedOn, WCF_Giving.REFUNDED).add(l.refunded);
            if (l.problem == WCF_Giving.REFUNDED) return;
            if (l.problem != null || l.amount <= 0) { row(left, l.receivedOn, l.problem == null ? WCF_Giving.NO_AMOUNT : l.problem).add(l.amount); return; }
            if (l.bucket == WCF_Giving.PARTS) {
                money(l.receivedOn, GIFTS, l.giftPart());
                if (l.value > 0) money(l.receivedOn, EVENTS, l.value);
            } else {
                money(l.receivedOn, l.bucket == WCF_Giving.GIFTS ? GIFTS : l.bucket == WCF_Giving.GRANTS ? GRANTS : l.bucket == WCF_Giving.EVENTS ? EVENTS : UNSORTED, l.amount);
            }
            if (String.isNotBlank(l.campaign)) row(byCampaign, l.receivedOn, l.campaign).add(l.amount);
        }

        /** Service dog application fees: WCF_Giving leaves them out, because they are never gifts. */
        void fees() {
            Set<Id> types = new Set<Id>();
            Map<String, Schema.RecordTypeInfo> rts = Schema.SObjectType.Opportunity.getRecordTypeInfosByDeveloperName();
            for (String dev : WCF_AppDevelopment.NOT_GIFTS) if (rts.containsKey(dev)) types.add(rts.get(dev).getRecordTypeId());
            for (npe01__OppPayment__c p : [SELECT npe01__Payment_Amount__c, npe01__Payment_Date__c FROM npe01__OppPayment__c
                    WHERE npe01__Paid__c = true AND npe01__Payment_Amount__c > 0 AND npe01__Payment_Date__c >= :fromDay AND npe01__Payment_Date__c <= :today
                    AND npe01__Opportunity__r.RecordTypeId IN :types AND (NOT npe01__Opportunity__r.Name LIKE '%ZZTEST%')
                    WITH SYSTEM_MODE LIMIT :MAX_FEES])
                money(p.npe01__Payment_Date__c, FEES, p.npe01__Payment_Amount__c);
            for (Opportunity o : [SELECT Amount, CloseDate FROM Opportunity WHERE RecordTypeId IN :types AND IsWon = true AND Amount > 0
                    AND CloseDate >= :fromDay AND CloseDate <= :today AND (npe01__Number_Of_Payments__c = 0 OR npe01__Number_Of_Payments__c = null)
                    AND (NOT Name LIKE '%ZZTEST%') WITH SYSTEM_MODE LIMIT :MAX_FEES])
                money(o.CloseDate, FEES, o.Amount);
        }

        void money(Date d, String source, Decimal amount) {
            if (amount <= 0) return;
            row(byMonth, d, source).add(amount);
            if (d <= lastYearSameDay) sameDay.put(source, (sameDay.containsKey(source) ? sameDay.get(source) : 0) + amount);
        }

        Row row(Map<String, Row> rows, Date d, String name) {
            String month = String.valueOf(d).left(7), key = month + '|' + name;
            if (!rows.containsKey(key)) rows.put(key, new Row(month, name));
            return rows.get(key);
        }
        List<Object> maps(Map<String, Row> rows) {
            List<Object> out = new List<Object>();
            for (Row r : rows.values()) out.add(new Map<String, Object>{ 'month' => r.month, 'name' => r.name, 'amount' => r.amount, 'count' => r.count });
            return out;
        }
    }

    /** One month and one source (or campaign, or reason). */
    class Row {
        public String month, name;
        public Decimal amount = 0;
        public Integer count = 0;
        Row(String month, String name) { this.month = month; this.name = name; }
        public void add(Decimal a) { amount += a; count++; }
    }

    @TestVisible static String route(String uri) {
        return uri == null ? '' : uri.substringBefore('?').substringAfter('/wcfapp/v1/finance/').removeEnd('/').toLowerCase();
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
