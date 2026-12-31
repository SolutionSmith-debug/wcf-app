/**
 * Offered seats for Resiliency cohorts (A.J. Longo's Dec 21 2026 review, Q2; Seth: build it in the sandbox, Dec 21 2026).
 *
 * Seat Assignment on the cohort (Cohort__c.Seat_Assignment__c) decides how a cohort fills:
 *   blank or "Closed"  nothing happens on its own. WCF_Cohort_Assignment no longer auto-enrolls anyone into it,
 *                      and "Closed" also refuses direct enrollments (placeholder cohorts).
 *   "Offer seats"      seats are OFFERED, longest verified wait first, up to Capacity (15 when blank). Enrolled people
 *                      and open offers both hold a seat. Staff confirm the class time with each person, then mark the
 *                      offer Accepted (this enrolls them, which sends the usual welcome) or Declined / No Response
 *                      (the seat is offered to the next person waiting; they stay in the queue for the next cohort).
 *   "Automatic"        the old first-come placement by the WCF_Cohort_Assignment flow.
 *
 * The queue: Contacts at Interest Status "Awaiting Cohort" with an email, not Do Not Contact, not removed, not already in
 * a cohort that is still running and without an open offer, ordered by Cohort_Wait_Since__c (their intake date; stamped
 * by stampWaitSince) and then by when the record was created.
 *
 * The dates people pick (Dec 23 2026, Seth and A.J.): someone who said when they can start a class (Contact.Class_Start_From__c
 * and Class_Start_To__c) is passed over by the automatic offers for a class that starts outside those dates, and keeps their
 * place for the next one. No dates, dates that have passed, or a class with no start date yet: they fit. Staff can still
 * offer them a seat by hand, with a reason.
 *
 * Duplicate checks: one open offer per person at a time, one offer per person per cohort (Offer_Key__c is unique),
 * nobody already Enrolled/Active in a cohort that is not Completed. A seat offered by hand to someone who is not next
 * in line needs an Exception Reason.
 */
