@IsTest
private class WCF_CohortSeatsTest {

    static Cohort__c cohort(String name, Integer cap, String mode) {
        Date s = Date.today().addDays(30);
        Cohort__c c = new Cohort__c(Name = name, Status__c = 'Planned', Capacity__c = cap, Cohort_Type__c = 'Veteran',
            MailChimp_Segment_ID__c = 123456, MailChimp_Tag__c = name, Start_Date__c = s, Session_1_Date__c = s,
            Seat_Assignment__c = mode);
        insert c;
        return c;
    }

    /** n people waiting; person 0 has waited longest. */
    static List<Contact> waiting(Integer n, String tag, Integer firstWaitDaysAgo) {
        List<Contact> cs = new List<Contact>();
        for (Integer i = 0; i < n; i++)
            cs.add(new Contact(FirstName = 'Q' + i, LastName = 'ZZTEST Seat ' + tag,
                Email = 'zz.seat.' + tag.toLowerCase() + i + '@example.invalid', Interest_Status__c = 'Awaiting Cohort',
                Cohort_Wait_Since__c = Date.today().addDays(-firstWaitDaysAgo + i)));
        insert cs;
        return cs;
    }

    static Map<Id, WCF_Seat_Offer__c> offersByContact(Id cohortId) {
        Map<Id, WCF_Seat_Offer__c> out = new Map<Id, WCF_Seat_Offer__c>();
        for (WCF_Seat_Offer__c o : [SELECT Id, Contact__c, Status__c, Queue_Position__c, Wait_Since__c, Enrollment__c, Offer_Key__c
                                    FROM WCF_Seat_Offer__c WHERE Cohort__c = :cohortId])
            out.put(o.Contact__c, o);
        return out;
    }

    static String errorOf(SObject row, Boolean isInsert) {
        try {
            if (isInsert) insert row; else update row;
        } catch (DmlException e) { return e.getMessage(); }
        return null;
    }

    /** Offers of one person for one class: one holds the key, the rest step aside, and one that staff set aside stays so. */
    @IsTest
    static void eachOfferTakesTheKeyOfItsPerson() {
        Contact p = waiting(1, 'Key', 10)[0];
        Cohort__c a = cohort('ZZTEST Key A', 15, null), b = cohort('ZZTEST Key B', 15, null);
        WCF_CohortSeats.systemOffer = true;
        WCF_Seat_Offer__c first = new WCF_Seat_Offer__c(Contact__c = p.Id, Cohort__c = a.Id, Status__c = 'No Response');
        insert first;
        WCF_CohortSeats.freeKey(p.Id, a.Id);
        WCF_Seat_Offer__c again = new WCF_Seat_Offer__c(Contact__c = p.Id, Cohort__c = a.Id, Status__c = 'Offered'), other = new WCF_Seat_Offer__c(Contact__c = p.Id, Cohort__c = b.Id, Status__c = 'Declined');
        insert new List<WCF_Seat_Offer__c>{ again, other };
        WCF_CohortSeats.systemOffer = false;
        update new WCF_Seat_Offer__c(Id = again.Id, Offer_Key__c = 'someone:else');
        WCF_CohortSeats.freeKey(p.Id, b.Id);
        Test.startTest();
        WCF_CohortSeats.rekey(new Set<Id>{ p.Id });
        Test.stopTest();
        Map<Id, WCF_Seat_Offer__c> now = new Map<Id, WCF_Seat_Offer__c>([SELECT Offer_Key__c FROM WCF_Seat_Offer__c WHERE Contact__c = :p.Id]);
        System.assertEquals(p.Id + ':' + a.Id, now.get(again.Id).Offer_Key__c);
        System.assertEquals(p.Id + ':' + a.Id + '#1', now.get(first.Id).Offer_Key__c);
        System.assertEquals(p.Id + ':' + b.Id + '#1', now.get(other.Id).Offer_Key__c, 'closed and set aside: the class can be offered again');
    }

