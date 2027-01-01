/** Which records are made up (WCF_TestRecords). */
@IsTest
private class WCF_TestRecordsTest {
    @IsTest static void knowsMadeUpPeopleAndClasses() {
        for (String name : new List<String>{ 'ZZTEST Results', 'Pat ZZTEST Example', 'zztest practice class' }) System.assertEquals(true, WCF_TestRecords.named(name), name);
        for (String name : new List<String>{ null, '', 'Pat Example', 'Test Pilot Class' }) System.assertEquals(false, WCF_TestRecords.named(name), 'real: ' + name);
    }

    @IsTest static void knowsMadeUpDogs() {
        for (Dog__c d : new List<Dog__c>{
            new Dog__c(Name = 'test-1'), new Dog__c(Name = 'Test-12'), new Dog__c(Name = 'ZZTEST Example'),
            new Dog__c(Name = 'Example', Earlier_Names__c = '2026-12-31 test-3'),
            new Dog__c(Name = 'Example', Earlier_Names__c = '2026-12-31 Sample\n2026-12-30 test-3')
        }) System.assertEquals(true, WCF_TestRecords.dog(d), d.Name);
        for (Dog__c d : new List<Dog__c>{
            null, new Dog__c(), new Dog__c(Name = 'Example'), new Dog__c(Name = 'Contest-1'), new Dog__c(Name = 'Tester'),
            new Dog__c(Name = 'Example', Earlier_Names__c = '2026-12-31 Sample')
        }) System.assertEquals(false, WCF_TestRecords.dog(d), 'real: ' + d);
    }
}
