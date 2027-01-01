/**
 * Tests for WCF_FeeWaiverService. What needs protecting is every way a code can fail: a web form lets the applicant skip
 * payment before any of this runs, so a failure recorded as a success would be a waived fee nobody authorised. And that it
 * works for the app's own Salesforce user, who can open no record (WCF_MemberApplicationTest sends a whole application as them).
 */
@IsTest
private class WCF_FeeWaiverServiceTest {

    private static Contact makeContact(String last) {
        Contact c = new Contact(FirstName = 'Test', LastName = last,
                                Email = 'waiver.' + last + '@example.invalid');
        insert c;
        return c;
    }

    private static Fee_Waiver_Code__c makeCode(String code, String status, Date expires) {
        Fee_Waiver_Code__c w = new Fee_Waiver_Code__c(
            Code__c = code, Status__c = status,
            Issued_To__c = 'Test issue', Issued_On__c = Date.today(), Expires_On__c = expires);
        insert w;
        return w;
    }

    /** Creating the application with a code fires the trigger. */
    private static WCF_Program__c apply(Contact c, String codeTyped) {
        WCF_Program__c p = new WCF_Program__c(
            Contact__c = c.Id,
            Signed_Name__c = 'Test Signature',
            Service_Dog_Type_Sought__c = 'Service Dog',
            Fee_Waiver_Code_Entered__c = codeTyped
        );
        insert p;
        return p;
    }

    private static WCF_Program__c reread(Id id) {
        return [SELECT Fee_Waived__c, Fee_Waiver_Status__c, Fee_Waived_On__c,
                       Fee_Waiver_Code_Entered__c
                FROM WCF_Program__c WHERE Id = :id];
    }

    @IsTest
    static void validCodeWaivesTheFeeAndBurnsTheCode() {
        Contact c = makeContact('Valid');
        Fee_Waiver_Code__c w = makeCode('WCF-VALID-01', 'Available', null);

        Test.startTest();
        WCF_Program__c p = apply(c, 'WCF-VALID-01');
        Test.stopTest();

        WCF_Program__c after = reread(p.Id);
        System.assertEquals(true, after.Fee_Waived__c, 'Fee should be waived.');
        System.assertEquals('Waived', after.Fee_Waiver_Status__c);
        System.assertNotEquals(null, after.Fee_Waived_On__c, 'Waiver should be timestamped.');

        Fee_Waiver_Code__c used = [
            SELECT Status__c, Used_On__c, Used_By__c, Application__c
            FROM Fee_Waiver_Code__c WHERE Id = :w.Id];
        System.assertEquals('Used', used.Status__c, 'Single use means the code is spent.');
        System.assertNotEquals(null, used.Used_On__c);
        System.assertEquals(c.Id, used.Used_By__c, 'Redemption must record who used it.');
        System.assertEquals(p.Id, used.Application__c, 'And against which application.');
    }

    /** The app's own user has the app's classes and no record at all. The code is spent all the same. */
    @IsTest
    static void someoneWhoCanOpenNoRecordSpendsTheCode() {
        Contact c = makeContact('NoAccess');
        Fee_Waiver_Code__c w = makeCode('WCF-NOACCESS-01', 'Available', null);
        WCF_Program__c p = apply(c, null);
        User app = WCF_AppTestRoles.account('feeapp', WCF_AppTestRoles.minimumAccess(), new List<String>{ 'WCF_Member_Service' });

        Test.startTest();
        System.runAs(app) {
            WCF_FeeWaiverService.redeem(new List<WCF_Program__c>{ new WCF_Program__c(Id = p.Id, Contact__c = c.Id, Fee_Waiver_Code_Entered__c = 'WCF-NOACCESS-01') });
        }
        Test.stopTest();

        System.assertEquals(true, reread(p.Id).Fee_Waived__c);
        w = [SELECT Status__c, Used_By__c, Application__c FROM Fee_Waiver_Code__c WHERE Id = :w.Id];
        System.assertEquals('Used', w.Status__c);
        System.assertEquals(c.Id, w.Used_By__c);
        System.assertEquals(p.Id, w.Application__c);
    }

    @IsTest
    static void codeMatchingIsCaseAndSpaceInsensitive() {
        Contact c = makeContact('Casing');
        makeCode('WCF-CASE-01', 'Available', null);

        Test.startTest();
        WCF_Program__c p = apply(c, '  wcf-case-01  ');
        Test.stopTest();

        System.assertEquals(true, reread(p.Id).Fee_Waived__c,
            'An applicant typing lower case with stray spaces should still be waived.');
    }

    @IsTest
    static void unknownCodeDoesNotWaiveAndSaysSo() {
        Contact c = makeContact('Unknown');

        Test.startTest();
        WCF_Program__c p = apply(c, 'NOT-A-REAL-CODE');
        Test.stopTest();

        WCF_Program__c after = reread(p.Id);
        System.assertEquals(false, after.Fee_Waived__c, 'An unknown code must NOT waive the fee.');
        System.assertEquals('Invalid code', after.Fee_Waiver_Status__c);
        System.assertEquals('NOT-A-REAL-CODE', after.Fee_Waiver_Code_Entered__c,
            'What they typed must be kept verbatim so it can be investigated.');
    }