    @IsTest
    static void newCohortOffersNothingUntilSetToOfferSeats_thenLongestWaitFirstUpToCapacity() {
        List<Contact> people = waiting(17, 'Cap', 100);
        Cohort__c c = cohort('ZZTEST Seats Cap', 15, null);
        System.assertEquals(0, [SELECT COUNT() FROM WCF_Seat_Offer__c], 'a new cohort makes no offers');

        c.Seat_Assignment__c = WCF_CohortSeats.MODE_OFFER;
        update c;
        Map<Id, WCF_Seat_Offer__c> offers = offersByContact(c.Id);
        System.assertEquals(15, offers.size(), '15-seat cap');
        for (Integer i = 0; i < 15; i++) {
            WCF_Seat_Offer__c o = offers.get(people[i].Id);
            System.assertNotEquals(null, o, 'person ' + i + ' waited longer, so gets an offer');
            System.assertEquals(i + 1, o.Queue_Position__c.intValue());
            System.assertEquals(people[i].Cohort_Wait_Since__c, o.Wait_Since__c);
            System.assertEquals('Offered', o.Status__c);
            System.assertEquals(String.valueOf(people[i].Id) + ':' + String.valueOf(c.Id), o.Offer_Key__c);
        }
        System.assert(!offers.containsKey(people[15].Id) && !offers.containsKey(people[16].Id), 'the newest two stay on the waitlist');

        // Saving the cohort again offers nothing more: the seats are held by open offers.
        c.Name = 'ZZTEST Seats Cap 2';
        update c;
        System.assertEquals(15, [SELECT COUNT() FROM WCF_Seat_Offer__c WHERE Cohort__c = :c.Id]);
        // Raising capacity offers the next in line.
        c.Capacity__c = 16;
        update c;
        System.assert(offersByContact(c.Id).containsKey(people[15].Id));
        System.assertEquals(16, WCF_CohortSeats.seatsHeld(new Set<Id>{ c.Id }, null).get(c.Id));
    }

    @IsTest
    static void acceptEnrollsAfterTimeConfirmed_declineOffersTheNextPerson() {
        List<Contact> people = waiting(3, 'Acc', 50);
        Cohort__c c = cohort('ZZTEST Seats Accept', 2, WCF_CohortSeats.MODE_OFFER);
        Map<Id, WCF_Seat_Offer__c> offers = offersByContact(c.Id);
        System.assertEquals(2, offers.size());
        WCF_Seat_Offer__c first = offers.get(people[0].Id), second = offers.get(people[1].Id);

        first.Status__c = 'Accepted';
        System.assert(errorOf(first, false).contains('Class Time Confirmed'), 'cannot accept before the class time is confirmed');
        first.Class_Time_Confirmed__c = true;
        update first;
        first = [SELECT Status__c, Enrollment__c, Answered_On__c FROM WCF_Seat_Offer__c WHERE Id = :first.Id];
        System.assertNotEquals(null, first.Enrollment__c);
        System.assertNotEquals(null, first.Answered_On__c);
        Program_Enrollment__c pe = [SELECT Contact__c, Cohort__c, Status__c FROM Program_Enrollment__c WHERE Id = :first.Enrollment__c];
        System.assertEquals(people[0].Id, pe.Contact__c);
        System.assertEquals(c.Id, pe.Cohort__c);
        System.assertEquals('Enrolled', pe.Status__c);
        System.assertEquals('Enrolled', [SELECT Interest_Status__c FROM Contact WHERE Id = :people[0].Id].Interest_Status__c);

        // An accepted offer cannot be reopened or changed.
        first.Status__c = 'Declined';
        System.assert(errorOf(first, false).contains('withdraw their enrollment'));

        // Decline: the seat goes to the next person waiting; the person who declined stays in the queue.
        second.Status__c = 'Declined';
        update second;
        Map<Id, WCF_Seat_Offer__c> after = offersByContact(c.Id);
        System.assertEquals('Offered', after.get(people[2].Id).Status__c, 'the third person gets the released seat');
        System.assertEquals('Declined', after.get(people[1].Id).Status__c);
        System.assertEquals('Awaiting Cohort', [SELECT Interest_Status__c FROM Contact WHERE Id = :people[1].Id].Interest_Status__c);
        // A closed offer cannot be reopened.
        WCF_Seat_Offer__c reopen = new WCF_Seat_Offer__c(Id = second.Id, Status__c = 'Offered');
        System.assert(errorOf(reopen, false).contains('closed'));
        // An offer cannot move to someone else.
        WCF_Seat_Offer__c move = new WCF_Seat_Offer__c(Id = after.get(people[2].Id).Id, Contact__c = people[1].Id);
        System.assert(errorOf(move, false).contains('cannot be moved'));
    }

