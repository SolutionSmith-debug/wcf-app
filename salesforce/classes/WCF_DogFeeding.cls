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
 * WCF can look at the newest plan: the handler asks, and staff answer with Reviewed, Changes needed or On hold. A plan changed
 * after that isn't the one they looked at, so the answer goes, except a hold: that stays, on a new plan too, until WCF lifts it.
 * copy: which copy of which plan a page showed. A change names it, so nobody saves over what someone else changed since.
 * WCF_Feeding_Day__c: one for each day, with the target and the food's calories of the plan in force on it. It is logged whole, or
 * one feeding at a time (Entries__c): then the two amounts are their sums, and the day is open until someone says that's everything.
 */
public without sharing class WCF_DogFeeding {
    static final Integer PLANS_MAX = 24, DAYS_MAX = 130, BACK_DAYS = 120, JSON_MAX = 8000, STEPS_MAX = 40, ENTRIES_MAX = 24;
    public static final String REVIEWED = 'Reviewed', CHANGES = 'Changes needed', ON_HOLD = 'On hold';
    static final Map<String, SObjectField> NUMBERS = new Map<String, SObjectField>{
        'mainG' => WCF_Feeding_Day__c.Main_Food_Grams__c, 'extraKcal' => WCF_Feeding_Day__c.Extra_Calories__c, 'stool' => WCF_Feeding_Day__c.Stool__c,
        'activityMin' => WCF_Feeding_Day__c.Activity_Minutes__c, 'weightLb' => WCF_Feeding_Day__c.Weight_Lb__c, 'body' => WCF_Feeding_Day__c.Body_Condition__c };
    static final Map<String, SObjectField> PICKS = new Map<String, SObjectField>{
        'appetite' => WCF_Feeding_Day__c.Appetite__c, 'recovery' => WCF_Feeding_Day__c.Recovery__c, 'muscle' => WCF_Feeding_Day__c.Muscle__c };

    // =========================== reading ===========================
    /** staff: with who at WCF did each thing. A handler never gets that. */
    public static Map<String, Object> book(Id dogId, Id handlerId, Boolean staff) {
        List<Object> plans = new List<Object>(), days = new List<Object>();
        List<WCF_Feeding_Plan__c> ps = plansOf(dogId, handlerId);
        for (WCF_Feeding_Plan__c p : ps) plans.add(new Map<String, Object>{ 'startsOn' => WCF_DogHealth.ymd(p.Starts_On__c),
            'details' => read(p.Details__c), 'kcal' => p.Target_Calories__c, 'mainG' => p.Main_Food_Grams__c });
        for (WCF_Feeding_Day__c d : [SELECT Day__c, Main_Food_Grams__c, Extra_Calories__c, Target_Calories__c, Food_Calories_Kg__c, Water__c, Stool__c, Appetite__c, Activity_Minutes__c, Recovery__c, Weight_Lb__c,
                Body_Condition__c, Muscle__c, Note__c, Entries__c, Open__c FROM WCF_Feeding_Day__c WHERE Dog__c = :dogId AND Handler__c = :handlerId ORDER BY Day__c DESC, CreatedDate DESC LIMIT :DAYS_MAX]) {
            Map<String, Object> m = new Map<String, Object>{ 'day' => WCF_DogHealth.ymd(d.Day__c), 'targetKcal' => d.Target_Calories__c, 'foodKcalKg' => d.Food_Calories_Kg__c,
                'water' => d.Water__c == null ? null : (Object) (d.Water__c == 'Yes'), 'note' => d.Note__c,
                'entries' => entriesOf(d), 'open' => d.Open__c };
            for (String k : NUMBERS.keySet()) m.put(k, d.get(NUMBERS.get(k)));
            for (String k : PICKS.keySet()) m.put(k, d.get(PICKS.get(k)));
            days.add(m);
        }
        Map<String, Object> review;
        if (!ps.isEmpty()) {
            List<Object> steps = stepsOf(ps[0]);
            if (!staff) for (Object o : steps) ((Map<String, Object>) o).remove('by');
            review = new Map<String, Object>{ 'id' => ps[0].Id, 'state' => ps[0].Review__c, 'askedOn' => WCF_AppApi.iso(ps[0].Asked_On__c), 'steps' => steps };
        }
        return new Map<String, Object>{ 'plans' => plans, 'days' => days, 'supplies' => ps.isEmpty() ? null : read(ps[0].Supplies__c), 'copy' => ps.isEmpty() ? null : copyOf(ps[0]), 'review' => review };
    }
    /** The foods in WCF's library that the newest plan of a book names. */
    public static Set<String> foodsIn(Map<String, Object> book) {
        List<Object> plans = (List<Object>) book.get('plans');
        Object d = plans.isEmpty() ? null : ((Map<String, Object>) plans[0]).get('details');
        return WCF_DogFoods.named(d instanceof Map<String, Object> ? (Map<String, Object>) d : null);
    }
    static List<WCF_Feeding_Plan__c> plansOf(Id dogId, Id handlerId) {
        return [SELECT Id, Starts_On__c, Details__c, Supplies__c, Target_Calories__c, Main_Food_Grams__c, Food_Calories_Kg__c, Review__c, Asked_On__c, Revision__c, Steps__c FROM WCF_Feeding_Plan__c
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
    /** {copy, startsOn, details, kcal, mainG, foodKcalKg} */
    public static void savePlan(Id dogId, Id handlerId, Map<String, Object> b) {
        Date starts = aDay(b.get('startsOn'));
        hold(dogId);
        List<WCF_Feeding_Plan__c> had = plansOf(dogId, handlerId);
        sameCopy(had, b);
        WCF_Feeding_Plan__c p, newest = had.isEmpty() ? null : had[0];
        List<Map<String, Object>> before = new List<Map<String, Object>>();
        for (WCF_Feeding_Plan__c x : had) {
            if (x.Starts_On__c == starts && p == null) p = x;
            Object d = read(x.Details__c);
            if (d instanceof Map<String, Object>) before.add((Map<String, Object>) d);
        }
        String details = write(b.get('details'));
        WCF_DogFoods.check((Map<String, Object>) b.get('details'), before);
        Decimal kcal = aNumber(b.get('kcal')), mainG = aNumber(b.get('mainG'));
        if (p != null && details.equals(p.Details__c) && p.Target_Calories__c == kcal && p.Main_Food_Grams__c == mainG) return;
        if (p == null) {
            p = new WCF_Feeding_Plan__c(Dog__c = dogId, Handler__c = handlerId, Starts_On__c = starts, Supplies__c = newest?.Supplies__c);
            if (newest != null && newest.Starts_On__c < starts) {
                // A hold goes along to the next plan, with what WCF wrote. What was asked about the old one is over.
                if (newest.Review__c == ON_HOLD) {
                    p.Review__c = ON_HOLD;
                    for (Object o : stepsOf(newest)) if (String.valueOf(((Map<String, Object>) o).get('what')) == ON_HOLD) { p.Steps__c = JSON.serialize(new List<Object>{ o }); break; }
                }
                if (newest.Asked_On__c != null) store(new WCF_Feeding_Plan__c(Id = newest.Id, Asked_On__c = null));
            }
        } else {
            addStep(p, 'Changed', null, null, null, null);
            p.Asked_On__c = null;
            if (p.Review__c != ON_HOLD) p.Review__c = null;
        }
        p.Revision__c = (p.Revision__c == null ? 0 : p.Revision__c) + 1;
        p.Details__c = details;
        p.Target_Calories__c = kcal;
        p.Main_Food_Grams__c = mainG;
        p.Food_Calories_Kg__c = aNumber(b.get('foodKcalKg'));
        store(p);
        // Days already logged under this plan are held against it too.
        List<WCF_Feeding_Plan__c> now = plansOf(dogId, handlerId);
        List<WCF_Feeding_Day__c> days = [SELECT Id, Day__c FROM WCF_Feeding_Day__c WHERE Dog__c = :dogId AND Handler__c = :handlerId AND Day__c >= :starts LIMIT 500];
        for (WCF_Feeding_Day__c d : days) against(d, now);
        update days;
    }

    /** {copy}: the handler asks WCF to look at their plan. Asking twice is asking once. */
    public static void ask(Id dogId, Id handlerId, Map<String, Object> b) {
        WCF_Feeding_Plan__c p = theNewest(dogId, handlerId, b);
        if (p.Asked_On__c != null) return;
        p.Asked_On__c = System.now();
        addStep(p, 'Asked', null, null, null, null);
        store(p);
    }
    /**
     * {copy, decision, note, vet, vetOn, label}: what WCF says about the plan as it is now. Reviewed: which vet agreed and the day, and
     * that the label was looked at. The other two: words for the handler. Whoever calls it has checked that it isn't their own dog.
     */
    public static void review(Id dogId, Id handlerId, Map<String, Object> b, String who) {
        WCF_Feeding_Plan__c p = theNewest(dogId, handlerId, b);
        String decision = words(b.get('decision'), 40), note = words(b.get('note'), 500), vet = words(b.get('vet'), 300), vetOn = words(b.get('vetOn'), 10);
        if (decision == REVIEWED) {
            Date agreed = vetOn == null ? null : WCF_DogHealth.day(vetOn);
            if (vet == null || agreed == null || agreed > WCF_DogHealth.todayEt() || b.get('label') != true) throw WCF_DogHealth.no('bad_request');
            Object d = read(p.Details__c);
            Set<String> foods = WCF_DogFoods.named(d instanceof Map<String, Object> ? (Map<String, Object>) d : null);
            foods.retainAll(WCF_DogFoods.heldNow().keySet());
            if (p.Main_Food_Grams__c == null || !foods.isEmpty()) throw WCF_DogHealth.no('no_amount');
        } else if ((decision != CHANGES && decision != ON_HOLD) || note == null || vet != null || vetOn != null) throw WCF_DogHealth.no('bad_request');
        p.Review__c = decision;
        p.Asked_On__c = null;
        addStep(p, decision, who, note, vet, vetOn);
        store(p);
    }

    /** {day, entry}: one feeding more. The same key again, with the same words, is the same feeding. */
    public static void addEntry(Id dogId, Id handlerId, Map<String, Object> b) {
        Map<String, Object> e = anEntry(b.get('entry'));
        WCF_Feeding_Day__c d = theDay(dogId, handlerId, b, true);
        List<Object> all = entriesOf(d);
        if (all.isEmpty() && (d.Main_Food_Grams__c != null || d.Extra_Calories__c != null)) throw WCF_DogHealth.no('whole_day');
        for (Object o : all) if (keyOf(o) == (String) e.get('key')) {
            if (JSON.serialize(anEntry(o)).equals(JSON.serialize(e))) return;
            throw WCF_DogHealth.no('bad_request');
        }
        if (all.size() >= ENTRIES_MAX) throw WCF_DogHealth.no('day_full');
        if (all.isEmpty()) d.Open__c = true;
        Integer at = 0;
        while (at < all.size() && String.valueOf(((Map<String, Object>) all[at]).get('at')).compareTo((String) e.get('at')) <= 0) at++;
        if (at == all.size()) all.add(e); else all.add(at, e);
        putEntries(d, all);
        against(d, plansOf(dogId, handlerId));
        store(d);
    }
    /** {day, key} */
    public static void removeEntry(Id dogId, Id handlerId, Map<String, Object> b) {
        WCF_Feeding_Day__c d = theDay(dogId, handlerId, b, false);
        if (d == null) return;
        List<Object> left = new List<Object>();
        for (Object o : entriesOf(d)) if (keyOf(o) != String.valueOf(b.get('key'))) left.add(o);
        putEntries(d, left);
        if (left.isEmpty()) d.Open__c = false;
        if (left.isEmpty() && nothingIn(d)) delete d; else store(d);
    }
    /** {day, done}: that's everything they ate, or there is more to come after all. */
    public static void done(Id dogId, Id handlerId, Map<String, Object> b) {
        WCF_Feeding_Day__c d = theDay(dogId, handlerId, b, false);
        if (d == null || entriesOf(d).isEmpty() || !(b.get('done') instanceof Boolean)) throw WCF_DogHealth.no('bad_request');
        d.Open__c = !(Boolean) b.get('done');
        putEntries(d, entriesOf(d));
        store(d);
    }

    /** {day, mainG, extraKcal, water, stool, appetite, activityMin, recovery, weightLb, body, muscle, note}: the whole day each time. */
    public static void saveDay(Id dogId, Id handlerId, Map<String, Object> b) {
        WCF_Feeding_Day__c d = theDay(dogId, handlerId, b, true);
        // A day logged one feeding at a time keeps their sums.
        Boolean byEntry = !entriesOf(d).isEmpty();
        for (String k : NUMBERS.keySet()) if (!byEntry || (k != 'mainG' && k != 'extraKcal')) d.put(NUMBERS.get(k), aNumber(b.get(k)));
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
    static String copyOf(WCF_Feeding_Plan__c p) { return WCF_DogHealth.ymd(p.Starts_On__c) + '/' + (p.Revision__c == null ? 0 : p.Revision__c.intValue()); }
    /** A page from before plans had copies doesn't send one. */
    static void sameCopy(List<WCF_Feeding_Plan__c> had, Map<String, Object> b) {
        if (b.containsKey('copy') && String.valueOf(b.get('copy')) != (had.isEmpty() ? 'null' : copyOf(had[0]))) throw WCF_DogHealth.no('changed');
    }
    static WCF_Feeding_Plan__c theNewest(Id dogId, Id handlerId, Map<String, Object> b) {
        hold(dogId);
        List<WCF_Feeding_Plan__c> had = plansOf(dogId, handlerId);
        if (had.isEmpty()) throw WCF_DogHealth.no('no_plan');
        if (!b.containsKey('copy')) throw WCF_DogHealth.no('bad_request');
        sameCopy(had, b);
        return had[0];
    }
    static String keyOf(Object entry) { return String.valueOf(((Map<String, Object>) entry).get('key')); }
    /** Newest first. */
    static List<Object> stepsOf(WCF_Feeding_Plan__c p) { return listOf(p.Steps__c); }
    static List<Object> entriesOf(WCF_Feeding_Day__c d) { return listOf(d.Entries__c); }
    static List<Object> listOf(String s) {
        List<Object> out = new List<Object>();
        Object o = read(s);
        if (o instanceof List<Object>) for (Object x : (List<Object>) o) if (x instanceof Map<String, Object>) out.add(x);
        return out;
    }
    /** With the amounts the plan had at that moment. */
    static void addStep(WCF_Feeding_Plan__c p, String what, String who, String note, String vet, String vetOn) {
        List<Object> all = stepsOf(p);
        Map<String, Object> step = new Map<String, Object>{ 'what' => what, 'at' => WCF_AppApi.nowIso(), 'by' => who, 'note' => note, 'vet' => vet, 'vetOn' => vetOn, 'kcal' => p.Target_Calories__c, 'mainG' => p.Main_Food_Grams__c };
        if (all.isEmpty()) all.add(step); else all.add(0, step);
        while (all.size() > STEPS_MAX) all.remove(all.size() - 1);
        p.Steps__c = JSON.serialize(all);
    }
    /** That day's record, held for this save. add: a new one when there is none. */
    static WCF_Feeding_Day__c theDay(Id dogId, Id handlerId, Map<String, Object> b, Boolean add) {
        Date day = aDay(b.get('day'));
        hold(dogId);
        for (WCF_Feeding_Day__c d : [SELECT Id, Day__c, Main_Food_Grams__c, Extra_Calories__c, Water__c, Stool__c, Appetite__c, Activity_Minutes__c, Recovery__c, Weight_Lb__c, Body_Condition__c, Muscle__c, Note__c,
                Entries__c, Open__c FROM WCF_Feeding_Day__c WHERE Dog__c = :dogId AND Handler__c = :handlerId AND Day__c = :day ORDER BY CreatedDate LIMIT 1]) return d;
        return add ? new WCF_Feeding_Day__c(Dog__c = dogId, Handler__c = handlerId, Day__c = day, Open__c = false) : null;
    }
    static Boolean nothingIn(WCF_Feeding_Day__c d) {
        for (SObjectField f : NUMBERS.values()) if (d.get(f) != null) return false;
        for (SObjectField f : PICKS.values()) if (d.get(f) != null) return false;
        return d.Water__c == null && d.Note__c == null;
    }
    /** What one feeding may hold: main food by weight, or anything else by its calories. */
    static Map<String, Object> anEntry(Object raw) {
        if (!(raw instanceof Map<String, Object>)) throw WCF_DogHealth.no('bad_request');
        Map<String, Object> e = (Map<String, Object>) raw;
        String key = words(e.get('key'), 40), at = words(e.get('at'), 5), kind = words(e.get('kind'), 5);
        Decimal grams = aNumber(e.get('grams')), kcal = aNumber(e.get('kcal')), left = aNumber(e.get('left'));
        if (key == null || at == null || !Pattern.matches('([01]\\d|2[0-3]):[0-5]\\d', at) || (kind != 'main' && kind != 'extra')
            || (kind == 'main' ? grams == null || kcal != null : kcal == null || grams != null || left != null)) throw WCF_DogHealth.no('bad_request');
        return new Map<String, Object>{ 'key' => key, 'at' => at, 'kind' => kind, 'name' => words(e.get('name'), 120), 'grams' => grams, 'kcal' => kcal, 'left' => left };
    }
    /** The day's two amounts are its feedings added up. A kind nobody logged is a zero only once the day is done: before that it's blank. */
    static void putEntries(WCF_Feeding_Day__c d, List<Object> all) {
        Decimal grams, kcal;
        for (Object o : all) {
            Map<String, Object> e = anEntry(o);
            if (e.get('kind') == 'main') grams = (grams == null ? 0 : grams) + (Decimal) e.get('grams');
            else kcal = (kcal == null ? 0 : kcal) + (Decimal) e.get('kcal');
        }
        Boolean over = !all.isEmpty() && !d.Open__c;
        d.Main_Food_Grams__c = grams == null && over ? 0 : grams;
        d.Extra_Calories__c = kcal == null && over ? 0 : kcal;
        d.Entries__c = all.isEmpty() ? null : JSON.serialize(all);
    }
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
    public static void store(SObject s) {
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
    public static Decimal aNumber(Object raw) {
        if (raw == null) return null;
        if (!(raw instanceof Integer || raw instanceof Long || raw instanceof Double || raw instanceof Decimal)) throw WCF_DogHealth.no('bad_request');
        Decimal n = Decimal.valueOf(String.valueOf(raw));
        if (n < 0 || n > 10000000) throw WCF_DogHealth.no('bad_request');
        return n;
    }
    public static String words(Object raw, Integer max) {
        if (raw == null) return null;
        if (!(raw instanceof String) || ((String) raw).length() > max) throw WCF_DogHealth.no('bad_request');
        return String.isBlank((String) raw) ? null : ((String) raw).trim();
    }
    public static String write(Object raw) {
        if (!(raw instanceof Map<String, Object>)) throw WCF_DogHealth.no('bad_request');
        String s = JSON.serialize(raw);
        if (s.length() > JSON_MAX) throw WCF_DogHealth.no('bad_request');
        return s;
    }
    public static Object read(String s) {
        if (String.isBlank(s)) return null;
        try { return JSON.deserializeUntyped(s); } catch (Exception e) { return null; }
    }
}
