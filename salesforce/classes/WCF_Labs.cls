/**
 * WCF_Labs: one line of a lab result, for a dog (WCF_Dog_Test__c) or a person (WCF_Lab_Line__c). Both objects have the same
 * fields. Shared by WCF_MemberDogHealth, WCF_AppDogs, WCF_MemberLabs and WCF_AppLabs. No route of its own.
 *
 * The range is the one printed on that paper. Published ranges are in the app (src/lib/lab-ranges.ts), and nothing here or
 * there says what a result means. The limits are the same as src/lib/labs.ts.
 */
public class WCF_Labs {
    public static final Integer LINES_MAX = 120, TEXT_MAX = 80, UNIT_MAX = 30;
    static final Decimal RANGE_MAX = 9999999999L;

    /** Fills one row from what the app sent: {test, result, unit, low, high}. False when it isn't a proper line. */
    public static Boolean fill(SObject row, Object raw, Integer place) {
        if (!(raw instanceof Map<String, Object>)) return false;
        Map<String, Object> t = (Map<String, Object>) raw;
        String test = text(t.get('test'));
        if (test == null || test.length() > TEXT_MAX) return false;
        for (String k : new List<String>{ 'result', 'unit' }) {
            if (t.get(k) != null && !(t.get(k) instanceof String)) return false;
            String s = text(t.get(k));
            if (s != null && s.length() > (k == 'unit' ? UNIT_MAX : TEXT_MAX)) return false;
            row.put(k == 'unit' ? 'Unit__c' : 'Result__c', s);
        }
        for (String k : new List<String>{ 'low', 'high' }) {
            Decimal n = num(t.get(k));
            if (t.get(k) != null && (n == null || Math.abs(n) > RANGE_MAX)) return false;
            row.put(k == 'low' ? 'Low__c' : 'High__c', n?.setScale(4));
        }
        Decimal low = (Decimal) row.get('Low__c'), high = (Decimal) row.get('High__c');
        if (low != null && high != null && low > high) return false;
        row.put('Tested_For__c', test);
        row.put('Line__c', place);
        return true;
    }

    public static List<Object> views(List<SObject> rows) {
        List<Object> out = new List<Object>();
        for (SObject r : rows) out.add(new Map<String, Object>{ 'test' => r.get('Tested_For__c'), 'result' => r.get('Result__c'), 'unit' => r.get('Unit__c'),
            'low' => r.get('Low__c'), 'high' => r.get('High__c') });
        return out;
    }

    /** Whether a plain number is outside the range on its own paper. "<0.2" and "Negative" are no plain number. */
    public static Boolean outside(SObject r) {
        String s = (String) r.get('Result__c');
        if (s == null || !Pattern.matches('-?(\\d{1,3}(,\\d{3})+|\\d{1,10})(\\.\\d{1,6})?', s)) return false;
        Decimal n = Decimal.valueOf(s.remove(',')), low = (Decimal) r.get('Low__c'), high = (Decimal) r.get('High__c');
        return (low != null && n < low) || (high != null && n > high);
    }

    static String text(Object o) { return o instanceof String && String.isNotBlank((String) o) ? ((String) o).trim() : null; }
    /** A number from JSON comes as an Integer, a Long, a Double or a Decimal. */
    public static Decimal num(Object o) {
        if (o instanceof Integer) return (Integer) o;
        if (o instanceof Long) return (Long) o;
        if (o instanceof Decimal) return (Decimal) o;
        return o instanceof Double ? Decimal.valueOf((Double) o) : null;
    }
}