    @IsTest
    static void everyoneGoesInWhileThereAreSeatsAndNobodyIsSaidToHaveConfirmed() {
        List<Contact> cs = waiting(3, 'All', 4000); // longer than anyone real, so they are first in line
        update new Contact(Id = cs[1].Id, Class_Start_To__c = Date.today().addDays(10)); // can't start that late
        Cohort__c c = cohort('ZZTEST Seats All', 2, WCF_CohortSeats.MODE_CLOSED);
        List<Contact> all = WCF_CohortSeats.everyoneFor(c.Id);
        System.assertEquals(new List<Id>{ cs[0].Id, cs[2].Id }, new List<Id>{ all[0].Id, all[1].Id });
        System.assertEquals(2, all.size(), 'as many as there are seats');
        Test.startTest();
        System.assertEquals(true, WCF_CohortSeats.place(cs[0].Id, c.Id));
        System.assertEquals(true, WCF_CohortSeats.place(cs[0].Id, c.Id), 'the same press again');
        System.assertEquals(false, WCF_CohortSeats.place(cs[1].Id, c.Id), 'their dates do not fit');
        Test.stopTest();
        WCF_Seat_Offer__c o = [SELECT Status__c, Class_Time_Confirmed__c, Enrollment__c FROM WCF_Seat_Offer__c WHERE Contact__c = :cs[0].Id];
        System.assertEquals('Accepted false', o.Status__c + ' ' + o.Class_Time_Confirmed__c);
        System.assertEquals(1, [SELECT COUNT() FROM Program_Enrollment__c WHERE Cohort__c = :c.Id AND Status__c = 'Enrolled']);
        System.assertEquals('Enrolled', [SELECT Interest_Status__c FROM Contact WHERE Id = :cs[0].Id].Interest_Status__c);
        System.assertEquals(1, WCF_CohortSeats.everyoneFor(c.Id).size());
    }

    @IsTest
    static void duplicatesAreRefused() {
        List<Contact> people = waiting(2, 'Dup', 60);
        Cohort__c a = cohort('ZZTEST Seats Dup A', 1, WCF_CohortSeats.MODE_OFFER);
        System.assertEquals(1, offersByContact(a.Id).size());
        System.assert(offersByContact(a.Id).containsKey(people[0].Id));
        Cohort__c b = cohort('ZZTEST Seats Dup B', 5, WCF_CohortSeats.MODE_OFFER);
        Map<Id, WCF_Seat_Offer__c> inB = offersByContact(b.Id);
        System.assertEquals(1, inB.size(), 'someone holding an open offer is not offered a second seat');
        System.assert(inB.containsKey(people[1].Id));

        String err = errorOf(new WCF_Seat_Offer__c(Contact__c = people[0].Id, Cohort__c = b.Id, Exception_Reason__c = 'Test'), true);
        System.assert(err != null && err.contains('another open seat offer'), err);
        err = errorOf(new WCF_Seat_Offer__c(Contact__c = people[1].Id, Cohort__c = b.Id, Exception_Reason__c = 'Test'), true);
        System.assert(err != null && err.contains('already has an offer'), err);

        // Someone already enrolled in a running cohort is not in the queue.
        WCF_Seat_Offer__c inA = offersByContact(a.Id).get(people[0].Id);
        inA.Status__c = 'Accepted';
        inA.Class_Time_Confirmed__c = true;
        update inA;
        update new Contact(Id = people[0].Id, Interest_Status__c = 'Awaiting Cohort'); // even if the status is wrong
        for (Contact k : WCF_CohortSeats.queueFor(b.Id)) System.assertNotEquals(people[0].Id, k.Id);
    }

