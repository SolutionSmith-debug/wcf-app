/**
 * WCF_DogFeeding: the feeding tracker, for the member side (WCF_MemberDogHealth) and the staff side (WCF_AppDogs). No route of
 * its own.
 *
 * Whoever calls it has already decided that this person may do this for this dog: it runs "without sharing" because plans and
 * days belong to the handler's side (Private). A tracker is one dog's, as one keeper filled it in: a handler, or WCF when the
 * handler is null. No keeper ever gets another one's through here: every query names both.
 *
 * WCF_Feeding_Plan__c: one for each day a plan started. The same start day again puts that plan right; a new day adds one, so
 * the earlier plan stays. The app works the numbers out (src/lib/feeding.ts) and sends the two that a day is held against.
 * WCF_Feeding_Day__c: one for each day, with the target and the food's calories of the plan in force on it.
 */
public without sharing class WCF_DogFeeding {
    static final Integer PLANS_MAX = 24, DAYS_MAX = 130, BACK_DAYS = 120, JSON_MAX = 8000;
    static final Map<String, SObjectField> NUMBERS = new Map<String, SObjectField>{
        'mainG' => WCF_Feeding_Day__c.Main_Food_Grams__c, 'extraKcal' => WCF_Feeding_Day__c.Extra_Calories__c, 'stool' => WCF_Feeding_Day__c.Stool__c,
        'activityMin' => WCF_Feeding_Day__c.Activity_Minutes__c, 'weightLb' => WCF_Feeding_Day__c.Weight_Lb__c, 'body' => WCF_Feeding_Day__c.Body_Condition__c };
    static final Map<String, SObjectField> PICKS = new Map<String, SObjectField>{
        'appetite' => WCF_Feeding_Day__c.Appetite__c, 'recovery' => WCF_Feeding_Day__c.Recovery__c, 'muscle' => WCF_Feeding_Day__c.Muscle__c };

    // =========================== reading ===========================
    public static Map<String, Object> book(Id dogId, Id handlerId) {
        List<Object> plans = new List<Object>(), days = new List<Object>();
        List<WCF_Feeding_Plan__c> ps = plansOf(dogId, handlerId);
        for (WCF_Feeding_Plan__c p : ps) plans.add(new Map<String, Object>{ 'startsOn' => WCF_DogHealth.ymd(p.Starts_On__c),
            'details' => read(p.Details__c), 'kcal' => p.Target_Calories__c, 'mainG' => p.Main_Food_Grams__c });
        for (WCF_Feeding_Day__c d : [SELECT Day__c, Main_Food_Grams__c, Extra_Calories__c, Target_Calories__c, Food_Calories_Kg__c, Water__c, Stool__c, Appetite__c, Activity_Minutes__c, Recovery__c, Weight_Lb__c,
                Body_Condition__c, Muscle__c, Note__c FROM WCF_Feeding_Day__c WHERE Dog__c = :dogId AND Handler__c = :handlerId ORDER BY Day__c DESC, CreatedDate DESC LIMIT :DAYS_MAX]) {
            Map<String, Object> m = new Map<String, Object>{ 'day' => WCF_DogHealth.ymd(d.Day__c), 'targetKcal' => d.Target_Calories__c, 'foodKcalKg' => d.Food_Calories_Kg__c,
                'water' => d.Water__c == null ? null : (Object) (d.Water__c == 'Yes'), 'note' => d.Note__c };
            for (String k : NUMBERS.keySet()) m.put(k, d.get(NUMBERS.get(k)));
            for (String k : PICKS.keySet()) m.put(k, d.get(PICKS.get(k)));
            days.add(m);
        }
        return new Map<String, Object>{ 'plans' => plans, 'days' => days, 'supplies' => ps.isEmpty() ? null : read(ps[0].Supplies__c) };
    }
    static List<WCF_Feeding_Plan__c> plansOf(Id dogId, Id handlerId) {
        return [SELECT Id, Starts_On__c, Details__c, Supplies__c, Target_Calories__c, Main_Food_Grams__c, Food_Calories_Kg__c FROM WCF_Feeding_Plan__c
            WHERE Dog__c = :dogId AND Handler__c = :handlerId ORDER BY Starts_On__c DESC, CreatedDate DESC LIMIT :PLANS_MAX];
    }
    /** The handlers who kept a tracker for this dog, for staff. */
    public static List<Contact> keepers(Id dogId) {
        Set<Id> who = new Set<Id>();
        for (AggregateResult r : [SELECT Handler__c h FROM WCF_Feeding_Plan__c WHERE Dog__c = :dogId AND Handler__c != null GROUP BY Handler__c LIMIT 50]) who.add((Id) r.get('h'));
        for (AggregateResult r : [SELECT Handler__c h FROM WCF_Feeding_Day__c WHERE Dog__c = :dogId AND Handler__c != null GROUP BY Handler__c LIMIT 50]) who.add((Id) r.get('h'));
        return [SELECT Id, Name FROM Contact WHERE Id IN :who ORDER BY Name LIMIT 20];
    }

    // =========================== saving ===========================
    /** {startsOn, details, kcal, mainG, foodKcalKg} */
    public static void savePlan(Id dogId, Id handlerId, Map<String, Object> b) {
        Date starts = aDay(b.get('startsOn'));
        hold(dogId);
        List<WCF_Feeding_Plan__c> had = plansOf(dogId, handlerId);
        WCF_Feeding_Plan__c p;
        for (WCF_Feeding_Plan__c x : had) if (x.Starts_On__c == starts) { p = x; break; }
        if (p == null) p = new WCF_Feeding_Plan__c(Dog__c = dogId, Handler__c = handlerId, Starts_On__c = starts, Supplies__c = had.isEmpty() ? null : had[0].Supplies__c);
        p.Details__c = write(b.get('details'));
        p.Target_Calories__c = aNumber(b.get('kcal'));
        p.Main_Food_Grams__c = aNumber(b.get('mainG'));
        p.Food_Calories_Kg__c = aNumber(b.get('foodKcalKg'));
        store(p);
        // Days already logged under this plan are held against it too.
        List<WCF_Feeding_Plan__c> now = plansOf(dogId, handlerId);
        List<WCF_Feeding_Day__c> days = [SELECT Id, Day__c FROM WCF_Feeding_Day__c WHERE Dog__c = :dogId AND Handler__c = :handlerId AND Day__c >= :starts LIMIT 500];
        for (WCF_Feeding_Day__c d : days) against(d, now);
        update days;
    }

    /** {day, mainG, extraKcal, water, stool, appetite, activityMin, recovery, weightLb, body, muscle, note}: the whole day each time. */
    public static void saveDay(Id dogId, Id handlerId, Map<String, Object> b) {
        Date day = aDay(b.get('day'));
        hold(dogId);
        List<WCF_Feeding_Day__c> had = [SELECT Id, Day__c FROM WCF_Feeding_Day__c WHERE Dog__c = :dogId AND Handler__c = :handlerId AND Day__c = :day ORDER BY CreatedDate LIMIT 1];
        WCF_Feeding_Day__c d = had.isEmpty() ? new WCF_Feeding_Day__c(Dog__c = dogId, Handler__c = handlerId, Day__c = day) : had[0];
        for (String k : NUMBERS.keySet()) d.put(NUMBERS.get(k), aNumber(b.get(k)));
        for (String k : PICKS.keySet()) d.put(PICKS.get(k), words(b.get(k), 40));
        Object water = b.get('water');
        if (water != null && !(water instanceof Boolean)) throw WCF_DogHealth.no('bad_request');
        d.Water__c = water == null ? null : (Boolean) water ? 'Yes' : 'No';
        d.Note__c = words(b.get('note'), 500);
        against(d, plansOf(dogId, handlerId));
        store(d);
    }
    public static void removeDay(Id dogId, Id handlerId, Map<String, Object> b) {
        Date day = aDay(b.get('day'));
        delete [SELECT Id FROM WCF_Feeding_Day__c WHERE Dog__c = :dogId AND Handler__c = :handlerId AND Day__c = :day];
    }
    /** {supplies}: the whole list each time. It hangs on the newest plan, and moves to the next one. */
    public static void saveSupplies(Id dogId, Id handlerId, Map<String, Object> b) {
        hold(dogId);
        List<WCF_Feeding_Plan__c> had = plansOf(dogId, handlerId);
        if (had.isEmpty()) throw WCF_DogHealth.no('no_plan');
        store(new WCF_Feeding_Plan__c(Id = had[0].Id, Supplies__c = write(b.get('supplies'))));
    }

    // =========================== helpers ===========================
    /** The plan in force on that day: the newest that had started. */
    static void against(WCF_Feeding_Day__c d, List<WCF_Feeding_Plan__c> newestFirst) {
        d.Target_Calories__c = null;
        d.Food_Calories_Kg__c = null;
        for (WCF_Feeding_Plan__c p : newestFirst) if (p.Starts_On__c <= d.Day__c) {
            d.Target_Calories__c = p.Target_Calories__c;
            d.Food_Calories_Kg__c = p.Food_Calories_Kg__c;
            return;
        }
    }
    /** One save at a time for a dog, so two presses never make two of the same day. */
    static void hold(Id dogId) { List<Dog__c> d = [SELECT Id FROM Dog__c WHERE Id = :dogId FOR UPDATE]; }
    static void store(SObject s) {
        try { if (s.Id == null) insert s; else update s; } catch (DmlException e) {
            // A word that isn't on a list, or a number too long for its field.
            if (e.getDmlType(0) == StatusCode.INVALID_OR_NULL_FOR_RESTRICTED_PICKLIST || e.getDmlType(0) == StatusCode.NUMBER_OUTSIDE_VALID_RANGE) throw WCF_DogHealth.no('bad_request');
            throw e;
        }
    }
    static Date aDay(Object raw) {
        Date d = raw instanceof String ? WCF_DogHealth.day((String) raw) : null, today = WCF_DogHealth.todayEt();
        if (d == null || d > today || d < today.addDays(-BACK_DAYS)) throw WCF_DogHealth.no('bad_request');
        return d;
    }
    static Decimal aNumber(Object raw) {
        if (raw == null) return null;
        if (!(raw instanceof Integer || raw instanceof Long || raw instanceof Double || raw instanceof Decimal)) throw WCF_DogHealth.no('bad_request');
        Decimal n = Decimal.valueOf(String.valueOf(raw));
        if (n < 0 || n > 10000000) throw WCF_DogHealth.no('bad_request');
        return n;
    }
    static String words(Object raw, Integer max) {
        if (raw == null) return null;
        if (!(raw instanceof String) || ((String) raw).length() > max) throw WCF_DogHealth.no('bad_request');
        return String.isBlank((String) raw) ? null : ((String) raw).trim();
    }
    static String write(Object raw) {
        if (!(raw instanceof Map<String, Object>)) throw WCF_DogHealth.no('bad_request');
        String s = JSON.serialize(raw);
        if (s.length() > JSON_MAX) throw WCF_DogHealth.no('bad_request');
        return s;
    }
    static Object read(String s) {
        if (String.isBlank(s)) return null;
        try { return JSON.deserializeUntyped(s); } catch (Exception e) { return null; }
    }
}
