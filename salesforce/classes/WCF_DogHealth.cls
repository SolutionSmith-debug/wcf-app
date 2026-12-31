/**
 * WCF_DogHealth: what the member side (WCF_MemberDogHealth), the staff side (WCF_AppDogs) and the dog's emergency record
 * share about a dog's health. No route of its own.
 *
 * Whoever calls it has already decided that this person may do this for this dog: it runs "without sharing" because heats
 * and uploads belong to the handler's side (Private).
 *
 * Heats: one WCF_Dog_Heat__c for each cycle, with the first day signs were seen. The dates around it and the estimate of the
 * next one are worked out in the app (src/lib/dog-health.ts), never stored.
 * DNA: one WCF_Dog_DNA__c for each dog, typed from its report by staff (WCF_AppDogs).
 * Shots: the "Vaccination record" uploads (WCF_Handler_Upload__c) are the only place they are kept.
 */
public without sharing class WCF_DogHealth {
    public class NoException extends Exception { public String code; }
    public static NoException no(String code) { NoException e = new NoException(code); e.code = code; return e; }

    /** Two marks closer than this are the same heat. */
    public static final Integer SAME_HEAT_DAYS = 42;
    /** How far back a heat can be entered: a dog's life. */
    static final Integer BACK_YEARS = 20;
    public static final Integer NOTE_MAX = 500;

    static Set<String> signs() {
        Set<String> out = new Set<String>();
        for (Schema.PicklistEntry e : WCF_Dog_Heat__c.Signs__c.getDescribe().getPicklistValues()) if (e.isActive()) out.add(e.getValue());
        return out;
    }

    /** Marks a heat. handlerId is null when staff add it, and then it counts as seen. */
    public static Id addHeat(Id dogId, Id handlerId, String dayRaw, Object signsRaw, String note) {
        WCF_Dog_Heat__c h = checked(dogId, null, dayRaw, signsRaw, note);
        h.Dog__c = dogId;
        h.Handler__c = handlerId;
        if (handlerId == null) mark(h);
        insert h;
        return h.Id;
    }

    /**
     * Puts one right: the day, the signs and the note, by the same rules. Staff look at it again, and Seen_On__c stays as the last
     * time they did, so their list can say it was changed. Saving it as it was changes nothing. The caller has checked whose it is.
     */
    public static void changeHeat(Id heatId, String dayRaw, Object signsRaw, String note) {
        WCF_Dog_Heat__c was = [SELECT Id, Dog__c, First_Signs_On__c, Signs__c, Note__c FROM WCF_Dog_Heat__c WHERE Id = :heatId];
        WCF_Dog_Heat__c h = checked(was.Dog__c, heatId, dayRaw, signsRaw, note);
        // == on text takes no notice of capitals, so a note changed only in its capitals read as "saved as it was" and was never saved.
        Boolean sameNote = h.Note__c == null ? was.Note__c == null : h.Note__c.equals(was.Note__c);
        if (h.First_Signs_On__c == was.First_Signs_On__c && new Set<String>(parts(h.Signs__c)) == new Set<String>(parts(was.Signs__c)) && sameNote) return;
        h.Id = heatId;
        h.Seen_By_Staff__c = false;
        update h;
    }

    /** What was sent, checked, on a record not saved yet. heatId: the heat being changed, which can't clash with itself. */
    static WCF_Dog_Heat__c checked(Id dogId, Id heatId, String dayRaw, Object signsRaw, String note) {
        Dog__c dog = [SELECT Id, Sex__c FROM Dog__c WHERE Id = :dogId FOR UPDATE];   // one mark at a time for one dog
        if (dog.Sex__c == 'Male') throw no('male_dog');
        Date d = day(dayRaw), today = todayEt();
        if (d == null || d > today || d < today.addYears(-BACK_YEARS)) throw no('bad_request');
        List<String> picked = new List<String>();
        if (signsRaw != null) {
            if (!(signsRaw instanceof List<Object>)) throw no('bad_request');
            Set<String> known = signs();
            for (Object o : (List<Object>) signsRaw) {
                if (!(o instanceof String) || !known.contains((String) o) || picked.contains((String) o)) throw no('bad_request');
                picked.add((String) o);
            }
        }
        String said = String.isBlank(note) ? null : note.trim();
        if (said != null && said.length() > NOTE_MAX) throw no('bad_request');
        Date after = d.addDays(-SAME_HEAT_DAYS), before = d.addDays(SAME_HEAT_DAYS);
        if (![SELECT Id FROM WCF_Dog_Heat__c WHERE Dog__c = :dogId AND Id != :heatId AND First_Signs_On__c > :after AND First_Signs_On__c < :before LIMIT 1].isEmpty()) throw no('already_marked');
        return new WCF_Dog_Heat__c(First_Signs_On__c = d, Signs__c = picked.isEmpty() ? null : String.join(picked, ';'), Note__c = said);
    }

    public static void seen(Id heatId) {
        WCF_Dog_Heat__c h = new WCF_Dog_Heat__c(Id = heatId);
        mark(h);
        update h;
    }
    static void mark(WCF_Dog_Heat__c h) {
        h.Seen_By_Staff__c = true;
        h.Seen_On__c = System.now();
        h.Seen_By__c = UserInfo.getUserId();
    }

    /** A mistake, taken back. The caller has checked whose it is. */
    public static void removeHeat(Id heatId) { delete new WCF_Dog_Heat__c(Id = heatId); }

    /**
     * A dog's shots, newest first: { name, givenOn, dueOn }, dates as yyyy-MM-dd or null. From the vaccination records this
     * handler sent for this dog. The newest record of each shot only. Never a lab result.
     */
    public static List<Map<String, Object>> shots(Id dogId, Id handlerId) {
        List<Map<String, Object>> out = new List<Map<String, Object>>();
        if (dogId == null || handlerId == null) return out;
        Set<String> had = new Set<String>();
        for (WCF_Handler_Upload__c u : [SELECT Taken_On__c, Due_On__c, Due_For__c FROM WCF_Handler_Upload__c
                WHERE Dog__c = :dogId AND Handler__c = :handlerId AND Kind__c = 'Dog document' AND Category__c = 'Vaccination record'
                ORDER BY Taken_On__c DESC NULLS LAST, CreatedDate DESC LIMIT 200]) {
            String name = String.isBlank(u.Due_For__c) ? 'Vaccination' : u.Due_For__c.trim();
            // A record that doesn't say which shot it is can't replace another one.
            if (String.isNotBlank(u.Due_For__c) && !had.add(name.toLowerCase())) continue;
            out.add(new Map<String, Object>{ 'name' => name, 'givenOn' => ymd(u.Taken_On__c), 'dueOn' => ymd(u.Due_On__c) });
        }
        return out;
    }

    // =========================== helpers both sides use ===========================
    public static Date day(String raw) {
        if (raw == null || !Pattern.matches('\\d{4}-\\d{2}-\\d{2}', raw)) return null;
        try {
            Date d = Date.valueOf(raw);
            return String.valueOf(d) == raw ? d : null;
        } catch (Exception e) { return null; }
    }
    public static Date todayEt() { return Date.valueOf(System.now().format('yyyy-MM-dd', 'America/New_York')); }
    public static String ymd(Date d) { return d == null ? null : String.valueOf(d); }
    /** Dog and litter birth dates are Date/Time fields: the day is the day in Florida. */
    public static String etDay(DateTime t) { return t == null ? null : t.format('yyyy-MM-dd', 'America/New_York'); }
    public static List<String> parts(String multi) { return String.isBlank(multi) ? new List<String>() : multi.split(';'); }
    public static Id idOf(Object raw, Schema.SObjectType type) {
        if (!(raw instanceof String) || !Pattern.matches('[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?', (String) raw)) return null;
        try {
            Id x = Id.valueOf((String) raw);
            return x.getSobjectType() == type ? x : null;
        } catch (Exception e) { return null; }
    }
    /** What was tested for, line by line. */
    public static List<Object> tests(List<WCF_Dog_Test__c> rows) { return WCF_Labs.views(rows); }

    // =========================== DNA ===========================
    // The report's lists are kept as lines of text, "name | value", in the report's own order. The same words and limits as
    // src/lib/dog-dna.ts. Nothing here says what a marker means.
    static final Set<String> MARKER_RESULTS = new Set<String>{ 'Clear', 'Carrier', 'Notable', 'At risk or affected', 'No result' };
    static final Set<String> PARENT_ANSWERS = new Set<String>{ 'Confirmed', 'Does not match', 'Not tested' };
    static final Integer BREEDS_MAX = 20, MARKERS_MAX = 100, DNA_TEXT_MAX = 80, REPORT_NUMBER_MAX = 40;

    /** One dog's report. forStaff: with its number, and what it says about the parents on record. */
    public static Map<String, Object> dna(WCF_Dog_DNA__c r, Boolean forStaff) {
        if (r == null) return null;
        List<Object> breeds = new List<Object>();
        for (List<String> p : pairs(r.Breeds__c)) breeds.add(new Map<String, Object>{ 'name' => p[0], 'percent' => Decimal.valueOf(p[1]) });
        Map<String, Object> m = new Map<String, Object>{ 'testedOn' => ymd(r.Tested_On__c), 'lab' => r.Lab__c, 'breeds' => breeds, 'markers' => markers(r), 'inbreeding' => r.Inbreeding__c };
        if (forStaff) m.putAll(new Map<String, Object>{ 'reportNumber' => r.Report_Number__c, 'father' => r.Father_Match__c, 'mother' => r.Mother_Match__c });
        return m;
    }
    public static List<Object> markers(WCF_Dog_DNA__c r) {
        List<Object> out = new List<Object>();
        for (List<String> p : pairs(r.Markers__c)) out.add(new Map<String, Object>{ 'name' => p[0], 'result' => p[1] });
        return out;
    }
    static List<List<String>> pairs(String lines) {
        List<List<String>> out = new List<List<String>>();
        if (lines != null) for (String l : lines.split('\n')) if (l.contains(' | ')) out.add(new List<String>{ l.substringBeforeLast(' | ').trim(), l.substringAfterLast(' | ').trim() });
        return out;
    }

    /** Keeps what a report says, in place of the one the dog had. The caller has checked who may. */
    public static void saveDna(Id dogId, Map<String, Object> b) {
        List<Dog__c> one = [SELECT Id FROM Dog__c WHERE Id = :dogId FOR UPDATE];
        List<WCF_Dog_DNA__c> had = [SELECT Id FROM WCF_Dog_DNA__c WHERE Dog__c = :dogId ORDER BY CreatedDate];
        WCF_Dog_DNA__c r = new WCF_Dog_DNA__c(Id = had.isEmpty() ? null : had[0].Id, Dog__c = dogId, Lab__c = brief(b.get('lab'), DNA_TEXT_MAX), Report_Number__c = brief(b.get('reportNumber'), REPORT_NUMBER_MAX),
            Tested_On__c = b.get('testedOn') == null ? null : day(b.get('testedOn') instanceof String ? (String) b.get('testedOn') : null), Father_Match__c = answer(b.get('father')), Mother_Match__c = answer(b.get('mother')),
            Breeds__c = lines(b.get('breeds'), BREEDS_MAX, true), Markers__c = lines(b.get('markers'), MARKERS_MAX, false), Inbreeding__c = b.get('inbreeding') == null ? null : percent(b.get('inbreeding')));
        if ((b.get('testedOn') != null && (r.Tested_On__c == null || r.Tested_On__c > todayEt())) || (r.Breeds__c == null && r.Markers__c == null)) throw no('bad_request');
        upsert r;
    }
    public static void removeDna(Id dogId) { delete [SELECT Id FROM WCF_Dog_DNA__c WHERE Dog__c = :dogId]; }

    static String brief(Object raw, Integer max) {
        if (raw == null) return null;
        if (!(raw instanceof String) || ((String) raw).trim().length() > max) throw no('bad_request');
        return String.isBlank((String) raw) ? null : ((String) raw).trim();
    }
    static String answer(Object raw) {
        if (!(raw instanceof String) || !PARENT_ANSWERS.contains((String) raw)) throw no('bad_request');
        return (String) raw;
    }
    static Decimal percent(Object raw) {
        Decimal n = WCF_Labs.num(raw);
        if (n == null || n < 0 || n > 100) throw no('bad_request');
        return n.setScale(2);
    }
    static String lines(Object raw, Integer max, Boolean breeds) {
        if (!(raw instanceof List<Object>) || ((List<Object>) raw).size() > max) throw no('bad_request');
        List<String> out = new List<String>();
        for (Object o : (List<Object>) raw) {
            Map<String, Object> m = o instanceof Map<String, Object> ? (Map<String, Object>) o : new Map<String, Object>();
            String name = brief(m.get('name'), DNA_TEXT_MAX);
            if (name == null || name.contains('|') || name.contains('\n')) throw no('bad_request');
            if (!breeds && !(m.get('result') instanceof String && MARKER_RESULTS.contains((String) m.get('result')))) throw no('bad_request');
            out.add(name + ' | ' + (breeds ? percent(m.get('percent')).toPlainString() : (String) m.get('result')));
        }
        return out.isEmpty() ? null : String.join(out, '\n');
    }
}