    @IsTest
    static void handOffersNeedAnOpenSeatAndAnExceptionWhenOutOfTurn() {
        List<Contact> first = waiting(1, 'HandA', 90);
        Cohort__c c = cohort('ZZTEST Seats Hand', 5, WCF_CohortSeats.MODE_OFFER);
        System.assertEquals(1, offersByContact(c.Id).size());
        // Two more people join the queue after the seats were offered.
        List<Contact> later = waiting(2, 'HandB', 40);

        String err = errorOf(new WCF_Seat_Offer__c(Contact__c = later[1].Id, Cohort__c = c.Id), true);
        System.assert(err != null && err.contains('Exception Reason'), err);
        WCF_Seat_Offer__c ok = new WCF_Seat_Offer__c(Contact__c = later[1].Id, Cohort__c = c.Id, Exception_Reason__c = 'Only evening that works for them');
        insert ok;
        ok = [SELECT Status__c, Queue_Position__c, Wait_Since__c FROM WCF_Seat_Offer__c WHERE Id = :ok.Id];
        System.assertEquals('Offered', ok.Status__c);
        System.assertEquals(2, ok.Queue_Position__c.intValue());
        System.assertEquals(later[1].Cohort_Wait_Since__c, ok.Wait_Since__c);
        // Next in line needs no reason.
        insert new WCF_Seat_Offer__c(Contact__c = later[0].Id, Cohort__c = c.Id);

        // Not someone who is not waiting.
        Contact notWaiting = new Contact(FirstName = 'N', LastName = 'ZZTEST Seat Not Waiting', Email = 'zz.notwaiting@example.invalid', Interest_Status__c = 'Interested');
        insert notWaiting;
        err = errorOf(new WCF_Seat_Offer__c(Contact__c = notWaiting.Id, Cohort__c = c.Id, Exception_Reason__c = 'x'), true);
        System.assert(err != null && err.contains('Awaiting Cohort'), err);
        // Not into a cohort that is not taking offers.
        Cohort__c closed = cohort('ZZTEST Seats Closed', 15, WCF_CohortSeats.MODE_CLOSED);
        List<Contact> more = waiting(1, 'HandC', 10);
        err = errorOf(new WCF_Seat_Offer__c(Contact__c = more[0].Id, Cohort__c = closed.Id, Exception_Reason__c = 'x'), true);
        System.assert(err != null && err.contains('not taking seat offers'), err);
        // Not into a full cohort.
        Cohort__c full = cohort('ZZTEST Seats Full', 1, WCF_CohortSeats.MODE_OFFER); // its one seat goes to more[0]
        List<Contact> extra = waiting(1, 'HandD', 5);
        err = errorOf(new WCF_Seat_Offer__c(Contact__c = extra[0].Id, Cohort__c = full.Id, Exception_Reason__c = 'x'), true);
        System.assert(err != null && err.contains('full'), err);
        // A new offer must start as Offered, and needs a person and a cohort.
        err = errorOf(new WCF_Seat_Offer__c(Contact__c = extra[0].Id, Cohort__c = c.Id, Status__c = 'Accepted', Exception_Reason__c = 'x'), true);
        System.assert(err != null && err.contains('starts as Offered'), err);
    }

