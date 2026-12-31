/**
 * WCF_DogFoods: WCF's library of dog foods, one record for each exact product with the numbers staff typed from its label. For the
 * staff side (WCF_AppDogs) and the plans that use a food (WCF_DogFeeding). No route of its own.
 *
 * Whoever calls it has already decided that this person may. Handlers see an approved food, and any other one their own plan names
 * (so a recall reaches them), never the history or who changed it. A plan copies the numbers with the label's version: a food changed
 * later never touches a plan. Nothing is deleted: a food that is gone is Retired. Contract mirrored in the app's src/lib/dog-foods.ts.
 */
public without sharing class WCF_DogFoods {
    static final Integer FOODS_MAX = 400, STEPS_MAX = 40;
    public static final Set<String> STATUSES = new Set<String>{ 'Not checked', 'Approved', 'On hold', 'Recalled', 'Retired' }, HELD = new Set<String>{ 'On hold', 'Recalled' };
    static final Set<String> KINDS = new Set<String>{ 'Dry', 'Canned', 'Cooked', 'Raw', 'Freeze-dried raw', 'Treat', 'Supplement or topper' }, RAW = new Set<String>{ 'Raw', 'Freeze-dried raw' };
    /** From the label, besides the product and brand. A change to one of these makes a new version. */
    static final List<String> LABEL = new List<String>{ 'sku', 'kind', 'claim', 'kcalKg', 'pack', 'unit', 'storage', 'openDays' };
    /** Where the label was read, and the day: checking the same label again isn't a new version. */
    static final List<String> CHECKED = new List<String>{ 'source', 'checkedOn' };
    /** A plan's foods, and the calories copied with each. */
    static final Map<String, String> IN_PLAN = new Map<String, String>{ 'foodRef' => 'foodKcalKg', 'treatOneRef' => 'treatOneKcalKg', 'treatTwoRef' => 'treatTwoKcalKg' };

    // =========================== reading ===========================
    public static List<Object> all() { return told([SELECT Id, Name, Product__c, Brand__c, Status__c, Version__c, Details__c, History__c FROM WCF_Dog_Food__c ORDER BY Product__c, Name LIMIT :FOODS_MAX], true); }
    /** What can be picked, and any other food these names stand for. */
    public static List<Object> toPick(Set<String> named) {
        return told([SELECT Id, Name, Product__c, Brand__c, Status__c, Version__c, Details__c FROM WCF_Dog_Food__c WHERE Status__c = 'Approved' OR Name IN :named ORDER BY Product__c, Name LIMIT :FOODS_MAX], false);
    }
    static List<Object> told(List<WCF_Dog_Food__c> foods, Boolean staff) {
        List<Object> out = new List<Object>();
        for (WCF_Dog_Food__c f : foods) {
            Map<String, Object> m = details(f);
            m.putAll(new Map<String, Object>{ 'ref' => f.Name, 'product' => f.Product__c, 'brand' => f.Brand__c, 'status' => f.Status__c, 'version' => f.Version__c });
            if (staff) { m.put('id', f.Id); m.put('steps', steps(f)); }
            out.add(m);
        }
        return out;
    }
    /** The foods this plan names, without the version. */
    public static Set<String> named(Map<String, Object> plan) {
        Set<String> out = new Set<String>();
        if (plan != null) for (String k : IN_PLAN.keySet()) if (plan.get(k) instanceof String) out.add(((String) plan.get(k)).substringBefore('/'));
        return out;
    }
    /** Each food nobody should be feeding from now, and why. */
    public static Map<String, String> heldNow() {
        Map<String, String> out = new Map<String, String>();
        for (WCF_Dog_Food__c f : [SELECT Name, Status__c FROM WCF_Dog_Food__c WHERE Status__c IN :HELD LIMIT :FOODS_MAX]) out.put(f.Name, f.Status__c);
        return out;
    }

    // =========================== a plan that uses one ===========================
    /** A food that is newly picked has to be approved, at the version and calories the page showed. One the plan had already stays as it was copied. */
    public static void check(Map<String, Object> plan, List<Map<String, Object>> before) {
        Map<String, WCF_Dog_Food__c> foods = new Map<String, WCF_Dog_Food__c>();
        Set<String> names = named(plan);
        if (names.isEmpty()) return;
        for (WCF_Dog_Food__c f : [SELECT Name, Status__c, Version__c, Details__c FROM WCF_Dog_Food__c WHERE Name IN :names LIMIT 3]) foods.put(f.Name, f);
        for (String k : IN_PLAN.keySet()) {
            Object ref = plan.get(k), kcal = plan.get(IN_PLAN.get(k));
            if (ref == null) continue;
            Boolean had = false;
            for (Map<String, Object> b : before) if (String.valueOf(b.get(k)) == String.valueOf(ref) && same(b.get(IN_PLAN.get(k)), kcal)) had = true;
            if (had) continue;
            WCF_Dog_Food__c f = foods.get(String.valueOf(ref).substringBefore('/'));
            if (f == null || f.Status__c != 'Approved' || String.valueOf(ref) != f.Name + '/' + f.Version__c.intValue() || !same(details(f).get('kcalKg'), kcal)) throw WCF_DogHealth.no('food_changed');
        }
    }

    // =========================== saving ===========================
    /** {ref, version, was, status, label}: ref null adds one. version and was: what the page showed, so nobody saves over someone else's change. */
    public static void save(Map<String, Object> b, String who) {
        if (!(b.get('label') instanceof Map<String, Object>) || !(b.get('status') instanceof String) || !STATUSES.contains((String) b.get('status'))) throw WCF_DogHealth.no('bad_request');
        Map<String, Object> typed = (Map<String, Object>) b.get('label');
        String product = WCF_DogFeeding.words(typed.get('product'), 120), brand = WCF_DogFeeding.words(typed.get('brand'), 80), status = (String) b.get('status');
        Map<String, Object> d = new Map<String, Object>();
        for (String k : LABEL) d.put(k, plain(typed.get(k)));
        for (String k : CHECKED) d.put(k, plain(typed.get(k)));
        if (product == null || !KINDS.contains(String.valueOf(d.get('kind'))) || d.get('claim') == null) throw WCF_DogHealth.no('bad_request');
        String kind = (String) d.get('kind');
        if (status == 'Approved' && (RAW.contains(kind) || d.get('source') == null || d.get('checkedOn') == null || (d.get('kcalKg') == null && kind != 'Supplement or topper'))) throw WCF_DogHealth.no('food_not_ready');

        WCF_Dog_Food__c f;
        if (b.get('ref') == null) f = new WCF_Dog_Food__c(Version__c = 0);
        else {
            String ref = String.valueOf(b.get('ref'));
            List<WCF_Dog_Food__c> found = [SELECT Id, Name, Product__c, Brand__c, Status__c, Version__c, Details__c, History__c FROM WCF_Dog_Food__c WHERE Name = :ref LIMIT 1 FOR UPDATE];
            if (found.isEmpty()) throw WCF_DogHealth.no('bad_request');
            f = found[0];
            if (!same(f.Version__c, b.get('version')) || f.Status__c != String.valueOf(b.get('was'))) throw WCF_DogHealth.no('food_edited');
        }
        for (WCF_Dog_Food__c x : [SELECT Id, Brand__c, Details__c FROM WCF_Dog_Food__c WHERE Product__c = :product AND Status__c != 'Retired' LIMIT 50])
            if (x.Id != f.Id && status != 'Retired' && x.Brand__c == brand && String.valueOf(details(x).get('sku')) == String.valueOf(d.get('sku'))) throw WCF_DogHealth.no('food_twice');

        Map<String, Object> had = details(f);
        Boolean newLabel = f.Id == null || !mark(f.Product__c, f.Brand__c, had, LABEL).equals(mark(product, brand, d, LABEL));
        if (!newLabel && f.Status__c == status && mark(null, null, had, CHECKED).equals(mark(null, null, d, CHECKED))) return;
        if (newLabel) f.Version__c += 1;
        f.Product__c = product;
        f.Brand__c = brand;
        f.Status__c = status;
        f.Details__c = WCF_DogFeeding.write(d);
        List<Object> past = steps(f);
        Map<String, Object> step = new Map<String, Object>{ 'at' => WCF_AppApi.nowIso(), 'by' => who, 'version' => f.Version__c, 'status' => status, 'kcalKg' => d.get('kcalKg') };
        if (past.isEmpty()) past.add(step); else past.add(0, step);   // Apex can't put something at 0 in an empty list
        while (past.size() > STEPS_MAX) past.remove(past.size() - 1);
        f.History__c = JSON.serialize(past);
        WCF_DogFeeding.store(f);
    }

    // =========================== helpers ===========================
    static Map<String, Object> details(WCF_Dog_Food__c f) {
        Object o = WCF_DogFeeding.read(f.Details__c);
        return o instanceof Map<String, Object> ? (Map<String, Object>) o : new Map<String, Object>();
    }
    static List<Object> steps(WCF_Dog_Food__c f) {
        Object o = WCF_DogFeeding.read(f.History__c);
        return o instanceof List<Object> ? (List<Object>) o : new List<Object>();
    }
    /** A few words or a number, as the app checked them. */
    static Object plain(Object x) { return x == null || x instanceof String ? (Object) WCF_DogFeeding.words(x, 300) : (Object) WCF_DogFeeding.aNumber(x); }
    static String mark(String product, String brand, Map<String, Object> d, List<String> keys) {
        List<String> out = new List<String>{ product, brand };
        for (String k : keys) out.add(d.get(k) == null ? '' : d.get(k) instanceof String ? (String) d.get(k) : Decimal.valueOf(String.valueOf(d.get(k))).stripTrailingZeros().toPlainString());
        return JSON.serialize(out);
    }
    static Boolean same(Object a, Object b) {
        if (a == null || b == null) return a == null && b == null;
        return a instanceof String || b instanceof String ? false : Decimal.valueOf(String.valueOf(a)) == Decimal.valueOf(String.valueOf(b));
    }
}
