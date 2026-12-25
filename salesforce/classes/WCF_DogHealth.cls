/**
 * WCF_DogHealth: what the member side (WCF_MemberDogHealth), the staff side (WCF_AppDogs) and the dog's emergency record
 * share about a dog's health. No route of its own.
 *
 * Whoever calls it has already decided that this person may do this for this dog: it runs "without sharing" because heats
 * and uploads belong to the handler's side (Private).
 *
 * Heats: one WCF_Dog_Heat__c for each cycle, with the first day signs were seen. The dates around it and the estimate of the
 * next one are worked out in the app (src/lib/dog-health.ts), never stored.
 * Shots: the "Vaccination record" uploads (WCF_Handler_Upload__c) are the only place they are kept.
 */
public without sharing class WCF_DogHealth {
    public class NoException extends Exception { public String code; }
    static NoException no(String code) { NoException e = new NoException(code); e.code = code; return e; }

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
    public static List<Object> tests(List<WCF_Dog_Test__c> rows) {
        List<Object> out = new List<Object>();
        for (WCF_Dog_Test__c t : rows) out.add(new Map<String, Object>{ 'test' => t.Tested_For__c, 'result' => t.Result__c });
        return out;
    }
}