    @IsTest
    static void closedAndOfferCohortsRefuseDirectEnrollments_blankCohortsAllowThem() {
        Contact k = new Contact(FirstName = 'E', LastName = 'ZZTEST Seat Guard', Email = 'zz.guard@example.invalid');
        insert k;
        Cohort__c closed = cohort('ZZTEST Guard Closed', 15, WCF_CohortSeats.MODE_CLOSED);
        Cohort__c offer = cohort('ZZTEST Guard Offer', 15, WCF_CohortSeats.MODE_OFFER);
        Cohort__c legacy = cohort('ZZTEST Guard Legacy', 15, null);
        String err = errorOf(new Program_Enrollment__c(Contact__c = k.Id, Cohort__c = closed.Id, Status__c = 'Enrolled'), true);
        System.assert(err != null && err.contains('not taking enrollments'), err);
        err = errorOf(new Program_Enrollment__c(Contact__c = k.Id, Cohort__c = offer.Id, Status__c = 'Enrolled'), true);
        System.assert(err != null && err.contains('fills through seat offers'), err);
        insert new Program_Enrollment__c(Contact__c = k.Id, Cohort__c = legacy.Id, Status__c = 'Enrolled');
        insert new Program_Enrollment__c(Contact__c = k.Id, Cohort__c = closed.Id, Status__c = 'Interested'); // not a seat
        System.assertEquals(2, [SELECT COUNT() FROM Program_Enrollment__c WHERE Contact__c = :k.Id]);
    }

    @IsTest
    static void openOffersCloseWhenTheCohortStarts() {
        List<Contact> people = waiting(3, 'Start', 30);
        Cohort__c c = cohort('ZZTEST Seats Start', 2, WCF_CohortSeats.MODE_OFFER);
        System.assertEquals(2, offersByContact(c.Id).size());
        c.Status__c = 'Active';
        update c;
        Map<Id, WCF_Seat_Offer__c> offers = offersByContact(c.Id);
        System.assertEquals(2, offers.size(), 'no new offer once the cohort has started');
        for (WCF_Seat_Offer__c o : offers.values()) System.assertEquals('Withdrawn', o.Status__c);
        System.assertEquals(0, WCF_CohortSeats.fill(new Set<Id>{ c.Id }));
    }

    @IsTest
    static void waitStartsAtTheBaselineIntake() {
        Contact noIntake = new Contact(FirstName = 'W', LastName = 'ZZTEST Seat Wait One', Email = 'zz.wait1@example.invalid', Interest_Status__c = 'Awaiting Cohort');
        Contact withIntake = new Contact(FirstName = 'W', LastName = 'ZZTEST Seat Wait Two', Email = 'zz.wait2@example.invalid', Interest_Status__c = 'Interested');
        insert new List<Contact>{ noIntake, withIntake };
        System.assertEquals(Date.today(), [SELECT Cohort_Wait_Since__c FROM Contact WHERE Id = :noIntake.Id].Cohort_Wait_Since__c);
        System.assertEquals(null, [SELECT Cohort_Wait_Since__c FROM Contact WHERE Id = :withIntake.Id].Cohort_Wait_Since__c);
        insert new Assessment_Result__c(Contact__c = withIntake.Id, Assessment_Wave__c = 'Baseline', Administration_Date__c = Date.today().addDays(-40));
        update new Contact(Id = withIntake.Id, Interest_Status__c = 'Awaiting Cohort');
        System.assertEquals(Date.today().addDays(-40), [SELECT Cohort_Wait_Since__c FROM Contact WHERE Id = :withIntake.Id].Cohort_Wait_Since__c);
        // A date already there is kept (someone moved back to the queue keeps their place).
        update new Contact(Id = withIntake.Id, Interest_Status__c = 'Enrolled');
        update new Contact(Id = withIntake.Id, Interest_Status__c = 'Awaiting Cohort');
        System.assertEquals(Date.today().addDays(-40), [SELECT Cohort_Wait_Since__c FROM Contact WHERE Id = :withIntake.Id].Cohort_Wait_Since__c);
        System.assertEquals(Date.today().addDays(-40), WCF_CohortSeats.intakeDates(new List<Contact>{ withIntake }).get(withIntake.Id));
        System.assertEquals(0, WCF_CohortSeats.backfillWaitSince(), 'everyone waiting already has a date');
    }