    @IsTest
    static void alreadyUsedCodeIsRejected() {
        Contact c = makeContact('Reuse');
        makeCode('WCF-SPENT-01', 'Used', null);

        Test.startTest();
        WCF_Program__c p = apply(c, 'WCF-SPENT-01');
        Test.stopTest();

        WCF_Program__c after = reread(p.Id);
        System.assertEquals(false, after.Fee_Waived__c, 'Single use means once.');
        System.assertEquals('Code already used', after.Fee_Waiver_Status__c);
    }

    @IsTest
    static void voidedCodeIsRejected() {
        Contact c = makeContact('Voided');
        makeCode('WCF-VOID-01', 'Void', null);

        Test.startTest();
        WCF_Program__c p = apply(c, 'WCF-VOID-01');
        Test.stopTest();

        System.assertEquals('Code void', reread(p.Id).Fee_Waiver_Status__c,
            'Voiding is how a leaked code is cancelled, so it must actually stop working.');
    }

    @IsTest
    static void expiredCodeIsRejectedAndBlankExpiryIsNot() {
        Contact c1 = makeContact('Expired');
        Contact c2 = makeContact('NoExpiry');
        makeCode('WCF-EXP-01', 'Available', Date.today().addDays(-1));
        makeCode('WCF-NOEXP-01', 'Available', null);

        Test.startTest();
        WCF_Program__c p1 = apply(c1, 'WCF-EXP-01');
        WCF_Program__c p2 = apply(c2, 'WCF-NOEXP-01');
        Test.stopTest();

        System.assertEquals('Code expired', reread(p1.Id).Fee_Waiver_Status__c);
        System.assertEquals(true, reread(p2.Id).Fee_Waived__c,
            'A blank expiry means no expiry, not an expiry of today.');
    }

    /** Two applications claiming one single-use code inside a single transaction: exactly one must win. */
    @IsTest
    static void twoApplicantsCannotShareOneSingleUseCode() {
        Contact c1 = makeContact('RaceOne');
        Contact c2 = makeContact('RaceTwo');
        makeCode('WCF-RACE-01', 'Available', null);

        WCF_Program__c p1 = new WCF_Program__c(Contact__c = c1.Id, Signed_Name__c = 'A',
            Fee_Waiver_Code_Entered__c = 'WCF-RACE-01');
        WCF_Program__c p2 = new WCF_Program__c(Contact__c = c2.Id, Signed_Name__c = 'B',
            Fee_Waiver_Code_Entered__c = 'WCF-RACE-01');

        Test.startTest();
        insert new List<WCF_Program__c>{ p1, p2 };
        Test.stopTest();

        Integer waived = [SELECT COUNT() FROM WCF_Program__c
                          WHERE Id IN (:p1.Id, :p2.Id) AND Fee_Waived__c = true];
        Integer rejected = [SELECT COUNT() FROM WCF_Program__c
                            WHERE Id IN (:p1.Id, :p2.Id) AND Fee_Waiver_Status__c = 'Code already used'];
        System.assertEquals(1, waived, 'Exactly one application may redeem a single-use code.');
        System.assertEquals(1, rejected, 'The other must be told the code was already used.');
    }

    @IsTest
    static void resiliencyRecordsAreUntouched() {
        Contact c = makeContact('Resiliency');

        Test.startTest();
        WCF_Program__c p = new WCF_Program__c(Contact__c = c.Id);  // no code, no signature
        insert p;
        Test.stopTest();

        WCF_Program__c after = reread(p.Id);
        System.assertEquals(false, after.Fee_Waived__c);
        System.assertEquals(null, after.Fee_Waiver_Status__c,
            'A record that never claimed a waiver must not acquire a waiver status.');
    }

    @IsTest
    static void describeReadsClearlyForStaff() {
        WCF_Program__c waived = new WCF_Program__c(
            Fee_Waived__c = true, Fee_Waiver_Code_Entered__c = 'WCF-X',
            Fee_Waived_On__c = Datetime.now(), Fee_Waiver_Status__c = 'Waived');
        System.assert(WCF_FeeWaiverService.describe(waived).startsWith('WAIVED'),
            'A genuine waiver should read as waived.');

        WCF_Program__c bad = new WCF_Program__c(
            Fee_Waived__c = false, Fee_Waiver_Code_Entered__c = 'JUNK',
            Fee_Waiver_Status__c = 'Invalid code');
        String line = WCF_FeeWaiverService.describe(bad);
        System.assert(line.contains('FEE NOT PAID'),
            'A rejected waiver must say plainly that no fee was paid: ' + line);
        System.assert(line.contains('JUNK'), 'And show what was typed.');

        System.assertEquals(null, WCF_FeeWaiverService.describe(new WCF_Program__c()),
            'An application that never mentioned a waiver produces no line at all.');
    }
}
