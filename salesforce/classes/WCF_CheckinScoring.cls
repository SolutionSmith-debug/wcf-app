/**
 * WCF_CheckinScoring: the Resiliency check-in scores, worked out the way the website forms work them out today
 * (FormAssembly Forms 13 and 33: their hidden calculation fields, and the formulas in their Salesforce connectors,
 * read Dec 21 2026). A check-in taken in the WCF web app therefore writes the same Assessment_Result__c a website
 * form writes, and scoring, the high-risk alert, the results letter and staff reports work on it unchanged.
 *
 * Answers are the value of the choice the member picked, in the order the choices are shown (PCL-5 0-4, WHO-5 0-5,
 * CD-RISC 0-4, Brief COPE 1-4, DERS 1-5, MSPSS 1-7, GAD-7 0-3). That is what the website forms store too.
 * DERS questions 1, 4 and 6 are reversed in the total only. A question left blank counts as 0 in every total and
 * average, as on the website forms, and its answer field stays empty. GAD totals are Salesforce formula fields.
 *
 * No question wording here: it is in WCF_Form_Text__c records, never in this public repository.
 */
public without sharing class WCF_CheckinScoring {
    public class BadInputException extends Exception {}

    public class Scale {
        public final String key;
        public final String prefix;
        public final Integer items;
        public final Integer low;
        public final Integer high;
        Scale(String key, String prefix, Integer items, Integer low, Integer high) {
            this.key = key; this.prefix = prefix; this.items = items; this.low = low; this.high = high;
        }
        public String field(Integer n) { return prefix + n + '__c'; }
    }

    /** In the order the website forms ask them. */
    public static final List<Scale> SCALES = new List<Scale>{
        new Scale('pcl5', 'PCL5_Q', 20, 0, 4),
        new Scale('who5', 'WHO5_Q', 5, 0, 5),
        new Scale('cdrisc', 'CDRISC_Q', 10, 0, 4),
        new Scale('cope', 'COPE_Q', 28, 1, 4),
        new Scale('ders', 'DERS_Q', 18, 1, 5),
        new Scale('mspss', 'MSPSS_Q', 12, 1, 7),
        new Scale('gad7', 'GAD7_Q', 7, 0, 3)
    };

    /** DERS questions scored the other way round in the total (6 minus the answer). */
    static final Set<Integer> DERS_REVERSED = new Set<Integer>{ 1, 4, 6 };
    /** Brief COPE: each subscale is the mean of two questions. Adaptive is the mean of 8 subscales, maladaptive of 6. */
    static final List<List<Integer>> COPE_ADAPTIVE = new List<List<Integer>>{
        new List<Integer>{ 2, 7 }, new List<Integer>{ 14, 25 }, new List<Integer>{ 12, 17 }, new List<Integer>{ 20, 24 },
        new List<Integer>{ 18, 28 }, new List<Integer>{ 22, 27 }, new List<Integer>{ 5, 15 }, new List<Integer>{ 10, 23 }
    };
    static final List<List<Integer>> COPE_MALADAPTIVE = new List<List<Integer>>{
        new List<Integer>{ 1, 19 }, new List<Integer>{ 3, 8 }, new List<Integer>{ 9, 21 },
        new List<Integer>{ 4, 11 }, new List<Integer>{ 6, 16 }, new List<Integer>{ 13, 26 }
    };

    /**
     * Answers from the app: { scale key: [answer or null, ...] }. Unknown scales, too many answers, or an answer
     * that isn't one of that scale's choices are refused. Returns every scale, padded with nulls.
     */
    public static Map<String, List<Integer>> answers(Object raw) {
        Map<String, List<Integer>> out = new Map<String, List<Integer>>();
        for (Scale s : SCALES) {
            List<Integer> xs = new List<Integer>();
            for (Integer i = 0; i < s.items; i++) xs.add(null);
            out.put(s.key, xs);
        }
        if (raw == null) return out;
        if (!(raw instanceof Map<String, Object>)) throw new BadInputException('answers');
        Map<String, Object> m = (Map<String, Object>) raw;
        for (String k : m.keySet()) {
            Scale s = scale(k);
            if (s == null) throw new BadInputException('scale');
            Object v = m.get(k);
            if (v == null) continue;
            if (!(v instanceof List<Object>)) throw new BadInputException('list');
            List<Object> given = (List<Object>) v;
            if (given.size() > s.items) throw new BadInputException('length');
            for (Integer i = 0; i < given.size(); i++) {
                Object a = given[i];
                if (a == null) continue;
                if (!(a instanceof Integer)) throw new BadInputException('value');
                Integer n = (Integer) a;
                if (n < s.low || n > s.high) throw new BadInputException('range');
                out.get(s.key)[i] = n;
            }
        }
        return out;
    }

    public static Scale scale(String key) {
        for (Scale s : SCALES) if (s.key == key) return s;
        return null;
    }

    /** How many questions were answered. */
    public static Integer answered(Map<String, List<Integer>> a) {
        Integer n = 0;
        for (List<Integer> xs : a.values()) for (Integer x : xs) if (x != null) n++;
        return n;
    }

    /** Puts every answer and every score on the result, as the website forms' connectors do. */
    public static void apply(Assessment_Result__c r, Map<String, List<Integer>> a) {
        for (Scale s : SCALES) {
            List<Integer> xs = a.get(s.key);
            for (Integer i = 0; i < s.items; i++) if (xs[i] != null) r.put(s.field(i + 1), Decimal.valueOf(xs[i]));
        }

        // PCL-5: total; a cluster counts the questions answered 2 (Moderately) or more.
        List<Integer> p = a.get('pcl5');
        Decimal pTotal = sum(p, 1, 20);
        Integer b = atLeast2(p, 1, 5), c = atLeast2(p, 6, 7), d = atLeast2(p, 8, 14), e = atLeast2(p, 15, 20);
        put(r, 'PCL5_Total__c', pTotal);
        r.PCL5_Flag__c = b >= 1 && c >= 1 && d >= 2 && e >= 2 ? 'MeetsPTSDCriteria' : 'DoesNotMeetCriteria';
        r.PCL5_Fast_Screen__c = pTotal >= 33 ? 'PositiveScreen' : 'NegativeScreen';

        // WHO-5: raw, standard = raw x 4, and the website forms' two classes.
        Decimal wRaw = sum(a.get('who5'), 1, 5), wStd = wRaw * 4;
        put(r, 'WHO5_Raw__c', wRaw);
        put(r, 'WHO5_Standard__c', wStd);
        r.WHO5_Classification__c = wStd <= 50 ? 'Low Well-Being' : 'Moderate High Well-Being';

        // CD-RISC-10.
        Decimal cTotal = sum(a.get('cdrisc'), 1, 10);
        put(r, 'CDRISC_Total__c', cTotal);
        put(r, 'CDRISC_Average__c', cTotal.divide(10, 10));
        r.CDRISC_Category__c = cTotal <= 13 ? 'Very Low' : cTotal <= 20 ? 'Low' : cTotal <= 27 ? 'Moderate' : cTotal <= 34 ? 'High' : 'Very High';

        // Brief COPE.
        List<Integer> k = a.get('cope');
        Decimal adaptive = meanOfPairs(k, COPE_ADAPTIVE), maladaptive = meanOfPairs(k, COPE_MALADAPTIVE);
        Decimal balance = adaptive - maladaptive;
        put(r, 'COPE_Adaptive__c', adaptive);
        put(r, 'COPE_Maladaptive__c', maladaptive);
        put(r, 'COPE_Balance__c', balance);
        r.COPE_Pattern__c = balance > 0.5 ? 'Adaptive Dominant' : balance < -0.5 ? 'Maladaptive Dominant' : 'Balanced';

        // DERS-18: questions 1, 4 and 6 reversed; a blank counts 0 either way.
        List<Integer> s = a.get('ders');
        Decimal dTotal = 0;
        for (Integer i = 1; i <= 18; i++) {
            Integer x = s[i - 1];
            if (x != null) dTotal += DERS_REVERSED.contains(i) ? 6 - x : x;
        }
        put(r, 'DERS_Total__c', dTotal);
        put(r, 'DERS_Average__c', dTotal.divide(18, 10));
        r.DERS_Category__c = dTotal >= 43 ? 'High difficulty' : 'Low difficulty';

        // MSPSS.
        Decimal mSum = sum(a.get('mspss'), 1, 12), mAvg = mSum.divide(12, 10);
        put(r, 'MSPSS_Total_Sum__c', mSum);
        put(r, 'MSPSS_Total_Average__c', mAvg);
        r.MSPSS_Category__c = mAvg < 3 ? 'Low Support' : mAvg <= 5 ? 'Moderate Support' : 'High Support';
        // GAD-2 / GAD-7 totals, screen and severity are formula fields on the record.
    }

    static Decimal sum(List<Integer> xs, Integer fromN, Integer toN) {
        Decimal t = 0;
        for (Integer i = fromN; i <= toN; i++) if (xs[i - 1] != null) t += xs[i - 1];
        return t;
    }
    static Integer atLeast2(List<Integer> xs, Integer fromN, Integer toN) {
        Integer n = 0;
        for (Integer i = fromN; i <= toN; i++) if (xs[i - 1] != null && xs[i - 1] >= 2) n++;
        return n;
    }
    static Decimal meanOfPairs(List<Integer> xs, List<List<Integer>> pairs) {
        Decimal t = 0;
        for (List<Integer> pr : pairs) t += sum(xs, pr[0], pr[0]) + sum(xs, pr[1], pr[1]);
        return t.divide(2 * pairs.size(), 10);
    }

    /** Numbers are rounded to the field's own decimal places, as Salesforce does when a form sends more. */
    static void put(Assessment_Result__c r, String field, Decimal v) {
        Integer places = Schema.SObjectType.Assessment_Result__c.fields.getMap().get(field).getDescribe().getScale();
        r.put(field, v.setScale(places, RoundingMode.HALF_UP));
    }
}