    @IsTest
    static void invocableOffersOpenSeats() {
        List<Contact> people = waiting(2, 'Inv', 20);
        Cohort__c c = cohort('ZZTEST Seats Invocable', 2, null);
        System.assertEquals(new List<Integer>{ 0 }, WCF_CohortSeats.offerOpenSeats(new List<Id>{ c.Id }), 'not set to Offer seats');
        // Switch the mode without the trigger filling, then fill through the invocable.
        WCF_CohortSeats.systemOffer = false;
        c.Seat_Assignment__c = WCF_CohortSeats.MODE_OFFER;
        update c; // the trigger fills both seats
        System.assertEquals(2, [SELECT COUNT() FROM WCF_Seat_Offer__c WHERE Cohort__c = :c.Id]);
        System.assertEquals(new List<Integer>{ 0 }, WCF_CohortSeats.offerOpenSeats(new List<Id>{ c.Id }), 'nothing left to offer');
        System.assertEquals(15, WCF_CohortSeats.capacity(new Cohort__c()));
    }

    // ---- the dates people pick (Dec 23 2026)

    @IsTest
    static void aClassOutsideSomeonesDatesPassesThemOverAndKeepsTheirPlace() {
        List<Contact> people = waiting(4, 'Dates', 80);
        Date start = Date.today().addDays(30); // the day cohort() starts
        people[0].Class_Start_From__c = start.addDays(10);
        people[0].Class_Start_To__c = start.addDays(60);
        people[1].Class_Start_From__c = start.addDays(-5);
        people[1].Class_Start_To__c = start;
        people[2].Class_Start_From__c = Date.today().addDays(-90);
        people[2].Class_Start_To__c = Date.today().addDays(-30); // an old answer no longer counts
        update people;
        Cohort__c c = cohort('ZZTEST Seats Dates', 15, WCF_CohortSeats.MODE_OFFER);
        Map<Id, WCF_Seat_Offer__c> offers = offersByContact(c.Id);
        System.assertEquals(new Set<Id>{ people[1].Id, people[2].Id, people[3].Id }, offers.keySet());
        System.assertEquals(1, offers.get(people[1].Id).Queue_Position__c.intValue());
        // Staff can still offer the seat, and have to say why.
        String said = errorOf(new WCF_Seat_Offer__c(Contact__c = people[0].Id, Cohort__c = c.Id, Exception_Reason__c = 'They called: this works after all'), true);
        System.assertEquals(null, said);
    }

    @IsTest
    static void aSwapHoldsTheSeatAndAClosedOfferCanBeMadeAgain() {
        List<Contact> people = waiting(3, 'Swap', 80);
        Cohort__c c = cohort('ZZTEST Seats Swap', 1, WCF_CohortSeats.MODE_OFFER);
        WCF_CohortSeats.pauseRefill = true;
        update new WCF_Seat_Offer__c(Id = offersByContact(c.Id).get(people[0].Id).Id, Status__c = 'Withdrawn');
        System.assertEquals(1, offersByContact(c.Id).size(), 'nobody else is offered the seat during a swap');
        insert new WCF_Seat_Offer__c(Contact__c = people[2].Id, Cohort__c = c.Id, Exception_Reason__c = 'Confirmed by phone');
        WCF_CohortSeats.pauseRefill = false;
        System.assertEquals(0, WCF_CohortSeats.fill(new Set<Id>{ c.Id }));
        update new Cohort__c(Id = c.Id, Capacity__c = 2); // the next in line gets the new seat, not the person taken out
        System.assert(offersByContact(c.Id).containsKey(people[1].Id));
        update new Cohort__c(Id = c.Id, Capacity__c = 3);
        System.assertEquals(3, [SELECT COUNT() FROM WCF_Seat_Offer__c WHERE Cohort__c = :c.Id]);
        WCF_CohortSeats.freeKey(people[0].Id, c.Id);
        System.assertEquals(null, errorOf(new WCF_Seat_Offer__c(Contact__c = people[0].Id, Cohort__c = c.Id, Exception_Reason__c = 'Can come after all'), true));
        System.assertEquals(4, [SELECT COUNT() FROM WCF_Seat_Offer__c WHERE Cohort__c = :c.Id]);
    }
}
