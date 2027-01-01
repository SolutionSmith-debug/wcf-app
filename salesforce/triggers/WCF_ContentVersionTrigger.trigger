/**
 * The website form's report: FormAssembly saves the application a few seconds before its files, so the files are what set the report off.
 * The service class (in the org, not in this repo) decides which files count and waits for the rest of them.
 *
 * An application sent in the app is never emailed to anyone (Seth, Dec 31 2026: "won't need an email. They will just need to be
 * reviewed in the team room"). Its own files hang on the draft first, so they never come here. This leaves out the file somebody at WCF adds to one later.
 */
trigger WCF_ContentVersionTrigger on ContentVersion (after insert) {
    String prefix = WCF_Program__c.SObjectType.getDescribe().getKeyPrefix();
    Map<Id, List<ContentVersion>> byProgram = new Map<Id, List<ContentVersion>>();
    for (ContentVersion v : Trigger.new) {
        if (v.FirstPublishLocationId == null || !String.valueOf(v.FirstPublishLocationId).startsWith(prefix)) continue;
        if (!byProgram.containsKey(v.FirstPublishLocationId)) byProgram.put(v.FirstPublishLocationId, new List<ContentVersion>());
        byProgram.get(v.FirstPublishLocationId).add(v);
    }
    if (byProgram.isEmpty()) return;
    for (WCF_App_Draft__c d : [SELECT Program__c FROM WCF_App_Draft__c WHERE Program__c IN :byProgram.keySet()]) byProgram.remove(d.Program__c);
    List<ContentVersion> fromWebsite = new List<ContentVersion>();
    for (List<ContentVersion> vs : byProgram.values()) fromWebsite.addAll(vs);
    if (!fromWebsite.isEmpty()) WCF_ServiceDogApplicationReportService.handleContentVersions(fromWebsite);
}