public without sharing class WCF_CohortSeats {
    public static final String MODE_OFFER = 'Offer seats';
    public static final String MODE_CLOSED = 'Closed';
    public static final String MODE_AUTO = 'Automatic';
    public static final Integer DEFAULT_CAPACITY = 15;
    public static final String AWAITING = 'Awaiting Cohort';
    public static final String OFFERED = 'Offered';
    public static final String ACCEPTED = 'Accepted';
    public static final Set<String> SEATED = new Set<String>{ 'Enrolled', 'Active' };
    public static final Set<String> RELEASED = new Set<String>{ 'Declined', 'No Response', 'Withdrawn' };
    public static final Set<String> GUARDED = new Set<String>{ MODE_CLOSED, MODE_OFFER };

    /** True while this class makes offers (they are in queue order, so no exception reason is needed). */
    @TestVisible static Boolean systemOffer = false;
    /** True while an accepted offer creates its enrollment (the seat is already held by the offer). */
    @TestVisible static Boolean fromOffer = false;
    /** True while staff put people in a class without asking them first: the offer then says nobody confirmed the day and time. */
    @TestVisible static Boolean placing = false;
    /** True while a swap is under way, so the seat just freed goes to the person staff named and not to the next in line. */
    public static Boolean pauseRefill = false;
    /** People who left a class are marked so with a closed offer, and Offer_Key__c is full at 40 characters. */
    static final Integer KEY_MAX = 40;
    private static Set<Id> handledAccepts = new Set<Id>();

    // ------------------------------------------------------------------ queue and seats

    public static Integer capacity(Cohort__c c) {
        return c.Capacity__c == null ? DEFAULT_CAPACITY : c.Capacity__c.intValue();
    }

    /** Seats held per cohort: Enrolled/Active enrollments plus open offers (minus the offers named in skipOffers). */
    public static Map<Id, Integer> seatsHeld(Set<Id> cohortIds, Set<Id> skipOffers) {
        Map<Id, Integer> out = new Map<Id, Integer>();
        for (Id cid : cohortIds) out.put(cid, 0);
        for (AggregateResult ar : [SELECT Cohort__c c, COUNT(Id) n FROM Program_Enrollment__c
                                   WHERE Cohort__c IN :cohortIds AND Status__c IN :SEATED GROUP BY Cohort__c])
            out.put((Id) ar.get('c'), (Integer) ar.get('n'));
        Set<Id> skip = skipOffers == null ? new Set<Id>() : skipOffers;
        for (AggregateResult ar : [SELECT Cohort__c c, COUNT(Id) n FROM WCF_Seat_Offer__c
                                   WHERE Cohort__c IN :cohortIds AND Status__c = :OFFERED AND Id NOT IN :skip GROUP BY Cohort__c])
            out.put((Id) ar.get('c'), out.get((Id) ar.get('c')) + (Integer) ar.get('n'));
        return out;
    }

    /** Contacts that cannot take a seat right now: already in a running cohort, holding an open offer, or removed. */
    public static Set<Id> notAvailable(Set<Id> contactIds, Set<Id> skipOffers) {
        Set<Id> out = new Set<Id>();
        if (contactIds.isEmpty()) return out;
        Set<Id> skip = skipOffers == null ? new Set<Id>() : skipOffers;
        for (Program_Enrollment__c pe : [SELECT Contact__c FROM Program_Enrollment__c WHERE Contact__c IN :contactIds
                                         AND Status__c IN :SEATED AND Cohort__r.Status__c != 'Completed'])
            out.add(pe.Contact__c);
        for (WCF_Seat_Offer__c o : [SELECT Contact__c FROM WCF_Seat_Offer__c WHERE Contact__c IN :contactIds
                                    AND Status__c = :OFFERED AND Id NOT IN :skip])
            out.add(o.Contact__c);
        for (WCF_Program_Removal__c rm : [SELECT Contact__c FROM WCF_Program_Removal__c WHERE Contact__c IN :contactIds AND Is_Active__c = true])
            out.add(rm.Contact__c);
        return out;
    }

    /** Does a class starting on this day suit someone who picked these dates? */
    public static Boolean fits(Date start, Date earliest, Date latest) {
        if (start == null || (latest != null && latest < WCF_AppApi.todayEt())) return true;
        return (earliest == null || start >= earliest) && (latest == null || start <= latest);
    }
    /** The day a class starts: its first session, or the start date while the sessions aren't set. */
    public static Date startOf(Cohort__c c) { return c.Session_1_Date__c != null ? c.Session_1_Date__c : c.Start_Date__c; }

    /** Everyone waiting for a class, longest wait first. */
    public static List<Contact> waitingList() {
        return [SELECT Id, Name, FirstName, Email, Cohort_Wait_Since__c, Class_Start_From__c, Class_Start_To__c, CreatedDate FROM Contact
                WHERE Interest_Status__c = :AWAITING AND Email != null
                  AND npsp__Do_Not_Contact__c = false AND npsp__Deceased__c = false
                ORDER BY Cohort_Wait_Since__c ASC NULLS LAST, CreatedDate ASC, Id ASC LIMIT 2000];
    }

    /** Waiting, but with no email address: the welcome and the Zoom link have nowhere to go, so they are in no list until staff add one. */
    public static Integer waitingWithoutEmail() {
        return [SELECT COUNT() FROM Contact WHERE Interest_Status__c = :AWAITING AND Email = null AND npsp__Do_Not_Contact__c = false AND npsp__Deceased__c = false];
    }

    /** The waiting queue for one cohort, longest verified wait first (people who already had an offer for it, or can't start then, are left out). */
    public static List<Contact> queueFor(Id cohortId) {
        List<Cohort__c> cs = [SELECT Start_Date__c, Session_1_Date__c FROM Cohort__c WHERE Id = :cohortId];
        Date start = cs.isEmpty() ? null : startOf(cs[0]);
        List<Contact> waiting = waitingList();
        Set<Id> ids = new Set<Id>();
        for (Contact c : waiting) ids.add(c.Id);
        Set<Id> skip = notAvailable(ids, null);
        for (WCF_Seat_Offer__c o : [SELECT Contact__c FROM WCF_Seat_Offer__c WHERE Cohort__c = :cohortId AND Contact__c IN :ids])
            skip.add(o.Contact__c);
        List<Contact> out = new List<Contact>();
        for (Contact c : waiting) if (!skip.contains(c.Id) && fits(start, c.Class_Start_From__c, c.Class_Start_To__c)) out.add(c);
        return out;
    }

    // ------------------------------------------------------------------ putting everyone in at once

    /**
     * Who "Put everyone in the class" is about (Seth, Dec 31 2026): whoever holds a place and hasn't answered, then the
     * people waiting whose dates fit, longest wait first, while there are seats.
     */
    public static List<Contact> everyoneFor(Id cohortId) {
        Cohort__c c = [SELECT Id, Capacity__c FROM Cohort__c WHERE Id = :cohortId];
        Set<Id> held = new Set<Id>();
        for (WCF_Seat_Offer__c o : [SELECT Contact__c FROM WCF_Seat_Offer__c WHERE Cohort__c = :cohortId AND Status__c = :OFFERED]) held.add(o.Contact__c);
        List<Contact> out = new List<Contact>();
        for (Contact k : waitingList()) if (held.contains(k.Id)) out.add(k);
        Integer open = capacity(c) - seatsHeld(new Set<Id>{ cohortId }, null).get(cohortId);
        for (Contact k : queueFor(cohortId)) if (open > 0) { out.add(k); open--; }
        return out;
    }

    /**
     * Puts one of them in the class: an offer, accepted in the same step, with Class Time Confirmed left off because nobody
     * asked them. The welcome email, Zoom and Mailchimp follow as for any enrollment. Someone already in it stays, and
     * nothing is sent again. False: they are no longer one of the people this is about.
     */
    public static Boolean place(Id contactId, Id cohortId) {
        List<Cohort__c> locked = [SELECT Id FROM Cohort__c WHERE Id = :cohortId FOR UPDATE]; // the same press twice cannot enroll someone twice
        if ([SELECT COUNT() FROM Program_Enrollment__c WHERE Contact__c = :contactId AND Cohort__c = :cohortId AND Status__c IN :SEATED] > 0) return true;
        if (locked.isEmpty() || !new Map<Id, Contact>(everyoneFor(cohortId)).containsKey(contactId)) return false;
        List<WCF_Seat_Offer__c> held = [SELECT Id FROM WCF_Seat_Offer__c WHERE Contact__c = :contactId AND Cohort__c = :cohortId AND Status__c = :OFFERED LIMIT 1];
        WCF_Seat_Offer__c o = held.isEmpty() ? new WCF_Seat_Offer__c(Contact__c = contactId, Cohort__c = cohortId, Status__c = OFFERED) : held[0];
        if (held.isEmpty()) {
            systemOffer = true;
            try { insert o; } finally { systemOffer = false; }
        }
        placing = true;
        try { update new WCF_Seat_Offer__c(Id = o.Id, Status__c = ACCEPTED); } finally { placing = false; }
        return true;
    }

    // ------------------------------------------------------------------ making offers

    /** Offers every open seat in each cohort that is Planned and set to "Offer seats". Returns how many offers were made. */
    public static Integer fill(Set<Id> cohortIds) {
        if (pauseRefill || cohortIds == null || cohortIds.isEmpty()) return 0;
        List<Cohort__c> cohorts = [SELECT Id, Name, Capacity__c, Status__c, Seat_Assignment__c, Cohort_Type__c FROM Cohort__c
                                   WHERE Id IN :cohortIds AND Seat_Assignment__c = :MODE_OFFER AND Status__c = 'Planned'
                                   ORDER BY Start_Date__c ASC NULLS LAST];
        if (cohorts.isEmpty()) return 0;
        Set<Id> ids = new Map<Id, Cohort__c>(cohorts).keySet();
        List<Cohort__c> locked = [SELECT Id FROM Cohort__c WHERE Id IN :ids FOR UPDATE]; // two fills at once cannot both take the last seat
        Map<Id, Integer> held = seatsHeld(ids, null);
        List<WCF_Seat_Offer__c> offers = new List<WCF_Seat_Offer__c>();
        Set<Id> offeredNow = new Set<Id>();
        for (Cohort__c c : cohorts) {
            if (c.Cohort_Type__c == 'Corporate') continue; // corporate groups are filled by hand
            Integer open = capacity(c) - held.get(c.Id);
            if (open <= 0) continue;
            List<Contact> queue = queueFor(c.Id);
            Integer position = 0;
            for (Contact k : queue) {
                position++;
                if (open <= 0) break;
                if (offeredNow.contains(k.Id)) continue; // one open offer per person, even across cohorts in one run
                offers.add(new WCF_Seat_Offer__c(Contact__c = k.Id, Cohort__c = c.Id, Status__c = OFFERED,
                    Wait_Since__c = k.Cohort_Wait_Since__c, Queue_Position__c = position, Offered_On__c = System.now()));
                offeredNow.add(k.Id);
                open--;
            }
        }
        if (offers.isEmpty()) return 0;
        systemOffer = true;
        try { insert offers; } finally { systemOffer = false; }
        return offers.size();
    }

    /** Every class still filling. Called after someone goes back to waiting. */
    public static Integer fillAll() {
        return fill(new Map<Id, Cohort__c>([SELECT Id FROM Cohort__c WHERE Seat_Assignment__c = :MODE_OFFER AND Status__c = 'Planned' LIMIT 50]).keySet());
    }

    /**
     * People who just left these classes are marked with a closed offer where they have none, so the automatic offers
     * don't hand the same seat straight back to them.
     */
    public static void markLeft(List<Program_Enrollment__c> left) {
        Set<String> keys = new Set<String>();
        for (Program_Enrollment__c pe : left) keys.add(keyOf(pe.Contact__c, pe.Cohort__c));
        for (WCF_Seat_Offer__c o : [SELECT Offer_Key__c FROM WCF_Seat_Offer__c WHERE Offer_Key__c IN :keys]) keys.remove(o.Offer_Key__c);
        List<WCF_Seat_Offer__c> rows = new List<WCF_Seat_Offer__c>();
        for (Program_Enrollment__c pe : left)
            if (keys.remove(keyOf(pe.Contact__c, pe.Cohort__c)))
                rows.add(new WCF_Seat_Offer__c(Contact__c = pe.Contact__c, Cohort__c = pe.Cohort__c, Status__c = 'Withdrawn', Answered_On__c = System.now(), Enrollment__c = pe.Id));
        if (rows.isEmpty()) return;
        systemOffer = true;
        try { insert rows; } finally { systemOffer = false; }
    }

    /** Lets staff offer a class again to someone whose earlier offer for it is closed: that offer gives up its key. */
    public static void freeKey(Id contactId, Id cohortId) {
        String key = keyOf(contactId, cohortId);
        List<WCF_Seat_Offer__c> past = [SELECT Id, Offer_Key__c, Status__c FROM WCF_Seat_Offer__c WHERE Contact__c = :contactId AND Cohort__c = :cohortId LIMIT 100];
        for (WCF_Seat_Offer__c o : past) {
            if (o.Offer_Key__c == null || !o.Offer_Key__c.equalsIgnoreCase(key) || o.Status__c == OFFERED) continue;
            update new WCF_Seat_Offer__c(Id = o.Id, Offer_Key__c = (key + '#' + past.size()).left(KEY_MAX));
        }
    }

    /**
     * After two records of one person became one, or were taken apart again, each of their offers gets the key of whoever it is
     * with now. A key is held once for each person and class: an open offer comes first, and a closed one steps aside.
     */
    public static void rekey(Set<Id> people) {
        Map<String, List<WCF_Seat_Offer__c>> byKey = new Map<String, List<WCF_Seat_Offer__c>>();
        for (WCF_Seat_Offer__c o : [SELECT Id, Contact__c, Cohort__c, Status__c, Offer_Key__c FROM WCF_Seat_Offer__c
                WHERE Contact__c IN :people AND Cohort__c != null ORDER BY Offered_On__c DESC NULLS LAST, Id DESC LIMIT 1000]) {
            String key = keyOf(o.Contact__c, o.Cohort__c);
            if (!byKey.containsKey(key)) byKey.put(key, new List<WCF_Seat_Offer__c>());
            byKey.get(key).add(o);
        }
        List<WCF_Seat_Offer__c> aside = new List<WCF_Seat_Offer__c>(), holds = new List<WCF_Seat_Offer__c>();
        for (String key : byKey.keySet()) {
            WCF_Seat_Offer__c holder;
            for (WCF_Seat_Offer__c o : byKey.get(key)) if (o.Status__c == OFFERED) { holder = o; break; }
            // One staff set aside (freeKey) stays aside, so the class can still be offered again.
            if (holder == null) for (WCF_Seat_Offer__c o : byKey.get(key)) if (o.Offer_Key__c != null && !o.Offer_Key__c.contains('#')) { holder = o; break; }
            Set<String> used = new Set<String>();
            for (WCF_Seat_Offer__c o : byKey.get(key)) if (o.Offer_Key__c != null) used.add(o.Offer_Key__c.toLowerCase());
            Integer n = 1;
            for (WCF_Seat_Offer__c o : byKey.get(key)) {
                if (holder != null && o.Id == holder.Id) {
                    if (o.Offer_Key__c == null || !o.Offer_Key__c.equalsIgnoreCase(key)) holds.add(new WCF_Seat_Offer__c(Id = o.Id, Offer_Key__c = key));
                } else if (o.Offer_Key__c == null || !o.Offer_Key__c.toLowerCase().startsWith(key.toLowerCase() + '#')) {
                    while (used.contains((key + '#' + n).toLowerCase())) n++;
                    used.add((key + '#' + n).toLowerCase());
                    aside.add(new WCF_Seat_Offer__c(Id = o.Id, Offer_Key__c = (key + '#' + n).left(KEY_MAX)));
                }
            }
        }
        // Apart, because a key has to be let go before another offer can take it.
        if (!aside.isEmpty()) update aside;
        if (!holds.isEmpty()) update holds;
    }
    static String keyOf(Id contactId, Id cohortId) { return String.valueOf(contactId) + ':' + String.valueOf(cohortId); }

    /** Invocable for a staff button or a flow: make offers for the open seats in the given cohorts. */
    @InvocableMethod(label='Offer open cohort seats' description='Offers each open seat to the next person waiting, longest wait first.')
    public static List<Integer> offerOpenSeats(List<Id> cohortIds) {
        Integer n = fill(new Set<Id>(cohortIds));
        List<Integer> out = new List<Integer>();
        for (Id i : cohortIds) out.add(n);
        return out;
    }

    // ------------------------------------------------------------------ WCF_Seat_Offer__c trigger

    public static void beforeInsert(List<WCF_Seat_Offer__c> rows) {
        Set<Id> cohortIds = new Set<Id>(), contactIds = new Set<Id>();
        for (WCF_Seat_Offer__c o : rows) {
            if (o.Status__c == null) o.Status__c = OFFERED;
            if (o.Cohort__c != null) cohortIds.add(o.Cohort__c);
            if (o.Contact__c != null) contactIds.add(o.Contact__c);
            if (o.Contact__c != null && o.Cohort__c != null) o.Offer_Key__c = keyOf(o.Contact__c, o.Cohort__c);
            if (o.Status__c == OFFERED && o.Offered_On__c == null) o.Offered_On__c = System.now();
        }
        Map<Id, Contact> contacts = new Map<Id, Contact>([SELECT Id, Interest_Status__c, Cohort_Wait_Since__c FROM Contact WHERE Id IN :contactIds]);
        for (WCF_Seat_Offer__c o : rows) {
            Contact k = contacts.get(o.Contact__c);
            if (k != null && o.Wait_Since__c == null) o.Wait_Since__c = k.Cohort_Wait_Since__c;
        }
        if (systemOffer) return;

        // Offers made by hand: same rules as the automatic ones, plus an exception reason when someone waited longer.
        Map<Id, Cohort__c> cohorts = new Map<Id, Cohort__c>([SELECT Id, Capacity__c, Status__c, Seat_Assignment__c FROM Cohort__c WHERE Id IN :cohortIds]);
        Map<Id, Integer> held = seatsHeld(cohortIds, null);
        Set<Id> busy = notAvailable(contactIds, null);
        Set<String> existingKeys = new Set<String>();
        for (WCF_Seat_Offer__c x : [SELECT Offer_Key__c FROM WCF_Seat_Offer__c WHERE Contact__c IN :contactIds AND Cohort__c IN :cohortIds])
            existingKeys.add(x.Offer_Key__c);
        Map<Id, List<Contact>> queues = new Map<Id, List<Contact>>();
        Set<Id> inBatch = new Set<Id>();
        for (WCF_Seat_Offer__c o : rows) {
            Cohort__c c = cohorts.get(o.Cohort__c);
            Contact k = contacts.get(o.Contact__c);
            if (c == null || k == null) { o.addError('Choose both a person and a cohort.'); continue; }
            if (o.Status__c != OFFERED) { o.addError('A new seat offer starts as Offered.'); continue; }
            if (c.Seat_Assignment__c != MODE_OFFER || c.Status__c != 'Planned') {
                o.addError('This cohort is not taking seat offers. Set its Seat Assignment to "Offer seats" first (it must still be Planned).');
                continue;
            }
            if (existingKeys.contains(o.Offer_Key__c)) { o.addError('This person already has an offer for this cohort.'); continue; }
            if (k.Interest_Status__c != AWAITING) { o.addError('Only people at Interest Status "Awaiting Cohort" can be offered a seat.'); continue; }
            if (busy.contains(k.Id) || inBatch.contains(k.Id)) {
                o.addError('This person is already in a running cohort, has another open seat offer, or has been removed from the program.');
                continue;
            }
            if (held.get(c.Id) >= capacity(c)) {
                o.addError('This cohort is full (' + capacity(c) + ' seats, counting open offers). Raise its Capacity to make an exception.');
                continue;
            }
            if (!queues.containsKey(c.Id)) queues.put(c.Id, queueFor(c.Id));
            List<Contact> queue = queues.get(c.Id);
            Integer position = 0;
            for (Integer i = 0; i < queue.size(); i++) if (queue[i].Id == k.Id) { position = i + 1; break; }
            if (position > 0) o.Queue_Position__c = position;
            Boolean someoneFirst = position != 1 && !queue.isEmpty() && queue[0].Id != k.Id;
            if (someoneFirst && String.isBlank(o.Exception_Reason__c))
                o.addError('Someone has waited longer for a seat. Add an Exception Reason to offer this seat out of turn.');
            held.put(c.Id, held.get(c.Id) + 1);
            inBatch.add(k.Id);
        }
    }

    public static void beforeUpdate(List<WCF_Seat_Offer__c> rows, Map<Id, WCF_Seat_Offer__c> old) {
        Set<Id> accepting = new Set<Id>(), acceptingContacts = new Set<Id>();
        for (WCF_Seat_Offer__c o : rows) {
            WCF_Seat_Offer__c was = old.get(o.Id);
            if (WCF_PersonMerge.moving) continue; // two records of one person becoming one, or an undo
            if (o.Contact__c != was.Contact__c || o.Cohort__c != was.Cohort__c) {
                o.addError('An offer cannot be moved to another person or cohort. Mark it Withdrawn and make a new one.');
                continue;
            }
            if (o.Status__c == was.Status__c) continue;
            if (was.Status__c != OFFERED) {
                o.addError(was.Status__c == ACCEPTED
                    ? 'This offer was accepted. To take the person out of the cohort, withdraw their enrollment instead.'
                    : 'This offer is closed. Make a new offer if the seat is still open.');
                continue;
            }
            o.Answered_On__c = System.now();
            if (o.Status__c == ACCEPTED) {
                if (!o.Class_Time_Confirmed__c && !placing) {
                    o.addError('Confirm the class day and time with them first, then tick Class Time Confirmed.');
                    continue;
                }
                accepting.add(o.Id);
                acceptingContacts.add(o.Contact__c);
            }
        }
        if (accepting.isEmpty()) return;
        Set<Id> busy = new Set<Id>();
        for (Program_Enrollment__c pe : [SELECT Contact__c FROM Program_Enrollment__c WHERE Contact__c IN :acceptingContacts
                                         AND Status__c IN :SEATED AND Cohort__r.Status__c != 'Completed'])
            busy.add(pe.Contact__c);
        Set<Id> acceptingCohorts = new Set<Id>();
        for (WCF_Seat_Offer__c o : rows) if (accepting.contains(o.Id)) acceptingCohorts.add(o.Cohort__c);
        Set<Id> statusOk = new Map<Id, Cohort__c>([SELECT Id FROM Cohort__c WHERE Id IN :acceptingCohorts AND Status__c IN ('Planned', 'Active')]).keySet();
        for (WCF_Seat_Offer__c o : rows) {
            if (!accepting.contains(o.Id)) continue;
            if (busy.contains(o.Contact__c)) o.addError('This person is already enrolled in a cohort that is still running.');
            else if (!statusOk.contains(o.Cohort__c)) o.addError('This cohort has finished, so the offer cannot be accepted.');
        }
    }

    public static void afterUpdate(List<WCF_Seat_Offer__c> rows, Map<Id, WCF_Seat_Offer__c> old) {
        List<WCF_Seat_Offer__c> taken = new List<WCF_Seat_Offer__c>();
        Set<Id> refill = new Set<Id>();
        for (WCF_Seat_Offer__c o : rows) {
            WCF_Seat_Offer__c was = old.get(o.Id);
            if (o.Status__c == was.Status__c) continue;
            if (o.Status__c == ACCEPTED && !handledAccepts.contains(o.Id)) { taken.add(o); handledAccepts.add(o.Id); }
            else if (RELEASED.contains(o.Status__c)) refill.add(o.Cohort__c);
        }
        if (!taken.isEmpty()) enroll(taken);
        if (!refill.isEmpty()) fill(refill);
    }

    /** Accepted offers become enrollments. The welcome email, Zoom and Mailchimp steps then run as for any enrollment. */
    static void enroll(List<WCF_Seat_Offer__c> taken) {
        List<Program_Enrollment__c> pes = new List<Program_Enrollment__c>();
        for (WCF_Seat_Offer__c o : taken) pes.add(new Program_Enrollment__c(Contact__c = o.Contact__c, Cohort__c = o.Cohort__c, Status__c = 'Enrolled'));
        fromOffer = true;
        try { insert pes; } finally { fromOffer = false; }
        List<WCF_Seat_Offer__c> links = new List<WCF_Seat_Offer__c>();
        List<Contact> cons = new List<Contact>();
        for (Integer i = 0; i < taken.size(); i++) {
            links.add(new WCF_Seat_Offer__c(Id = taken[i].Id, Enrollment__c = pes[i].Id));
            cons.add(new Contact(Id = taken[i].Contact__c, Interest_Status__c = 'Enrolled'));
        }
        update links;
        update cons;
    }

    // ------------------------------------------------------------------ Cohort__c trigger

    public static void afterCohortSave(List<Cohort__c> rows, Map<Id, Cohort__c> old) {
        Set<Id> toFill = new Set<Id>(), closing = new Set<Id>();
        for (Cohort__c c : rows) {
            Cohort__c was = old == null ? null : old.get(c.Id);
            if (c.Seat_Assignment__c == MODE_OFFER && c.Status__c == 'Planned'
                && (was == null || was.Seat_Assignment__c != c.Seat_Assignment__c || was.Capacity__c != c.Capacity__c || was.Status__c != c.Status__c))
                toFill.add(c.Id);
            if (was != null && was.Status__c == 'Planned' && c.Status__c != 'Planned') closing.add(c.Id);
        }
        if (!closing.isEmpty()) {
            List<WCF_Seat_Offer__c> open = [SELECT Id FROM WCF_Seat_Offer__c WHERE Cohort__c IN :closing AND Status__c = :OFFERED];
            for (WCF_Seat_Offer__c o : open) o.Status__c = 'Withdrawn';
            if (!open.isEmpty()) update open; // refill skips cohorts that are no longer Planned
        }
        if (!toFill.isEmpty()) fill(toFill);
    }

    // ------------------------------------------------------------------ Program_Enrollment__c guard

    /** Placeholder (Closed) cohorts take no enrollments; "Offer seats" cohorts only take them through an accepted offer. */
    public static void guardEnrollments(List<Program_Enrollment__c> rows) {
        if (fromOffer) return;
        Set<Id> cohortIds = new Set<Id>();
        for (Program_Enrollment__c pe : rows) if (pe.Cohort__c != null && SEATED.contains(pe.Status__c)) cohortIds.add(pe.Cohort__c);
        if (cohortIds.isEmpty()) return;
        Map<Id, Cohort__c> cohorts = new Map<Id, Cohort__c>([SELECT Id, Seat_Assignment__c FROM Cohort__c
                                                             WHERE Id IN :cohortIds AND Seat_Assignment__c IN :GUARDED]);
        for (Program_Enrollment__c pe : rows) {
            Cohort__c c = cohorts.get(pe.Cohort__c);
            if (c == null || !SEATED.contains(pe.Status__c)) continue;
            if (c.Seat_Assignment__c == MODE_CLOSED)
                pe.addError('This cohort is not taking enrollments yet (its Seat Assignment is Closed).');
            else
                pe.addError('This cohort fills through seat offers. Make a Seat Offer for this person (add an Exception Reason if '
                    + 'someone has waited longer) and mark it Accepted once they confirm the class time.');
        }
    }

    // ------------------------------------------------------------------ Contact: when the wait started

    /**
     * Before insert/update on Contact: anyone at Awaiting Cohort without a wait date gets the date of their first Baseline
     * intake (the verified start of their wait), or today when there is none on file. A date already there is kept, so
     * someone moved back to the queue (for example after missing Week 1) keeps their place.
     */
    public static void stampWaitSince(List<Contact> rows, Map<Id, Contact> old) {
        List<Contact> need = new List<Contact>();
        for (Contact k : rows) if (k.Interest_Status__c == AWAITING && k.Cohort_Wait_Since__c == null) need.add(k);
        if (need.isEmpty()) return;
        Map<Id, Date> intake = intakeDates(need);
        for (Contact k : need) k.Cohort_Wait_Since__c = intake.containsKey(k.Id) ? intake.get(k.Id) : Date.today();
    }

    /** Earliest Baseline date per Contact (Administration Date, else the day the result was created). */
    public static Map<Id, Date> intakeDates(List<Contact> rows) {
        Set<Id> ids = new Set<Id>();
        for (Contact k : rows) if (k.Id != null) ids.add(k.Id);
        Map<Id, Date> out = new Map<Id, Date>();
        if (ids.isEmpty()) return out;
        for (Assessment_Result__c a : [SELECT Contact__c, Administration_Date__c, CreatedDate FROM Assessment_Result__c
                                       WHERE Contact__c IN :ids AND Assessment_Wave__c = 'Baseline']) {
            Date d = a.Administration_Date__c != null ? a.Administration_Date__c : a.CreatedDate.date();
            if (!out.containsKey(a.Contact__c) || d < out.get(a.Contact__c)) out.put(a.Contact__c, d);
        }
        return out;
    }

    /** One-time fill-in for people already waiting when this goes live. Returns how many were stamped. */
    public static Integer backfillWaitSince() {
        List<Contact> rows = [SELECT Id, Cohort_Wait_Since__c, Interest_Status__c FROM Contact
                              WHERE Interest_Status__c = :AWAITING AND Cohort_Wait_Since__c = null LIMIT 5000];
        Map<Id, Date> intake = intakeDates(rows);
        List<Contact> upd = new List<Contact>();
        for (Contact k : rows) if (intake.containsKey(k.Id)) upd.add(new Contact(Id = k.Id, Cohort_Wait_Since__c = intake.get(k.Id)));
        if (!upd.isEmpty()) update upd;
        return upd.size();
    }
}
